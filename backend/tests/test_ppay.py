from app.db.models import TransactionRecord


class TestPpayId:
    def test_set_ppay_id_success(self, client, auth_header):
        resp = client.post(
            "/api/v1/auth/set-ppay-id",
            headers=auth_header,
            json={"ppay_id": "alice_123@ppay"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["ppay_id"] == "alice_123@ppay"

    def test_set_ppay_id_invalid_format(self, client, auth_header):
        resp = client.post(
            "/api/v1/auth/set-ppay-id",
            headers=auth_header,
            json={"ppay_id": "bad-handle@ppay"},
        )
        assert resp.status_code == 400

    def test_set_ppay_id_duplicate_case_insensitive(self, client, auth_header):
        first = client.post(
            "/api/v1/auth/register",
            json={"username": "ppay_owner", "password": "password123"},
        ).json()
        first_header = {"Authorization": f"Bearer {first['access_token']}"}
        client.post(
            "/api/v1/auth/set-ppay-id",
            headers=first_header,
            json={"ppay_id": "merchant_x@ppay"},
        )

        second = client.post(
            "/api/v1/auth/register",
            json={"username": "ppay_other", "password": "password123"},
        ).json()
        second_header = {"Authorization": f"Bearer {second['access_token']}"}
        resp = client.post(
            "/api/v1/auth/set-ppay-id",
            headers=second_header,
            json={"ppay_id": "MERCHANT_X@ppay"},
        )

        assert resp.status_code == 409

    def test_resolve_ppay_id_success(self, client, auth_header):
        client.post(
            "/api/v1/auth/set-ppay-id",
            headers=auth_header,
            json={"ppay_id": "resolver@ppay"},
        )

        resp = client.get("/api/v1/resolve-ppay-id/resolver@ppay")
        assert resp.status_code == 200
        data = resp.json()
        assert data["ppay_id"] == "resolver@ppay"
        assert data["username"] == "testuser"

    def test_resolve_ppay_id_not_found(self, client):
        resp = client.get("/api/v1/resolve-ppay-id/missing@ppay")
        assert resp.status_code == 404


class TestPpayTransfer:
    def test_transfer_via_ppay_creates_transaction(self, client, auth_header, db_session, funded_sender):
        receiver = client.post(
            "/api/v1/auth/register",
            json={"username": "receiver_user", "password": "password123", "is_merchant": True},
        ).json()
        receiver_header = {"Authorization": f"Bearer {receiver['access_token']}"}
        client.post(
            "/api/v1/auth/set-ppay-id",
            headers=receiver_header,
            json={"ppay_id": "receiver_user@ppay"},
        )

        resp = client.post(
            "/api/v1/transfers/ppay",
            headers=auth_header,
            json={
                "receiver_ppay_id": "receiver_user@ppay",
                "amount": 250.0,
                "note": "test transfer",
            },
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["receiver"]["ppay_id"] == "receiver_user@ppay"
        assert "risk_score" in data

        stored = db_session.query(TransactionRecord).filter(
            TransactionRecord.transaction_id == str(data["transaction_id"])
        ).first()
        assert stored is not None
