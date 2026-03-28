"""
PrahariPay Sync API
Receives offline transactions from mobile clients, runs AI reconciliation.

SECURITY: JWT auth is now required. Unauthenticated sync is rejected.
After successful sync the event_bus notifies SSE listeners on the dashboard.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.database import get_db
from app.db.models import User
from app.models.transaction import Transaction
from app.services.event_bus import publish
from app.services.reconciliation import reconcile_transaction

router = APIRouter()


@router.post("/sync")
async def sync_transactions(
    transactions: list[Transaction],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),  # SECURITY: now required
):
    """
    Sync a batch of offline transactions.
    Each transaction is scored by the AI reconciliation engine,
    stored in the database, and the token is marked as used.

    SECURITY FIX: requires valid JWT — anonymous sync rejected (was a
    critical vulnerability allowing arbitrary transaction injection).

    SECURITY FIX: sender_id in each transaction must match the authenticated
    user to prevent one user from submiting transactions on behalf of another.
    """
    results = []
    for tx in transactions:
        # Ownership check: sender must be the authenticated user
        if tx.sender_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Transaction {tx.transaction_id}: sender_id does not match your account",
            )

        analysis = reconcile_transaction(tx, db)
        results.append(analysis)

        # Notify dashboard SSE listeners for both parties
        event_payload = {
            "transaction_id": tx.transaction_id,
            "amount": tx.amount,
            "sender_id": tx.sender_id,
            "receiver_id": tx.receiver_id,
            "timestamp": tx.timestamp.isoformat(),
            "risk_score": analysis.get("risk_score"),
            "classification": analysis.get("classification"),
        }
        await publish(tx.sender_id, "new_transaction", event_payload)
        if tx.receiver_id and tx.receiver_id != tx.sender_id:
            await publish(tx.receiver_id, "new_transaction", event_payload)

    return {"status": "synced", "results": results}
