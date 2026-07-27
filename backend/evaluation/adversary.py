"""
PrahariPay Evaluation — synthetic transaction & adversary generator.

Produces LABELLED transactions for evaluating the reconciliation engine. Each
transaction is composed from an explicit SET of risk factors, so its expected
score is known a priori. The generator writes through the real ORM models so the
engine sees exactly what production would.

Design note (important, and honest):
  In reconciliation.py every SINGLE factor except duplicate-token (0.50) scores
  below the 0.30 "non-Valid" threshold (high 0.20, burst 0.25, velocity 0.20,
  circular 0.20, no-propagation 0.10, invalid-sig 0.30). The engine is therefore
  calibrated so that a lone weak signal does NOT flag a transaction — you need a
  combination. Realistic fraud trips several factors at once, so the POSITIVE
  class here is multi-factor. We also include:
    - borderline_fp : an HONEST tx that happens to trip several weak factors
                      (large, fast, poorly-propagated but legitimate) → a genuine
                      false-positive pressure test.
    - stealth       : FRAUD that trips only one weak factor → a genuine
                      false-negative case.
  These overlaps produce a non-degenerate ROC rather than a trivial one.

Factor → predicate (from reconciliation.py / config.py):
  high        amount > HIGH_AMOUNT_THRESHOLD (5000)         +0.20
  burst       >= BURST_THRESHOLD (5) tx in 300s             +0.25
  velocity    Σ amount in 3600s > 50000                     +0.20
  unprop      propagated_to_peers == 0                      +0.10
  circular    reverse edge receiver->sender in window       +0.20
  duplicate   token_id already in used_tokens               +0.50
  bad_sig     sender has public_key AND ECDSA verify fails  +0.30
"""

from __future__ import annotations

import random
import uuid
from dataclasses import dataclass, field
from datetime import timedelta

from app.core.config import settings
from app.core.security import generate_keypair
from app.core.time import utcnow
from app.db.models import TransactionRecord, UsedToken, User
from app.models.transaction import Transaction

# One reusable public key for the bad-signature factor (real PEM ⇒ verify runs).
_BAD_SIG_PUBKEY = generate_keypair()[1]


@dataclass
class LabeledTx:
    tx: Transaction
    is_fraud: int          # ground truth: 1 = fraud, 0 = honest
    pattern: str
    factors: frozenset = field(default_factory=frozenset)


# name → (factor set, is_fraud). Score = Σ weights (capped at 1.0).
PATTERNS: dict[str, tuple[frozenset, int]] = {
    # ── negatives (honest) ────────────────────────────────────────────────
    "honest":        (frozenset(),                                  0),  # 0.00
    "weak_high":     (frozenset({"high"}),                          0),  # 0.20
    "weak_velocity": (frozenset({"velocity"}),                      0),  # 0.20
    "weak_unprop":   (frozenset({"unprop"}),                        0),  # 0.10
    "borderline_fp": (frozenset({"high", "velocity", "unprop"}),    0),  # 0.50  (FP pressure)
    # ── positives (fraud) ─────────────────────────────────────────────────
    "double_spend":  (frozenset({"duplicate"}),                     1),  # 0.50
    "ds_high":       (frozenset({"duplicate", "high"}),             1),  # 0.70
    "ring":          (frozenset({"circular", "burst", "velocity"}), 1),  # 0.65
    "combo":         (frozenset({"duplicate", "burst", "high", "unprop"}), 1),  # 1.00
    "forged":        (frozenset({"bad_sig", "high"}),               1),  # 0.50
    "stealth":       (frozenset({"circular"}),                      1),  # 0.20  (FN pressure)
}


