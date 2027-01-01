"""
PrahariPay Ledger API
Retrieve transaction history for a user.

SECURITY FIX: /ledger/{user_id} now enforces that the caller
can only read their own ledger (IDOR vulnerability patched).
"""

import json

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.database import get_db
from app.db.models import TransactionRecord, User

router = APIRouter()


@router.get("/ledger/{user_id}")
async def get_ledger(
    user_id: str,
    limit: int = Query(500, ge=1, le=1000),
    before_id: int | None = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),  # SECURITY: was get_optional_user
):
    """Return all transactions where user_id is sender or receiver.

    SECURITY FIX: The endpoint previously accepted any user_id in the path,
    allowing any authenticated (or unauthenticated) actor to enumerate any
    user's full transaction history (classic IDOR). Now we enforce:
      - JWT is mandatory (no more optional auth).
      - The requested user_id must match the authenticated user's own id.
    """
    # Enforce ownership — you can only read YOUR own ledger
    if user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only access your own transaction ledger",
        )

    rows = (
        db.query(TransactionRecord)
        .filter(
            (TransactionRecord.sender_id == user_id)
            | (TransactionRecord.receiver_id == user_id),
            True if before_id is None else TransactionRecord.id < before_id,
        )
        .order_by(TransactionRecord.id.desc())
        .limit(limit + 1)
        .all()
    )

    transactions = []
    for r in rows[:limit]:
        transactions.append(
            {
                "transaction_id": r.transaction_id,
                "sender_id": r.sender_id,
                "receiver_id": r.receiver_id,
                "merchant_id": r.merchant_id,
                "invoice_id": r.invoice_id,
                "amount": r.amount,
                "timestamp": r.timestamp.isoformat() if r.timestamp else None,
                "token_id": r.token_id,
                "risk_score": r.risk_score,
                "classification": r.classification,
                "risk_flags": json.loads(r.risk_flags) if r.risk_flags else [],
                "synced": r.synced,
            }
        )

    return {
        "user_id": user_id,
        "transactions": transactions,
        "next_before_id": rows[limit - 1].id if len(rows) > limit else None,
    }
