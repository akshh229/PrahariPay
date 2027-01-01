from datetime import timedelta
from uuid import uuid4

from app.core.security import generate_keypair, get_password_hash, sign_data
from app.core.time import utcnow
from app.db.database import SessionLocal, init_db
from app.db.models import TransactionRecord, UsedToken, User
from app.models.transaction import Transaction
from app.services.reconciliation import reconcile_transaction


def get_or_create_user(
    db,
    username: str,
    is_merchant: bool = False,
    password: str = "password123",
    ppay_id: str | None = None,
) -> User:
    user = db.query(User).filter(User.username == username).first()
    if user is None:
        user = User(
            username=username,
            hashed_password=get_password_hash(password),
            is_merchant=is_merchant,
            balance=10000.0,
            ppay_id=ppay_id,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    else:
        user.hashed_password = get_password_hash(password)
        user.is_merchant = is_merchant
        if ppay_id:
            user.ppay_id = ppay_id
        db.commit()
        db.refresh(user)
    return user


def ensure_admin(db) -> tuple[User, str]:
    admin = db.query(User).filter(User.username == "admin123").first()
    if admin is None:
        admin = User(
            username="admin123",
            hashed_password=get_password_hash("admin123"),
            is_merchant=True,
            balance=250000.0,
            ppay_id="admin123@ppay",
        )
        db.add(admin)
        db.commit()
        db.refresh(admin)
    else:
        admin.hashed_password = get_password_hash("admin123")
        admin.is_merchant = True
        admin.balance = 250000.0
        admin.ppay_id = "admin123@ppay"

    private_key, public_key = generate_keypair()
    admin.public_key = public_key
    db.commit()
    db.refresh(admin)
    return admin, private_key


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
        TransactionRecord.invoice_id.like("DEMO-%"),
    ).delete(synchronize_session=False)
    db.commit()


def build_signature(private_key: str, tx: Transaction) -> str:
    payload = f"{tx.transaction_id}:{tx.sender_id}:{tx.receiver_id}:{tx.amount}:{tx.timestamp.isoformat()}"
    return sign_data(private_key, payload)


def create_tx(
    sender: User,
    receiver: User,
    amount: float,
    invoice_id: str,
    private_key: str | None,
    minutes_ago: int = 0,
    timestamp_override=None,
    propagated_to_peers: int = 1,
    token_override=None,
    bad_signature: bool = False,
):
    tx = Transaction(
        transaction_id=uuid4(),
        sender_id=sender.id,
        receiver_id=receiver.id,
        merchant_id=receiver.id if receiver.is_merchant else None,
        invoice_id=invoice_id,
        amount=amount,
        timestamp=timestamp_override or (utcnow() - timedelta(minutes=minutes_ago)),
        token_id=token_override or uuid4(),
        signature="",
        propagated_to_peers=propagated_to_peers,
        synced=False,
    )

    if bad_signature:
        tx.signature = "simulated_sig_invalid"
    elif private_key:
        tx.signature = build_signature(private_key, tx)
    else:
        tx.signature = f"simulated_sig_{int(utcnow().timestamp())}"

    return tx


