"""Payment invariants exercised through the HTTP API."""

from uuid import uuid4

from app.core.security import sign_data
from app.core.time import utcnow
from app.db.models import TransactionRecord, UsedToken, User
from app.models.transaction import Transaction
from app.services.settlement import payment_signature_payload


def signed_payment(sender, receiver, private_key, **changes):
    values = {
        "transaction_id": uuid4(),
        "sender_id": sender.id,
        "receiver_id": receiver,
        "merchant_id": receiver,
        "amount": "12.35",
        "timestamp": utcnow(),
        "token_id": uuid4(),
        "signature": "pending",
        "propagated_to_peers": 1,
    }
    values.update(changes)
    tx = Transaction(**values)
    tx.signature = sign_data(private_key, payment_signature_payload(tx))
    return tx.model_dump(mode="json")


def test_receiver_can_submit_signed_receipt_once(client, funded_sender, merchant_user, merchant_header, db_session):
    sender, key = funded_sender
    receiver = merchant_user["user_id"]
    tx = signed_payment(sender, receiver, key)
    for _ in range(2):
        response = client.post("/api/v1/sync", json=[tx], headers=merchant_header)
        assert response.status_code == 200, response.text
        assert response.json()["results"][0]["synced"]
    db_session.refresh(sender)
    assert sender.balance == 19_987.65
    assert db_session.get(User, receiver).balance == 12.35
    assert db_session.query(UsedToken).count() == 1


def test_invalid_signature_leaves_ledger_unmodified(client, funded_sender, merchant_user, auth_header, db_session):
    sender, key = funded_sender
    tx = signed_payment(sender, merchant_user["user_id"], key)
    tx["signature"] = "invalid"
    response = client.post("/api/v1/sync", json=[tx], headers=auth_header)
    assert response.status_code == 422
    assert db_session.query(TransactionRecord).count() == 0


def test_batch_rolls_back_on_duplicate_token(client, funded_sender, merchant_user, auth_header, db_session):
    sender, key = funded_sender
    token = uuid4()
    transactions = [signed_payment(sender, merchant_user["user_id"], key, token_id=token) for _ in range(2)]
    response = client.post("/api/v1/sync", json=transactions, headers=auth_header)
    assert response.status_code == 409
    db_session.refresh(sender)
    assert sender.balance == 20_000
    assert db_session.query(TransactionRecord).count() == db_session.query(UsedToken).count() == 0


def test_online_payment_validates_funds_precision_and_retry(client, funded_sender, merchant_user, auth_header, db_session):
    sender, _ = funded_sender
    payment = {
        "transaction_id": str(uuid4()), "receiver_id": merchant_user["user_id"], "amount": "20000.01",
    }
    assert client.post("/api/v1/payments", json=payment, headers=auth_header).status_code == 409
    for invalid in ("Infinity", "0.001", "-10"):
        response = client.post("/api/v1/payments", json={**payment, "amount": invalid}, headers=auth_header)
        assert response.status_code == 422
    payment["amount"] = "100.99"
    for _ in range(2):
        response = client.post("/api/v1/payments", json=payment, headers=auth_header)
        assert response.status_code == 200, response.text
        assert response.json()["balance"] == 19_899.01
    assert client.post("/api/v1/payments", json={**payment, "amount": "200"}, headers=auth_header).status_code == 409
    db_session.refresh(sender)
    assert sender.balance == 19_899.01
    assert db_session.query(TransactionRecord).count() == 1


def test_merchant_history_requires_owner(client, funded_sender, merchant_user, merchant_header, auth_header):
    sender, key = funded_sender
    merchant = merchant_user["user_id"]
    tx = signed_payment(sender, merchant, key)
    assert client.post("/api/v1/sync", json=[tx], headers=auth_header).status_code == 200
    path = f"/api/v1/merchant/{merchant}/transactions"
    assert client.get(path).status_code in (401, 403)
    assert client.get(path, headers=auth_header).status_code == 403
    assert client.get(path, headers=merchant_header).json()["transactions"][0]["transaction_id"] == tx["transaction_id"]
