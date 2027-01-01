"""Authenticated receipt copies for payment participants."""

from decimal import Decimal
import json
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy import distinct, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import get_current_user
from app.core.time import utcnow
from app.db.database import get_db
from app.db.models import GossipMessage, User
from app.models.gossip import GossipPayload, GossipResponse, GossipStats
from app.models.transaction import Transaction
from app.services.gossip_service import receive_gossip
from app.services.settlement import SettlementError, find_transaction, verify_payment

router = APIRouter()


def owned_copies(db: Session, user_id: str):
    cutoff = utcnow() - timedelta(days=30)
    return db.query(GossipMessage).filter(
        GossipMessage.source_peer_id == user_id, GossipMessage.received_at >= cutoff,
        GossipMessage.payload.like('{"receipt_v1":%'),
    )


@router.post("/gossip", response_model=GossipResponse)
async def submit_gossip(
    body: GossipPayload, db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    if body.hops > settings.MAX_GOSSIP_HOPS:
        raise HTTPException(422, "Hop limit exceeded")
    record = find_transaction(body.transaction_id, db)
    if record is not None:
        if user.id not in (record.sender_id, record.receiver_id):
            raise HTTPException(403, "Forbidden")
        payment = {
            name: getattr(record, name)
            for name in Transaction.model_fields if hasattr(record, name)
        }
        try:
            payload = Transaction.model_validate(payment).model_dump(mode="json")
        except ValidationError:
            payload = {
                "transaction_id": record.transaction_id,
                "sender_id": record.sender_id,
                "receiver_id": record.receiver_id,
                "merchant_id": record.merchant_id,
                "invoice_id": record.invoice_id,
                "amount": f"{Decimal(str(record.amount)):.2f}",
                "timestamp": record.timestamp.isoformat() if record.timestamp else None,
                "token_id": record.token_id,
                "signature": record.signature,
                "propagated_to_peers": record.propagated_to_peers or 0,
                "synced": bool(record.synced),
            }
    else:
        try:
            tx = Transaction.model_validate_json(body.payload)
        except ValidationError as error:
            raise HTTPException(422, "A complete signed receipt is required") from error
        if str(tx.transaction_id) != body.transaction_id or user.id not in (tx.sender_id, tx.receiver_id):
            raise HTTPException(403, "Receipt does not belong to this account")
        try:
            verify_payment(tx, db)
        except SettlementError as error:
            raise HTTPException(error.status_code, str(error)) from error
        payload = tx.model_dump(mode="json")
        payload["synced"] = False

    copies = owned_copies(db, user.id)
    if copies.filter(GossipMessage.transaction_id == body.transaction_id).first():
        return GossipResponse(status="duplicate", message_id=body.message_id, propagated=False, hops=body.hops)
    if copies.count() >= 5_000:
        raise HTTPException(429, "Receipt storage quota reached")
    try:
        return receive_gossip(
            db, body.message_id, body.transaction_id, user.id,
            json.dumps({"receipt_v1": payload}), body.hops,
        )
    except ValueError as error:
        db.rollback()
        raise HTTPException(409, str(error)) from error
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "Receipt reference already exists") from error


@router.get("/gossip/reconstruct/{transaction_id}")
async def reconstruct(
    transaction_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    copies = owned_copies(db, user.id).filter(
        GossipMessage.transaction_id == transaction_id,
    ).order_by(GossipMessage.received_at.asc()).limit(20).all()
    if not copies:
        raise HTTPException(404, "No receipt copy found for this account")
    return {
        "transaction": json.loads(copies[0].payload)["receipt_v1"],
        "gossip_copies": len(copies),
        "sources": [user.id],
        "first_seen": copies[0].received_at.isoformat(),
    }


@router.get("/gossip/stats", response_model=GossipStats)
async def gossip_stats(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    count, transactions, avg_hops = owned_copies(db, user.id).with_entities(
        func.count(), func.count(distinct(GossipMessage.transaction_id)), func.avg(GossipMessage.hops),
    ).one()
    return GossipStats(total_messages=count, unique_transactions=transactions, avg_hops=avg_hops)
