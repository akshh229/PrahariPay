"""Seed an isolated local demo database using the real settlement rules.

Refuses to run when APP_ENV=production. Every accepted transaction is funded
and signed with a real ECDSA P-256 keypair matching payment_signature_payload.
Duplicate-token and invalid-signature attempts are demonstrated as rejections.
"""

from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

from app.core.config import settings
from app.core.security import generate_keypair, get_password_hash, sign_data
from app.core.time import utcnow
from app.db.database import SessionLocal, init_db
from app.db.models import TransactionRecord, UsedToken, User
from app.models.transaction import OnlinePayment, Transaction
from app.services.settlement import (
    SettlementError,
    payment_signature_payload,
    reconcile_transaction,
    result_for,
    settle_online,
)


def get_or_create_user(
    db,
    username: str,
    *,
    is_merchant: bool = False,
    password: str = "password123",
    ppay_id: str | None = None,
    balance: float = 100_000.0,
    offline_credit_limit: float = 100_000.0,
) -> tuple[User, str]:
    user = db.query(User).filter(User.username == username).first()
    private_key, public_key = generate_keypair()
    if user is None:
        user = User(
            username=username,
            hashed_password=get_password_hash(password),
            is_merchant=is_merchant,
            balance=balance,
            offline_credit_limit=offline_credit_limit,
            offline_spent=0.0,
            ppay_id=ppay_id,
            public_key=public_key,
        )
        db.add(user)
    else:
        user.hashed_password = get_password_hash(password)
        user.is_merchant = is_merchant
        user.balance = balance
        user.offline_credit_limit = offline_credit_limit
        user.offline_spent = 0.0
        user.public_key = public_key
        if ppay_id:
            user.ppay_id = ppay_id
    db.commit()
    db.refresh(user)
    return user, private_key


def cleanup_previous_demo(db):
    demo_rows = (
        db.query(TransactionRecord)
        .filter(TransactionRecord.invoice_id.like("DEMO-%"))
        .all()
    )
    tx_ids = [row.transaction_id for row in demo_rows]
    token_ids = [row.token_id for row in demo_rows]
    if tx_ids:
        db.query(UsedToken).filter(UsedToken.transaction_id.in_(tx_ids)).delete(
            synchronize_session=False
        )
    if token_ids:
        db.query(UsedToken).filter(UsedToken.token_id.in_(token_ids)).delete(
            synchronize_session=False
        )
    db.query(TransactionRecord).filter(
        TransactionRecord.invoice_id.like("DEMO-%")
    ).delete(synchronize_session=False)
    db.commit()


def build_signed_tx(
    sender: User,
    receiver: User,
    amount: str | float | Decimal,
    invoice_id: str,
    private_key: str,
    *,
    minutes_ago: int = 0,
    timestamp_override=None,
    propagated_to_peers: int = 1,
    token_override=None,
    bad_signature: bool = False,
) -> Transaction:
    tx = Transaction(
        transaction_id=uuid4(),
        sender_id=sender.id,
        receiver_id=receiver.id,
        merchant_id=receiver.id if receiver.is_merchant else None,
        invoice_id=invoice_id,
        amount=Decimal(str(amount)),
        timestamp=timestamp_override or (utcnow() - timedelta(minutes=minutes_ago)),
        token_id=token_override or uuid4(),
        signature="pending",
        propagated_to_peers=propagated_to_peers,
        synced=False,
    )
    if bad_signature:
        tx.signature = "invalid-signature"
    else:
        tx.signature = sign_data(private_key, payment_signature_payload(tx))
    return tx


