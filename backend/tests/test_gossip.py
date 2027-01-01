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
