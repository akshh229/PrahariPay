"""
PrahariPay Auth API
Registration, login, token refresh, keypair generation, and profile.
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_keypair,
)
from app.db.database import get_db
from app.db.models import User
from app.models.auth import (
    KeyPairResponse,
    TokenRefresh,
    TokenResponse,
    UserLogin,
    UserProfile,
    UserRegister,
)
from app.services.user_service import (
    authenticate_user,
    create_user,
)

router = APIRouter()


@router.post("/register", response_model=TokenResponse, status_code=201)
async def register(body: UserRegister, db: Session = Depends(get_db)):
    """Register a new user account."""
    handle = body.username.lower()
    existing = db.query(User).filter(
        (func.lower(User.username) == handle) | (User.ppay_id == handle + '@ppay')
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Username already taken",
        )

    try:
        user = create_user(db, body.username, body.password, body.is_merchant)
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "Username already taken") from error

    access_token = create_access_token({"sub": user.id, "ver": user.auth_version})
    refresh_token = create_refresh_token({"sub": user.id, "ver": user.auth_version})

    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        user_id=user.id,
        username=user.username,
    )


@router.post("/login", response_model=TokenResponse)
async def login(body: UserLogin, db: Session = Depends(get_db)):
    """Authenticate and receive JWT tokens."""
    user = authenticate_user(db, body.username, body.password)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )

    access_token = create_access_token({"sub": user.id, "ver": user.auth_version})
    refresh_token = create_refresh_token({"sub": user.id, "ver": user.auth_version})

    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        user_id=user.id,
        username=user.username,
    )


@router.post("/refresh", response_model=TokenResponse)
async def refresh_token(body: TokenRefresh, db: Session = Depends(get_db)):
    """Exchange a refresh token for a new access token."""
    payload = decode_token(body.refresh_token)
    if payload is None or payload.get("type") != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token",
        )

    user_id = payload.get("sub")
    user = db.query(User).filter(User.id == user_id).first()
    if user is None or payload.get("ver", 0) != user.auth_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is no longer valid",
        )

    access_token = create_access_token({"sub": user.id, "ver": user.auth_version})
    new_refresh = create_refresh_token({"sub": user.id, "ver": user.auth_version})

    return TokenResponse(
        access_token=access_token,
        refresh_token=new_refresh,
        user_id=user.id,
        username=user.username,
    )


@router.get("/profile", response_model=UserProfile)
async def get_profile(current_user: User = Depends(get_current_user)):
    """Get the authenticated user's profile."""
    return UserProfile(
        id=current_user.id,
        username=current_user.username,
        public_key=current_user.public_key,
        balance=current_user.balance,
        offline_credit_limit=current_user.offline_credit_limit,
        offline_spent=float(current_user.offline_spent or 0.0),
        trust_score=current_user.trust_score,
        is_merchant=current_user.is_merchant,
    )


@router.post("/generate-keys", response_model=KeyPairResponse)
async def gen_keys(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Generate an ECDSA keypair. Public key is stored; private key returned once."""
    private_pem, public_pem = generate_keypair()
    current_user.public_key = public_pem
    db.commit()

    return KeyPairResponse(
        public_key=public_pem,
        private_key=private_pem,
    )
