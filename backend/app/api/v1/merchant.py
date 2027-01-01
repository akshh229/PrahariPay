"""
PrahariPay Merchant API
Merchant-facing endpoints for transaction views and summaries.
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.database import get_db
from app.db.models import User
from app.services.merchant_store import get_transaction_summary, get_transactions

router = APIRouter()


@router.get("/{merchant_id}/transactions")
async def read_merchant_transactions(
    merchant_id: str,
    limit: int = Query(500, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get all transactions received by a merchant."""
    if merchant_id != current_user.id:
        raise HTTPException(status_code=403, detail="Forbidden")
    transactions = get_transactions(merchant_id, db, limit + 1)
    return {"merchant_id": merchant_id, "transactions": transactions[:limit], "has_more": len(transactions) > limit}


@router.get("/{merchant_id}/summary")
async def read_merchant_summary(
    merchant_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get aggregate transaction summary for a merchant."""
    if merchant_id != current_user.id:
        raise HTTPException(status_code=403, detail="Forbidden")
    summary = get_transaction_summary(merchant_id, db)
    return summary