def main():
    init_db()
    db = SessionLocal()

    try:
        admin, admin_private_key = ensure_admin(db)
        merchant = get_or_create_user(db, "merchant_demo", is_merchant=True)
        demo_peer = get_or_create_user(
            db,
            "demopeer123",
            is_merchant=True,
            password="demopeer123",
            ppay_id="demopeer123@ppay",
        )
        user_a = get_or_create_user(db, "alice_demo", is_merchant=False)
        user_b = get_or_create_user(db, "bob_demo", is_merchant=False)
        legacy = get_or_create_user(db, "legacy_sender", is_merchant=False)

        if merchant.ppay_id is None:
            merchant.ppay_id = "merchant_demo@ppay"
        if user_a.ppay_id is None:
            user_a.ppay_id = "alice_demo@ppay"
        if user_b.ppay_id is None:
            user_b.ppay_id = "bob_demo@ppay"
        db.commit()

        cleanup_previous_demo(db)

        results = []

        # 1) Valid low amount transfer
        results.append(
            reconcile_transaction(
                create_tx(admin, user_a, 250.0, "DEMO-VALID-LOW", admin_private_key, minutes_ago=30, propagated_to_peers=3),
                db,
            )
        )

        # 2) High amount transfer
        results.append(
            reconcile_transaction(
                create_tx(admin, merchant, 12000.0, "DEMO-HIGH-AMOUNT", admin_private_key, minutes_ago=28, propagated_to_peers=2),
                db,
            )
        )

        # 3) No peer propagation
        results.append(
            reconcile_transaction(
                create_tx(admin, user_b, 700.0, "DEMO-NO-PEERS", admin_private_key, minutes_ago=26, propagated_to_peers=0),
                db,
            )
        )

        # 4) Duplicate token pair
        duplicate_token = uuid4()
        results.append(
            reconcile_transaction(
                create_tx(admin, merchant, 900.0, "DEMO-DUP-TOKEN-1", admin_private_key, minutes_ago=24, token_override=duplicate_token),
                db,
            )
        )
        results.append(
            reconcile_transaction(
                create_tx(admin, merchant, 940.0, "DEMO-DUP-TOKEN-2", admin_private_key, minutes_ago=23, token_override=duplicate_token),
                db,
            )
        )

        # 5) Circular transaction setup: other user pays admin, then admin pays back
        results.append(
            reconcile_transaction(
                create_tx(user_a, admin, 1600.0, "DEMO-CIRCULAR-SEED", None, minutes_ago=12, propagated_to_peers=1),
                db,
            )
        )
        results.append(
            reconcile_transaction(
                create_tx(admin, user_a, 1550.0, "DEMO-CIRCULAR-RETURN", admin_private_key, minutes_ago=11, propagated_to_peers=1),
                db,
            )
        )

        # 6) Burst / velocity sequence within short window
        for idx, amount in enumerate([9000.0, 8500.0, 8200.0, 7900.0, 7600.0, 7300.0], start=1):
            results.append(
                reconcile_transaction(
                    create_tx(
                        admin,
                        merchant,
                        amount,
                        f"DEMO-BURST-{idx}",
                        admin_private_key,
                        minutes_ago=8 - idx,
                        propagated_to_peers=1,
                    ),
                    db,
                )
            )

        # 6b) Guaranteed burst detection with clean low-value sequence
        burst_base = utcnow() + timedelta(hours=2)
        for idx in range(6):
            results.append(
                reconcile_transaction(
                    create_tx(
                        admin,
                        user_b,
                        120.0 + idx,
                        f"DEMO-BURST-GUARANTEE-{idx + 1}",
                        admin_private_key,
                        timestamp_override=burst_base + timedelta(seconds=idx),
                        propagated_to_peers=2,
                    ),
                    db,
                )
            )

        # 7) Invalid signature demo
        results.append(
            reconcile_transaction(
                create_tx(admin, user_b, 1300.0, "DEMO-INVALID-SIGN", admin_private_key, minutes_ago=1, bad_signature=True),
                db,
            )
        )

        # 7b) Explicit Suspicious class demo (0.6 score)
        results.append(
            reconcile_transaction(
                create_tx(
                    admin,
                    merchant,
                    8000.0,
                    "DEMO-SUSPICIOUS",
                    admin_private_key,
                    minutes_ago=1,
                    propagated_to_peers=0,
                    bad_signature=True,
                ),
                db,
            )
        )

        # 7c) Explicit Likely Fraud class demo (duplicate + high amount + invalid sig)
        fraud_token = uuid4()
        results.append(
            reconcile_transaction(
                create_tx(
                    admin,
                    merchant,
                    10000.0,
                    "DEMO-FRAUD-SEED",
                    admin_private_key,
                    minutes_ago=1,
                    token_override=fraud_token,
                    propagated_to_peers=1,
                ),
                db,
            )
        )
        results.append(
            reconcile_transaction(
                create_tx(
                    admin,
                    merchant,
                    10000.0,
                    "DEMO-FRAUD",
                    admin_private_key,
                    minutes_ago=1,
                    token_override=fraud_token,
                    propagated_to_peers=0,
                    bad_signature=True,
                ),
                db,
            )
        )

        # 8) Simulated signature from admin (temporarily remove sender key)
        original_admin_key = admin.public_key
        admin.public_key = None
        db.commit()
        try:
            results.append(
                reconcile_transaction(
                    create_tx(admin, user_a, 333.0, "DEMO-SIMULATED-ADMIN", None, minutes_ago=120, propagated_to_peers=2),
                    db,
                )
            )
        finally:
            admin.public_key = original_admin_key
            db.commit()

        # 9) Simulated signature demo from user without key
        results.append(
            reconcile_transaction(
                create_tx(legacy, admin, 500.0, "DEMO-SIM-SIGN", None, minutes_ago=0, propagated_to_peers=1),
                db,
            )
        )

        # 10) Incoming merchant-side transactions to admin for dashboard views
        results.append(
            reconcile_transaction(
                create_tx(demo_peer, admin, 1800.0, "DEMO-INCOMING-VALID", None, minutes_ago=18, propagated_to_peers=2),
                db,
            )
        )
        results.append(
            reconcile_transaction(
                create_tx(demo_peer, admin, 9200.0, "DEMO-INCOMING-HIGH", None, minutes_ago=16, propagated_to_peers=1),
                db,
            )
        )
        incoming_dup_token = uuid4()
        results.append(
            reconcile_transaction(
                create_tx(
                    demo_peer,
                    admin,
                    7000.0,
                    "DEMO-INCOMING-DUP-SEED",
                    None,
                    minutes_ago=15,
                    token_override=incoming_dup_token,
                    propagated_to_peers=0,
                ),
                db,
            )
        )
        results.append(
            reconcile_transaction(
                create_tx(
                    demo_peer,
                    admin,
                    7000.0,
                    "DEMO-INCOMING-DUP",
                    None,
                    minutes_ago=14,
                    token_override=incoming_dup_token,
                    propagated_to_peers=0,
                ),
                db,
            )
        )

        demo_count = (
            db.query(TransactionRecord)
            .filter(
                TransactionRecord.sender_id == admin.id,
                TransactionRecord.invoice_id.like("DEMO-%"),
            )
            .count()
        )

        print("✅ Demo seed complete")
        print(f"admin username: admin123")
        print(f"admin password: admin123")
        print(f"admin ppay_id: {admin.ppay_id}")
        print(f"peer username: demopeer123")
        print(f"peer password: demopeer123")
        print(f"peer ppay_id: {demo_peer.ppay_id}")
        print(f"demo transactions from admin: {demo_count}")
        print("recent reconciliation outcomes:")
        for item in results[-8:]:
            print(
                f" - {item['classification']:<24} score={item['risk_score']:<5} flags={','.join(item['risk_flags']) if item['risk_flags'] else 'NONE'}"
            )
    finally:
        db.close()


if __name__ == "__main__":
    main()
