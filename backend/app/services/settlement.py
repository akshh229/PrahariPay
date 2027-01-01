"""Record a funded payment and consume its token in one database transaction."""

import json
from decimal import Decimal

from sqlalchemy import Numeric, cast, func
from sqlalchemy.orm import Session

from app.core.security import verify_signature
from app.core.time import utcnow
from app.db.models import TransactionRecord, UsedToken, User
from app.models.transaction import OnlinePayment, Transaction
from app.services.reconciliation import calculate_risk_score, classify_risk
from app.services.spend_analyzer import categorize_transaction


class SettlementError(ValueError):
    def __init__(self, status_code: int, message: str):
        self.status_code = status_code
        super().__init__(message)


def payment_signature_payload(transaction: Transaction) -> str:
    """Canonical, versioned payload for interoperable signing clients."""
    return json.dumps([
        "praharipay-offline-v1",
        str(transaction.transaction_id),
        transaction.sender_id,
        transaction.receiver_id,
        transaction.merchant_id,
        transaction.invoice_id,
        int((transaction.amount * 100).to_integral_exact()),
        transaction.timestamp.isoformat(timespec="microseconds") + "Z",
        str(transaction.token_id),
    ], separators=(",", ":"), ensure_ascii=False)


def verify_payment(transaction: Transaction, db: Session) -> None:
    sender = db.get(User, transaction.sender_id)
    if sender is None or not sender.public_key or not verify_signature(
        sender.public_key, payment_signature_payload(transaction), transaction.signature
    ):
        raise SettlementError(422, "A valid sender signature is required")


def result_for(record: TransactionRecord) -> dict:
    return {
        "transaction_id": record.transaction_id,
        "risk_score": round(record.risk_score or 0, 4),
        "classification": record.classification,
        "risk_flags": json.loads(record.risk_flags or "[]"),
        "synced": record.synced,
    }


def find_transaction(transaction_id, db: Session):
    return db.query(TransactionRecord).filter_by(transaction_id=str(transaction_id)).first()


def reconcile_transaction(transaction: Transaction, db: Session, *, online: bool = False):
    """Post a single transfer inside the caller's database transaction."""
    existing = find_transaction(transaction.transaction_id, db)
    if existing is not None:
        if not (
            existing.sender_id == transaction.sender_id
            and existing.receiver_id == transaction.receiver_id
            and existing.merchant_id == transaction.merchant_id
            and existing.invoice_id == transaction.invoice_id
            and Decimal(str(existing.amount)) == transaction.amount
            and existing.token_id == str(transaction.token_id)
            and existing.signature == transaction.signature
            and (online or existing.timestamp == transaction.timestamp)
        ):
            raise SettlementError(409, "Payment reference already has different details")
        return existing, False

    if not online:
        verify_payment(transaction, db)
    if transaction.sender_id == transaction.receiver_id:
        raise SettlementError(422, "Sender and recipient must differ")
    if transaction.merchant_id not in (None, transaction.receiver_id):
        raise SettlementError(422, "Merchant must match the recipient")
    receiver = db.get(User, transaction.receiver_id)
    if receiver is None:
        raise SettlementError(404, "Recipient not found")
    token = str(transaction.token_id)
    if db.query(UsedToken).filter_by(token_id=token).first():
        raise SettlementError(409, "Payment token has already been used")

    amount = transaction.amount
    balance = cast(func.coalesce(User.balance, 0), Numeric(16, 2))
    offline_limit = cast(func.coalesce(User.offline_credit_limit, 0), Numeric(16, 2))
    offline_spent = cast(func.coalesce(User.offline_spent, 0), Numeric(16, 2))
    available = db.query(User).filter(
        User.id == transaction.sender_id, balance >= amount,
    )
    updates = {User.balance: func.round(balance - amount, 2)}
    if not online:
        available = available.filter((offline_limit - offline_spent) >= amount)
        updates[User.offline_spent] = func.round(offline_spent + amount, 2)
    if available.update(updates, synchronize_session=False) != 1:
        raise SettlementError(409, "Insufficient available funds or offline credit")

    if db.query(User).filter(User.id == receiver.id).update(
        {User.balance: func.round(balance + amount, 2)}, synchronize_session=False,
    ) != 1:
        raise SettlementError(404, "Recipient not found")

    score, flags = calculate_risk_score(transaction, db, online=online)
    classification = classify_risk(score)
    category = categorize_transaction(transaction.invoice_id, transaction.merchant_id, transaction.receiver_id)
    record = TransactionRecord(
        transaction_id=str(transaction.transaction_id),
        sender_id=transaction.sender_id,
        receiver_id=transaction.receiver_id,
        merchant_id=transaction.merchant_id,
        invoice_id=transaction.invoice_id,
        amount=float(amount),
        timestamp=transaction.timestamp,
        token_id=token,
        signature=transaction.signature,
        propagated_to_peers=transaction.propagated_to_peers,
        synced=True,
        risk_score=score,
        classification=classification,
        risk_flags=json.dumps(flags),
        category=category.value,
    )
    db.add(UsedToken(token_id=token, transaction_id=record.transaction_id))
    db.add(record)
    db.flush()
    return record, True


def settle_online(payment: OnlinePayment, sender_id: str, db: Session):
    receiver = db.get(User, payment.receiver_id)
    transaction = Transaction(
        **payment.model_dump(),
        sender_id=sender_id,
        merchant_id=receiver.id if receiver and receiver.is_merchant else None,
        token_id=payment.transaction_id,
        timestamp=utcnow(),
        signature="authorized-online",
    )
    return reconcile_transaction(transaction, db, online=True)
