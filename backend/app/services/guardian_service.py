"""
PrahariPay Guardian Service
Implements the social-recovery (Web of Trust) model.

- Users designate up to 5 guardians
- Recovery requires a 3-of-N quorum
- Approved recovery replaces the user's public key
"""

from datetime import timedelta
from hashlib import sha256
from secrets import compare_digest, token_urlsafe

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy.exc import IntegrityError

from app.core.security import get_password_hash
from app.api.v1.ppay import resolve_handle
from fastapi import HTTPException

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.time import utcnow
from app.db.models import Guardian, RecoveryApproval, RecoveryRequest, User


# ─── Guardian Management ────────────────────────────────────────────


def _resolve_user(db: Session, identifier: str) -> User | None:
    """Resolve a user by UUID, username, or PrahariPay handle (user@ppay)."""
    # Try by UUID first
    user = db.query(User).filter(User.id == identifier).first()
    if user:
        return user
    try:
        return resolve_handle(identifier, db)
    except HTTPException:
        return None


def register_guardians(
    db: Session, user_id: str, guardian_ids: list[str]
) -> list[Guardian]:
    """Register guardians for a user. Replaces existing set."""
    if len(guardian_ids) > settings.GUARDIAN_MAX:
        raise ValueError(
            f"Maximum {settings.GUARDIAN_MAX} guardians allowed"
        )

    # Resolve all guardian identifiers to real users
    resolved: list[tuple[str, User]] = []
    seen = set()
    for gid in guardian_ids:
        guardian_user = _resolve_user(db, gid)
        if guardian_user is None:
            raise ValueError(f"Guardian user '{gid}' not found")
        if guardian_user.id == user_id:
            raise ValueError("Cannot designate yourself as guardian")
        if guardian_user.id in seen:
            raise ValueError('Each guardian must be a different account')
        seen.add(guardian_user.id)
        resolved.append((guardian_user.id, guardian_user))

    db.query(RecoveryRequest).filter(
        RecoveryRequest.user_id == user_id,
        RecoveryRequest.status.in_(("pending", "approved")),
    ).update({"status": "expired", "claim_digest": None})

    # Revoke existing guardians
    db.query(Guardian).filter(
        Guardian.user_id == user_id, Guardian.status == "active"
    ).update({"status": "revoked"})

    # Create new guardian records
    created = []
    for guardian_id, guardian_user in resolved:
        g = Guardian(
            user_id=user_id,
            guardian_id=guardian_id,
            guardian_name=guardian_user.username if guardian_user else None,
            status="active",
        )
        db.add(g)
        created.append(g)

    db.commit()
    for g in created:
        db.refresh(g)
    return created


def get_guardians(db: Session, user_id: str) -> list[Guardian]:
    return (
        db.query(Guardian)
        .filter(Guardian.user_id == user_id, Guardian.status == "active")
        .all()
    )


# ─── Recovery Flow ──────────────────────────────────────────────────


def initiate_recovery(
    db: Session, user_id: str, new_public_key: str | None = None
) -> tuple[RecoveryRequest, str]:
    """Create a recovery request. Guardians must approve it."""
    # Check user exists
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise ValueError("User not found")

    # Check user has guardians
    guardians = get_guardians(db, user_id)
    quorum = settings.GUARDIAN_QUORUM
    if len({guardian.guardian_id for guardian in guardians}) < quorum:
        raise ValueError(f"Register at least {quorum} distinct guardians before recovery")

    recent = db.query(RecoveryRequest).filter(
        RecoveryRequest.user_id == user_id,
        RecoveryRequest.created_at >= utcnow() - timedelta(hours=1),
    ).count()
    if recent >= 5:
        raise ValueError("Too many recent requests. Try again later.")
    if new_public_key:
        try:
            key = serialization.load_pem_public_key(new_public_key.encode())
            if not isinstance(key, ec.EllipticCurvePublicKey) or not isinstance(key.curve, ec.SECP256R1):
                raise ValueError()
        except (TypeError, ValueError) as error:
            raise ValueError("Use a valid P-256 public key") from error
    claim_code = token_urlsafe(32)

    request = RecoveryRequest(
        user_id=user_id,
        required_approvals=quorum,
        new_public_key=new_public_key,
        claim_digest=sha256(claim_code.encode()).hexdigest(),
        expires_at=utcnow()
        + timedelta(hours=settings.RECOVERY_EXPIRY_HOURS),
    )
    db.add(request)
    db.commit()
    db.refresh(request)
    return request, claim_code


