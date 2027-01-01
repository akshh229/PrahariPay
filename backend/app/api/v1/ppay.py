import re
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.v1.sync import create_payment
from app.core.deps import get_current_user
from app.db.database import get_db
from app.db.models import User
from app.models.ppay import PpayResolveResponse, PpayTransferRequest, SetPpayIdRequest
from app.models.transaction import OnlinePayment

router = APIRouter()


def resolve_handle(identifier: str, db: Session) -> User:
    name = identifier.strip().lower().removesuffix("@ppay")
    user = db.query(User).filter_by(ppay_id=name + "@ppay").first()
    if user is not None:
        return user
    matches = db.query(User).filter(func.lower(User.username) == name).limit(2).all()
    if len(matches) != 1:
        raise HTTPException(status_code=404, detail="PrahariPay ID not found")
    return matches[0]


def profile(user: User) -> dict:
    return {
        "user_id": user.id,
        "username": user.username,
        "full_name": user.username,
        "ppay_id": user.ppay_id or f"{user.username.lower()}@ppay",
        "is_merchant": user.is_merchant,
        "trust_score": user.trust_score,
    }


@router.post("/auth/set-ppay-id")
async def set_ppay_id(body: SetPpayIdRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    handle = body.ppay_id.strip().lower()
    if not re.fullmatch(r"[a-z0-9_]{3,50}@ppay", handle):
        raise HTTPException(400, "Use 3–50 letters, digits or underscores followed by @ppay")
    reserved = db.query(User).filter(
        func.lower(User.username) == handle.removesuffix("@ppay"), User.id != user.id,
    ).first()
    if reserved:
        raise HTTPException(409, "PrahariPay ID is already reserved")
    try:
        user.ppay_id = handle
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "PrahariPay ID is already in use") from error
    return {"ppay_id": handle}


@router.get("/auth/resolve-ppay/{ppay_id}")
@router.get("/resolve-ppay-id/{ppay_id}", response_model=PpayResolveResponse)
async def resolve_ppay_id(ppay_id: str, db: Session = Depends(get_db)):
    return profile(resolve_handle(ppay_id, db))


@router.post("/transfers/ppay")
async def transfer_via_ppay_id(
    body: PpayTransferRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    receiver = resolve_handle(body.receiver_ppay_id, db)
    payment = OnlinePayment(
        transaction_id=body.transaction_id or uuid4(),
        receiver_id=receiver.id,
        amount=body.amount,
        invoice_id=body.note,
    )
    result = await create_payment(payment, db, current_user)
    return {**result, "status": "synced", "receiver": profile(receiver)}
