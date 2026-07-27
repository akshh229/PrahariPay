"""
PrahariPay Evaluation — Confidence / credit score.

Drives the REAL engine (`app.services.spend_analyzer.compute_confidence_score`)
over synthetic borrower archetypes with KNOWN financial behaviour and checks:
  - band separation (Excellent/Good/Fair/Poor archetypes land in the right band)
  - monotonicity: better behaviour -> higher score
  - cold-start guard fires for thin files
  - score stability across lookback windows (§10.3)

Usage:
    cd backend
    python -m evaluation.eval_confidence [--seed 7]
"""

from __future__ import annotations

import argparse
import uuid
from datetime import timedelta

from app.core.time import utcnow
from app.db.models import TransactionRecord
from app.services.spend_analyzer import compute_confidence_score

from evaluation.harness_common import fresh_session, mean_sd, bar


def _seed_borrower(db, user_id, monthly_income, monthly_spend, risky_frac, months=6):
    """Create `months` of income + outgoing tx with a given risky fraction."""
    now = utcnow()
    rows = []
    idx = 0
    for m in range(months):
        ts = now - timedelta(days=30 * m + 2)
        inc = monthly_income[m] if isinstance(monthly_income, list) else monthly_income
        if inc > 0:
            rows.append(TransactionRecord(
                transaction_id=f"inc_{user_id}_{m}", sender_id=f"emp_{m}",
                receiver_id=user_id, amount=inc, timestamp=ts,
                token_id=f"tki_{user_id}_{m}", signature="s",
                category="TRANSFER", synced=True))
        # two outgoing tx/month
        for _ in range(2):
            idx += 1
            risky = (idx % max(1, int(1 / risky_frac))) == 0 if risky_frac > 0 else False
            rows.append(TransactionRecord(
                transaction_id=f"out_{user_id}_{idx}", sender_id=user_id,
                receiver_id=f"m_{idx}", amount=monthly_spend / 2, timestamp=ts,
                token_id=f"tko_{user_id}_{idx}", signature="s", category="FOOD",
                synced=True,
                risk_score=0.86 if risky else 0.1,
                classification="high_risk" if risky else "normal"))
    db.add_all(rows)
    db.commit()


ARCHETYPES = [
    # name, income, spend, risky_fraction, expected_band
    ("prime",     6000, 1900, 0.00, "Excellent"),
    ("solid",     5000, 2600, 0.00, "Good"),
    ("stretched", 4000, 3400, 0.10, "Fair"),
    ("distressed", [400, 0, 1400, 100, 0, 600], 1400, 0.50, "Poor"),
]


def run(seed: int):
    print("=" * 74)
    print(" PrahariPay — Confidence / Credit Score Evaluation")
    print("=" * 74)

    results = []
    with fresh_session(seed) as db:
        for name, income, spend, risky, expected in ARCHETYPES:
            uid = f"user_{name}"
            _seed_borrower(db, uid, income, spend, risky)
            cs = compute_confidence_score(db, uid, lookback_months=6)
            results.append((name, cs, expected))

    print("\nArchetype scoring (score in [300,900]):")
    print(f"  {'archetype':<12} {'score':>5} {'band':<11} {'expected':<11} {'on-time':>7} {'stab':>6} {'save':>6}")
    for name, cs, expected in results:
        ok = "OK" if cs.band == expected else "FAIL"
        print(f"  {name:<12} {cs.score:>5} {cs.band:<11} {expected:<11} "
              f"{cs.on_time_payment_ratio:>6.1f}% {cs.income_stability_ratio:>5.0f} "
              f"{cs.savings_buffer_ratio:>5.0f}  {ok}")

    # monotonicity across archetypes (prime > solid > stretched > distressed)
    scores = [cs.score for _, cs, _ in results]
    mono = all(scores[i] >= scores[i + 1] for i in range(len(scores) - 1))
    print(f"\nMonotonicity (prime >= solid >= stretched >= distressed): "
          f"{'PASS' if mono else 'FAIL'}  {scores}")

    # cold-start guard: 3 outgoing tx only -> Insufficient Data
    with fresh_session(seed + 1) as db:
        uid = "thin_file"
        now = utcnow()
        for i in range(3):
            db.add(TransactionRecord(
                transaction_id=f"tf_{i}", sender_id=uid, receiver_id="m",
                amount=200, timestamp=now - timedelta(days=i),
                token_id=f"tft_{i}", signature="s", category="FOOD", synced=True))
        db.commit()
        cs = compute_confidence_score(db, uid, lookback_months=6)
        print(f"\nCold-start guard (3 tx): band='{cs.band}' "
              f"insufficient={cs.is_insufficient_data}  "
              f"{'PASS' if cs.is_insufficient_data else 'FAIL'}")

    # stability across lookback windows for the prime borrower
    with fresh_session(seed + 2) as db:
        uid = "user_prime_stab"
        _seed_borrower(db, uid, 6000, 1900, 0.0, months=6)
        window_scores = []
        for lb in (3, 4, 5, 6):
            cs = compute_confidence_score(db, uid, lookback_months=lb)
            window_scores.append(cs.score)
        mu, sd = mean_sd([float(s) for s in window_scores])
        print(f"\nScore stability across lookback in {{3,4,5,6}} months: "
              f"{window_scores}  mean={mu:.0f} sd={sd:.1f}")

    import json
    print("\nJSON:", json.dumps({
        "archetypes": [{"name": n, "score": cs.score, "band": cs.band,
                        "expected": e, "match": cs.band == e}
                       for n, cs, e in results],
        "monotonic": mono,
    }))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    run(args.seed)


if __name__ == "__main__":
    main()
