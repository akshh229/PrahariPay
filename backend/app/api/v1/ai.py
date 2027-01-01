"""
PrahariPay AI Anomaly Detection API
Exposes collusion, circular loop, burst abuse detection and trust scores.
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.ai import calculate_trust_adjustment
from app.core.deps import get_current_user
from app.db.database import get_db
from app.db.models import TransactionRecord, User
from app.core.time import utcnow
from datetime import timedelta

router = APIRouter()


@router.get("/anomalies")
async def get_anomalies(
    window_hours: int = Query(24, ge=1, le=720),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Run all anomaly detectors over the recent transaction window."""
    rows = db.query(TransactionRecord).filter(
        (TransactionRecord.sender_id == current_user.id) | (TransactionRecord.receiver_id == current_user.id),
        TransactionRecord.timestamp >= utcnow() - timedelta(hours=window_hours),
        TransactionRecord.risk_score >= 0.6,
    ).order_by(TransactionRecord.timestamp.desc(), TransactionRecord.id.desc()).limit(100).all()
    anomalies = [
        {"type": row.classification, "severity": "high" if row.risk_score >= 0.8 else "medium",
         "transaction_id": row.transaction_id}
        for row in rows
    ]
    return {
        "window_hours": window_hours,
        "anomalies": anomalies,
        "total": len(anomalies),
    }


@router.get("/trust-score/{user_id}")
async def get_trust_score(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Calculate trust score adjustment for a user based on recent history."""
    if current_user.id != user_id:
        raise HTTPException(status_code=403, detail="Forbidden")
    adjustment = calculate_trust_adjustment(user_id, db)
    return {
        "user_id": user_id,
        "adjustment": adjustment,
    }
