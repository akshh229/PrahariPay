from uuid import uuid4


def test_gossip_copy_is_canonical_deduplicated_and_private(
    client, funded_sender, merchant_user, auth_header, merchant_header,
):
    payment_id = str(uuid4())
    assert client.post("/api/v1/payments", headers=auth_header, json={
        "transaction_id": payment_id,
        "receiver_id": merchant_user["user_id"],
        "amount": "12.34",
    }).status_code == 200
    payload = {
        "message_id": str(uuid4()),
        "transaction_id": payment_id,
        "source_peer_id": funded_sender[0].id,
        "payload": "{}",
        "hops": 1,
    }
    assert client.post("/api/v1/gossip", json=payload).status_code in (401, 403)
    assert client.post("/api/v1/gossip", json=payload, headers=auth_header).json()["status"] == "accepted"
    assert client.post("/api/v1/gossip", json=payload, headers=auth_header).json()["status"] == "duplicate"
    path = f"/api/v1/gossip/reconstruct/{payment_id}"
    copy = client.get(path, headers=auth_header)
    assert copy.json()["transaction"]["amount"] == "12.34"
    assert client.get(path, headers=merchant_header).status_code == 404
    assert client.get("/api/v1/gossip/stats", headers=merchant_header).json()["total_messages"] == 0

    collision = {
        **payload,
        "transaction_id": payment_id,
    }
    assert client.post("/api/v1/gossip", json=collision, headers=merchant_header).status_code == 409


def test_gossip_handles_legacy_non_uuid_record(
    client, db_session, registered_user, merchant_user, auth_header,
):
    from app.core.time import utcnow
    from app.db.models import TransactionRecord

    legacy_id = "demo_tx_legacy_123"
    db_session.add(TransactionRecord(
        transaction_id=legacy_id,
        sender_id=registered_user["user_id"],
        receiver_id=merchant_user["user_id"],
        merchant_id=merchant_user["user_id"],
        amount=42.5,
        timestamp=utcnow(),
        token_id="demo_tok_legacy_123",
        signature="demo_signature",
        synced=True,
    ))
    db_session.commit()

    resp = client.post("/api/v1/gossip", headers=auth_header, json={
        "message_id": str(uuid4()),
        "transaction_id": legacy_id,
        "source_peer_id": registered_user["user_id"],
        "payload": "{}",
        "hops": 1,
    })
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "accepted"
    reconstructed = client.get(f"/api/v1/gossip/reconstruct/{legacy_id}", headers=auth_header)
    assert reconstructed.status_code == 200
    assert reconstructed.json()["transaction"]["amount"] == "42.50"