def main():
    if settings.ENVIRONMENT == "production":
        raise RuntimeError("Refusing to seed demo data in production")

    init_db()
    db = SessionLocal()
    try:
        cleanup_previous_demo(db)

        admin, admin_key = get_or_create_user(
            db,
            "admin123",
            is_merchant=True,
            password="admin123",
            ppay_id="admin123@ppay",
            balance=250_000.0,
            offline_credit_limit=250_000.0,
        )
        merchant, _ = get_or_create_user(
            db,
            "merchant_demo",
            is_merchant=True,
            ppay_id="merchant_demo@ppay",
        )
        demo_peer, peer_key = get_or_create_user(
            db,
            "demopeer123",
            is_merchant=True,
            password="demopeer123",
            ppay_id="demopeer123@ppay",
        )
        alice, alice_key = get_or_create_user(
            db, "alice_demo", is_merchant=False, ppay_id="alice_demo@ppay"
        )
        bob, _ = get_or_create_user(
            db, "bob_demo", is_merchant=False, ppay_id="bob_demo@ppay"
        )

        settled_results = []
        rejected_results = []

        def record_offline(tx: Transaction, label: str):
            try:
                rec, _ = reconcile_transaction(tx, db)
                db.commit()
                settled_results.append((label, result_for(rec)))
            except SettlementError as error:
                db.rollback()
                rejected_results.append((label, error.status_code, str(error)))

        def record_online(sender: User, receiver: User, amount: str, invoice_id: str):
            payment = OnlinePayment(
                transaction_id=uuid4(),
                receiver_id=receiver.id,
                amount=Decimal(amount),
                invoice_id=invoice_id,
            )
            rec, _ = settle_online(payment, sender.id, db)
            db.commit()
            settled_results.append((invoice_id, result_for(rec)))

        # 1) Valid low-amount offline transfer
        record_offline(
            build_signed_tx(admin, alice, "250.00", "DEMO-VALID-LOW", admin_key, minutes_ago=30, propagated_to_peers=3),
            "DEMO-VALID-LOW",
        )

        # 2) Online payment (no peer-propagation penalty)
        record_online(admin, merchant, "420.50", "DEMO-ONLINE-PAYMENT")

        # 3) High-amount offline transfer
        record_offline(
            build_signed_tx(admin, merchant, "12000.00", "DEMO-HIGH-AMOUNT", admin_key, minutes_ago=28, propagated_to_peers=2),
            "DEMO-HIGH-AMOUNT",
        )

        # 4) Offline transfer with zero peer propagation
        record_offline(
            build_signed_tx(admin, bob, "700.00", "DEMO-NO-PEERS", admin_key, minutes_ago=26, propagated_to_peers=0),
            "DEMO-NO-PEERS",
        )

        # 5) Duplicate token: first settles, second is rejected (409)
        shared_token = uuid4()
        record_offline(
            build_signed_tx(admin, merchant, "900.00", "DEMO-DUP-TOKEN-1", admin_key, minutes_ago=24, token_override=shared_token),
            "DEMO-DUP-TOKEN-1",
        )
        record_offline(
            build_signed_tx(admin, merchant, "940.00", "DEMO-DUP-TOKEN-2", admin_key, minutes_ago=23, token_override=shared_token),
            "DEMO-DUP-TOKEN-2",
        )

        # 6) Circular transaction pair (alice -> admin -> alice)
        record_offline(
            build_signed_tx(alice, admin, "1600.00", "DEMO-CIRCULAR-SEED", alice_key, minutes_ago=12, propagated_to_peers=1),
            "DEMO-CIRCULAR-SEED",
        )
        record_offline(
            build_signed_tx(admin, alice, "1550.00", "DEMO-CIRCULAR-RETURN", admin_key, minutes_ago=11, propagated_to_peers=1),
            "DEMO-CIRCULAR-RETURN",
        )

        # 7) Burst / velocity sequence within a short window
        for idx, amount in enumerate(["9000.00", "8500.00", "8200.00", "7900.00", "7600.00", "7300.00"], start=1):
            label = f"DEMO-BURST-{idx}"
            record_offline(
                build_signed_tx(admin, merchant, amount, label, admin_key, minutes_ago=8 - idx, propagated_to_peers=1),
                label,
            )

        # 8) Invalid signature is rejected (422) and leaves balances unchanged
        record_offline(
            build_signed_tx(admin, bob, "1300.00", "DEMO-INVALID-SIGN", admin_key, minutes_ago=1, bad_signature=True),
            "DEMO-INVALID-SIGN",
        )

        # 9) Incoming merchant-side payments to admin
        record_offline(
            build_signed_tx(demo_peer, admin, "1800.00", "DEMO-INCOMING-VALID", peer_key, minutes_ago=18, propagated_to_peers=2),
            "DEMO-INCOMING-VALID",
        )
        record_offline(
            build_signed_tx(demo_peer, admin, "9200.00", "DEMO-INCOMING-HIGH", peer_key, minutes_ago=16, propagated_to_peers=1),
            "DEMO-INCOMING-HIGH",
        )

        print("Demo seed complete")
        print(f"admin: admin123 / admin123 ({admin.ppay_id}) balance={admin.balance:.2f} offline_spent={admin.offline_spent:.2f}")
        print(f"peer:  demopeer123 / demopeer123 ({demo_peer.ppay_id})")
        print(f"settled: {len(settled_results)}, rejected: {len(rejected_results)}")
        for label, outcome in settled_results[-6:]:
            flags = ",".join(outcome["risk_flags"]) or "NONE"
            print(f" - [SETTLED]  {label:<22} {outcome['classification']:<24} score={outcome['risk_score']:<5} flags={flags}")
        for label, status_code, detail in rejected_results:
            print(f" - [REJECTED] {label:<22} status={status_code} reason={detail}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