def approve_recovery(
    db: Session, guardian_id: str, recovery_id: str
) -> RecoveryRequest:
    """A guardian approves a recovery request."""
    request = (
        db.query(RecoveryRequest)
        .filter(RecoveryRequest.id == recovery_id)
        .first()
    )
    if request is None:
        raise ValueError("Recovery request not found")
    if request.status != "pending":
        raise ValueError(f"Recovery request is already '{request.status}'")
    if request.expires_at and request.expires_at <= utcnow():
        request.status = "expired"
        request.claim_digest = None
        db.commit()
        raise ValueError("Recovery request has expired")

    # Verify guardian is authorized
    guardian = (
        db.query(Guardian)
        .filter(
            Guardian.user_id == request.user_id,
            Guardian.guardian_id == guardian_id,
            Guardian.status == "active",
        )
        .first()
    )
    if guardian is None:
        raise ValueError("You are not an active guardian for this user")

    # Prevent duplicate approvals
    existing_approval = (
        db.query(RecoveryApproval)
        .filter(
            RecoveryApproval.recovery_id == recovery_id,
            RecoveryApproval.guardian_id == guardian_id,
        )
        .first()
    )
    if existing_approval:
        raise ValueError("You have already approved this recovery request")

    changed = db.query(RecoveryRequest).filter(
        RecoveryRequest.id == recovery_id,
        RecoveryRequest.status == "pending",
        RecoveryRequest.approvals == request.approvals,
    ).update({
        "approvals": request.approvals + 1,
        "status": "approved" if request.approvals + 1 >= request.required_approvals else "pending",
    })
    if not changed:
        db.rollback()
        raise ValueError("Recovery changed. Refresh and try again.")
    db.add(RecoveryApproval(recovery_id=recovery_id, guardian_id=guardian_id))
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise ValueError("This guardian has already approved the request") from error
    db.refresh(request)
    return request


def get_recovery_status(db: Session, recovery_id: str):
    request = db.get(RecoveryRequest, recovery_id)
    if request and request.status in ("pending", "approved") and request.expires_at and request.expires_at <= utcnow():
        request.status = "expired"
        request.claim_digest = None
        db.commit()
    return request


def get_pending_recoveries_for_guardian(db: Session, guardian_id: str):
    """List all pending recovery requests where this user is a guardian."""
    guardian_entries = (
        db.query(Guardian)
        .filter(Guardian.guardian_id == guardian_id, Guardian.status == "active")
        .all()
    )
    user_ids = [g.user_id for g in guardian_entries]
    if not user_ids:
        return []
    return (
        db.query(RecoveryRequest)
        .filter(
            RecoveryRequest.user_id.in_(user_ids),
            RecoveryRequest.status == "pending",
            RecoveryRequest.expires_at > utcnow(),
        )
        .all()
    )



def complete_recovery(db: Session, recovery_id: str, claim_code: str, password: str) -> User:
    request = get_recovery_status(db, recovery_id)
    digest = sha256(claim_code.encode()).hexdigest()
    if (
        request is None or request.status != "approved"
        or request.required_approvals < settings.GUARDIAN_QUORUM
        or not request.claim_digest or not compare_digest(digest, request.claim_digest)
    ):
        raise ValueError("Recovery is not approved, has expired, or the claim code is incorrect")
    if len(password.encode()) > 72:
        raise ValueError("Password must be at most 72 UTF-8 bytes")

    changed = db.query(RecoveryRequest).filter(
        RecoveryRequest.id == recovery_id, RecoveryRequest.status == "approved",
        RecoveryRequest.expires_at > utcnow(),
    ).update({"status": "completed", "claim_digest": None})
    if not changed:
        raise ValueError("Recovery request is no longer available")

    user = db.get(User, request.user_id)
    if user is None:
        db.rollback()
        raise ValueError("User not found")
    user.hashed_password = get_password_hash(password)
    user.public_key = request.new_public_key
    user.auth_version += 1
    db.query(RecoveryRequest).filter(
        RecoveryRequest.user_id == user.id,
        RecoveryRequest.status.in_(("pending", "approved")),
    ).update({"status": "expired", "claim_digest": None})
    db.commit()
    return user
