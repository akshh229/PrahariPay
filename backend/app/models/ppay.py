from uuid import UUID

from pydantic import BaseModel, Field

from app.models.money import PaymentAmount


class SetPpayIdRequest(BaseModel):
    ppay_id: str = Field(..., min_length=6, max_length=120)


class PpayResolveResponse(BaseModel):
    user_id: str
    username: str
    full_name: str | None = None
    ppay_id: str
    is_merchant: bool


class PpayTransferRequest(BaseModel):
    receiver_ppay_id: str = Field(..., min_length=6, max_length=120)
    transaction_id: UUID | None = None
    amount: PaymentAmount
    note: str | None = Field(default=None, max_length=120)
