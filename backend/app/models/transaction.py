from datetime import UTC, datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.models.money import PaymentAmount


class Transaction(BaseModel):
    """Schema for incoming transactions from mobile clients."""

    transaction_id: UUID
    sender_id: str
    receiver_id: str
    merchant_id: Optional[str] = None
    invoice_id: Optional[str] = None
    amount: PaymentAmount
    timestamp: datetime
    token_id: UUID
    signature: str = Field(min_length=1, max_length=1024)
    propagated_to_peers: int = Field(0, ge=0, le=10_000)
    synced: bool = False


    @field_validator("timestamp")
    @classmethod
    def utc_timestamp(cls, timestamp: datetime) -> datetime:
        if timestamp.tzinfo:
            return timestamp.astimezone(UTC).replace(tzinfo=None)
        return timestamp


class OnlinePayment(BaseModel):
    transaction_id: UUID
    receiver_id: str = Field(min_length=1, max_length=120)
    amount: PaymentAmount
    invoice_id: str | None = Field(default=None, max_length=120)


class TransactionResult(BaseModel):
    """Schema returned after reconciliation."""

    transaction_id: UUID
    risk_score: float
    classification: str
    risk_flags: List[str] = []
    synced: bool = True


class TransactionDetail(BaseModel):
    """Full transaction detail for ledger / merchant views."""

    transaction_id: str
    sender_id: str
    receiver_id: str
    merchant_id: Optional[str] = None
    invoice_id: Optional[str] = None
    amount: float
    timestamp: datetime
    token_id: str
    signature: str
    propagated_to_peers: int = 0
    synced: bool = False
    risk_score: Optional[float] = None
    classification: Optional[str] = None
    risk_flags: Optional[List[str]] = None
