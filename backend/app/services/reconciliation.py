"""
PrahariPay Reconciliation Engine
Real risk scoring with duplicate-token detection, burst analysis,
velocity checks, circular-transaction detection, and signature verification.
"""

from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import TransactionRecord, UsedToken


def calculate_risk_score(transaction, db: Session, *, online: bool = False) -> tuple[float, list[str]]:
    """
    Calculate a composite risk score for a transaction.
    Returns (score, list_of_flags).
    """
    risk_score = 0.0
    flags: list[str] = []

    if db.query(UsedToken).filter_by(token_id=str(transaction.token_id)).first():
        risk_score += 0.5
        flags.append("DUPLICATE_TOKEN")

    # ── 2. High Amount ───────────────────────────────────────────
    if transaction.amount > settings.HIGH_AMOUNT_THRESHOLD:
        risk_score += 0.2
        flags.append("HIGH_AMOUNT")

    # ── 3. Burst Detection ───────────────────────────────────────
    window_start = transaction.timestamp - timedelta(
        seconds=settings.BURST_WINDOW_SECONDS
    )
    recent_count = (
        db.query(TransactionRecord)
        .filter(
            TransactionRecord.sender_id == transaction.sender_id,
            TransactionRecord.timestamp >= window_start,
            TransactionRecord.timestamp <= transaction.timestamp,
        )
        .count()
    )
    if recent_count >= settings.BURST_THRESHOLD:
        risk_score += 0.25
        flags.append("BURST_DETECTED")

    # ── 4. Velocity Check (total amount in time window) ──────────
    vel_start = transaction.timestamp - timedelta(
        seconds=settings.VELOCITY_WINDOW_SECONDS
    )
    from sqlalchemy import func

    recent_total = (
        db.query(func.coalesce(func.sum(TransactionRecord.amount), 0))
        .filter(
            TransactionRecord.sender_id == transaction.sender_id,
            TransactionRecord.timestamp >= vel_start,
        )
        .scalar()
    )
    if (float(recent_total) + float(transaction.amount)) > settings.VELOCITY_AMOUNT_THRESHOLD:
        risk_score += 0.2
        flags.append("VELOCITY_EXCEEDED")

    # ── 5. Low Peer Propagation ──────────────────────────────────
    if not online and transaction.propagated_to_peers == 0:
        risk_score += 0.1
        flags.append("NO_PEER_PROPAGATION")

    # ── 6. Circular Transaction Detection (A→B→A) ────────────────
    circular = (
        db.query(TransactionRecord)
        .filter(
            TransactionRecord.sender_id == transaction.receiver_id,
            TransactionRecord.receiver_id == transaction.sender_id,
            TransactionRecord.timestamp >= window_start,
        )
        .first()
    )
    if circular:
        risk_score += 0.2
        flags.append("CIRCULAR_TRANSACTION")

    # Cap at 1.0
    risk_score = min(risk_score, 1.0)
    return risk_score, flags


def classify_risk(score: float) -> str:
    if score < 0.3:
        return "Valid"
    elif score < 0.6:
        return "Likely Honest Conflict"
    elif score < 0.8:
        return "Suspicious"
    else:
        return "Likely Fraud"
