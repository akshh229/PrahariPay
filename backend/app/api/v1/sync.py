"""Settle authenticated online payments and signed offline receipts."""

from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.database import get_db
from app.db.models import TransactionRecord, User
from app.models.transaction import OnlinePayment, Transaction
from app.services.event_bus import publish
from app.services.settlement import SettlementError, reconcile_transaction, result_for, settle_online

router = APIRouter()


async def publish_payment(record: TransactionRecord):
    payload = {
        **result_for(record),
        "amount": record.amount,
        "sender_id": record.sender_id,
        "receiver_id": record.receiver_id,
        "timestamp": record.timestamp.isoformat() + "Z",
    }
    for user_id in {record.sender_id, record.receiver_id}:
        await publish(user_id, "new_transaction", payload)


@router.post("/sync")
async def sync_transactions(
    transactions: Annotated[list[Transaction], Body(max_length=100)],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if any(current_user.id not in (tx.sender_id, tx.receiver_id) for tx in transactions):
        raise HTTPException(status_code=403, detail="Only payment participants can sync")

    try:
        settled = [reconcile_transaction(tx, db) for tx in transactions]
        db.commit()
    except SettlementError as error:
        db.rollback()
        raise HTTPException(error.status_code, str(error)) from error
    except (IntegrityError, OperationalError) as error:
        db.rollback()
        raise HTTPException(409, "Payment conflict. Retry with the same reference.") from error

    for record, created in settled:
        if created:
            await publish_payment(record)
    return {"status": "synced", "results": [result_for(record) for record, _ in settled]}


@router.post("/payments")
async def create_payment(
    payment: OnlinePayment,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        record, created = settle_online(payment, current_user.id, db)
        db.commit()
    except SettlementError as error:
        db.rollback()
        raise HTTPException(error.status_code, str(error)) from error
    except (IntegrityError, OperationalError) as error:
        db.rollback()
        raise HTTPException(409, "Payment conflict. Retry with the same reference.") from error

    if created:
        await publish_payment(record)
    return {**result_for(record), "balance": current_user.balance}