def _compose(db, idx: int, cls: str, factors: frozenset, rng: random.Random) -> Transaction:
    """Build one transaction plus the DB state its factors require. Unique sender."""
    now = utcnow()
    sender = f"{cls}_{idx}"
    receiver = f"peer_{cls}_{idx}"

    # sender user (with a public key only when we want the signature check to run)
    pub = _BAD_SIG_PUBKEY if "bad_sig" in factors else None
    if not db.query(User).filter(User.id == sender).first():
        db.add(User(id=sender, username=f"u_{sender}", hashed_password="x", public_key=pub))
        db.commit()

    amount = (settings.HIGH_AMOUNT_THRESHOLD + rng.uniform(500, 15000)) if "high" in factors \
        else rng.uniform(80, 1200)
    propagated = 0 if "unprop" in factors else rng.randint(2, 5)

    token = uuid.uuid4()
    if "duplicate" in factors:
        db.add(UsedToken(token_id=str(token), transaction_id=f"prior_{sender}"))
        db.commit()

    if "burst" in factors:
        for k in range(settings.BURST_THRESHOLD):
            db.add(TransactionRecord(
                transaction_id=str(uuid.uuid4()), sender_id=sender, receiver_id="m",
                amount=100.0, timestamp=now - timedelta(seconds=30 * k),
                token_id=str(uuid.uuid4()), signature="s", synced=True))
        db.commit()

    if "velocity" in factors:
        db.add(TransactionRecord(
            transaction_id=str(uuid.uuid4()), sender_id=sender, receiver_id="m",
            amount=float(settings.VELOCITY_AMOUNT_THRESHOLD),
            timestamp=now - timedelta(seconds=600),
            token_id=str(uuid.uuid4()), signature="s", synced=True))
        db.commit()

    if "circular" in factors:
        db.add(TransactionRecord(
            transaction_id=str(uuid.uuid4()), sender_id=receiver, receiver_id=sender,
            amount=800.0, timestamp=now - timedelta(seconds=60),
            token_id=str(uuid.uuid4()), signature="s", synced=True))
        db.commit()

    if "bad_sig" in factors:
        signature = "QUJDRA=="            # valid base64 but not a real ECDSA sig ⇒ verify fails
    else:
        signature = f"simulated_sig_{int(now.timestamp())}"

    return Transaction(
        transaction_id=uuid.uuid4(),
        sender_id=sender,
        receiver_id=receiver,
        merchant_id=receiver,
        invoice_id=None,
        amount=round(amount, 2),
        timestamp=now,
        token_id=token,
        signature=signature,
        propagated_to_peers=propagated,
        synced=False,
    )


def generate_corpus(db, n_per_pattern: int = 40, seed: int = 1234) -> list[LabeledTx]:
    """Build a labelled corpus across all patterns (see PATTERNS)."""
    rng = random.Random(seed)
    corpus: list[LabeledTx] = []
    for cls, (factors, label) in PATTERNS.items():
        for i in range(n_per_pattern):
            tx = _compose(db, i, cls, factors, rng)
            corpus.append(LabeledTx(tx, label, cls, factors))
    rng.shuffle(corpus)
    return corpus


# ─────────────────────────────────────────────────────────────────────────────
# Anomaly-graph generator (collusion / cycles / burst amid noise) — unchanged API
# ─────────────────────────────────────────────────────────────────────────────


def build_graph_for_anomaly(db, seed: int = 99,
                            n_collusion=5, n_cycles=5, n_burst=5, n_noise=60) -> dict:
    """Plant labelled COLLUSION pairs, CIRCULAR cycles, and BURST users amid noise.

    Returns ground-truth sets the anomaly evaluator scores against.
    """
    rng = random.Random(seed)
    now = utcnow()
    truth = {"collusion": set(), "cycles": set(), "burst": set()}

    def add(sender, receiver, amt=300.0, ts=None):
        db.add(TransactionRecord(
            transaction_id=str(uuid.uuid4()), sender_id=sender, receiver_id=receiver,
            amount=amt, timestamp=ts or now - timedelta(minutes=rng.randint(1, 600)),
            token_id=str(uuid.uuid4()), signature="s", synced=True))

    # collusion: reciprocal pairs, both directions >= 3 tx
    for i in range(n_collusion):
        a, b = f"col_a_{i}", f"col_b_{i}"
        for _ in range(4):
            add(a, b); add(b, a)
        truth["collusion"].add(frozenset((a, b)))

    # circular cycles A->B->C->A (>=3 nodes)
    for i in range(n_cycles):
        a, b, c = f"cyc_a_{i}", f"cyc_b_{i}", f"cyc_c_{i}"
        add(a, b); add(b, c); add(c, a)
        truth["cycles"].add(frozenset((a, b, c)))

    # burst users: >= 10 tx in window
    for i in range(n_burst):
        u = f"burst_u_{i}"
        for _ in range(12):
            add(u, f"m_{rng.randint(0,9)}")
        truth["burst"].add(u)

    # noise: random non-reciprocal edges
    for _ in range(n_noise):
        add(f"noise_{rng.randint(0,40)}", f"noise_{rng.randint(0,40)}")

    db.commit()
    return truth
