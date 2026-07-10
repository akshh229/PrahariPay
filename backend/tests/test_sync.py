"""
Tests for Sync API — transaction submission and AI reconciliation.
"""

import uuid

import pytest

from app.core.time import utcnow


def make_transaction(**overrides):
    """Helper to build a valid transaction payload."""
    defaults = {
        "transaction_id": str(uuid.uuid4()),
        "sender_id": "user_001",
        "receiver_id": "merchant_001",
        "merchant_id": "merchant_001",
        "invoice_id": "INV-001",
        "amount": 500.0,
        "timestamp": utcnow().isoformat(),
        "token_id": str(uuid.uuid4()),
        "signature": "simulated_sig_" + str(int(utcnow().timestamp())),
        "propagated_to_peers": 1,
        "synced": False,
    }
    defaults.update(overrides)
    return defaults


def make_authenticated_transaction(sender_id: str, merchant_id: str = "merchant_001", **overrides):
    """Build a transaction owned by the authenticated sender."""
    return make_transaction(
        sender_id=sender_id,
        receiver_id=merchant_id,
        merchant_id=merchant_id,
        **overrides,
    )


class TestSync:
    def test_sync_single_transaction(self, client, registered_user, auth_header):
        tx = make_authenticated_transaction(registered_user["user_id"])
        resp = client.post("/api/v1/sync", json=[tx], headers=auth_header)
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "synced"
        assert len(data["results"]) == 1
        result = data["results"][0]
        assert "risk_score" in result
        assert "classification" in result
        assert result["synced"] is True

    def test_sync_multiple_transactions(self, client, registered_user, auth_header):
        txs = [
            make_authenticated_transaction(registered_user["user_id"])
            for _ in range(3)
        ]
        resp = client.post("/api/v1/sync", json=txs, headers=auth_header)
        assert resp.status_code == 200
        assert len(resp.json()["results"]) == 3

    def test_sync_high_amount_flagged(self, client, registered_user, auth_header):
        tx = make_authenticated_transaction(
            registered_user["user_id"],
            amount=10000.0,
        )
        resp = client.post("/api/v1/sync", json=[tx], headers=auth_header)
        result = resp.json()["results"][0]
        assert result["risk_score"] > 0
        assert "HIGH_AMOUNT" in result["risk_flags"]

    def test_sync_duplicate_token_flagged(self, client, registered_user, auth_header):
        token = str(uuid.uuid4())
        tx1 = make_authenticated_transaction(registered_user["user_id"], token_id=token)
        tx2 = make_authenticated_transaction(registered_user["user_id"], token_id=token)

        # First sync
        client.post("/api/v1/sync", json=[tx1], headers=auth_header)

        # Second sync with same token
        resp = client.post("/api/v1/sync", json=[tx2], headers=auth_header)
        result = resp.json()["results"][0]
        assert "DUPLICATE_TOKEN" in result["risk_flags"]
        assert result["risk_score"] >= 0.5

    def test_sync_duplicate_transaction_id_is_idempotent(self, client, registered_user, auth_header):
        tx_id = str(uuid.uuid4())
        tx = make_authenticated_transaction(
            registered_user["user_id"],
            transaction_id=tx_id,
        )

        first = client.post("/api/v1/sync", json=[tx], headers=auth_header)
        assert first.status_code == 200

        second = client.post("/api/v1/sync", json=[tx], headers=auth_header)
        assert second.status_code == 200
        second_result = second.json()["results"][0]
        assert second_result["transaction_id"] == tx_id
        assert second_result["synced"] is True

    def test_sync_valid_low_amount(self, client, registered_user, auth_header):
        tx = make_authenticated_transaction(
            registered_user["user_id"],
            amount=100.0,
            propagated_to_peers=3,
        )
        resp = client.post("/api/v1/sync", json=[tx], headers=auth_header)
        result = resp.json()["results"][0]
        assert result["classification"] == "Valid"

    def test_sync_empty_list(self, client, auth_header):
        resp = client.post("/api/v1/sync", json=[], headers=auth_header)
        assert resp.status_code == 200
        assert resp.json()["results"] == []

    def test_synced_tx_appears_in_ledger(self, client, registered_user, auth_header, merchant_user):
        tx = make_authenticated_transaction(
            registered_user["user_id"],
            merchant_id=merchant_user["user_id"],
        )
        client.post("/api/v1/sync", json=[tx], headers=auth_header)

        resp = client.get(
            f"/api/v1/ledger/{registered_user['user_id']}",
            headers=auth_header,
        )
        assert resp.status_code == 200
        txs = resp.json()["transactions"]
        assert len(txs) >= 1
        assert txs[0]["transaction_id"] == tx["transaction_id"]

    def test_synced_tx_appears_in_merchant(self, client, registered_user, auth_header, merchant_user):
        tx = make_authenticated_transaction(
            registered_user["user_id"],
            merchant_id=merchant_user["user_id"],
        )
        client.post("/api/v1/sync", json=[tx], headers=auth_header)

        resp = client.get(
            f"/api/v1/merchant/{merchant_user['user_id']}/transactions"
        )
        assert resp.status_code == 200
        txs = resp.json()["transactions"]
        assert len(txs) >= 1

    def test_sync_requires_auth(self, client):
        tx = make_transaction()
        resp = client.post("/api/v1/sync", json=[tx])
        assert resp.status_code in (401, 403)

    def test_sync_rejects_sender_mismatch(self, client, auth_header):
        tx = make_transaction(sender_id="someone_else")
        resp = client.post("/api/v1/sync", json=[tx], headers=auth_header)
        assert resp.status_code == 403
