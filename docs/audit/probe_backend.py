"""Audit functional behavior using temporary SQLite only; no network requests."""
import json
import os
from pathlib import Path
import sys
import tempfile
import uuid
import math
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
TEMP = tempfile.TemporaryDirectory(prefix="praharipay-audit-db-")
os.environ["DATABASE_URL"] = "sqlite:///" + (Path(TEMP.name) / "audit.db").as_posix()
os.environ["DEMO_SEED_ENABLED"] = "false"

from fastapi.testclient import TestClient
from app.main import app
from app.db.database import SessionLocal, engine
from app.db.models import TransactionRecord
from app.models.transaction import Transaction

results = {}
with TestClient(app) as client:
    def register(name, merchant=False):
        data = client.post("/api/v1/auth/register", json={
            "username": name, "password": "audit-local-password", "is_merchant": merchant,
        }).json()
        return data["user_id"], {"Authorization": f"Bearer {data['access_token']}"}

    sender, sender_auth = register("audit_sender")
    receiver, receiver_auth = register("audit_receiver", True)
    guardian, guardian_auth = register("audit_guardian")

    def transaction(**overrides):
        data = {
            "transaction_id": str(uuid.uuid4()), "sender_id": sender, "receiver_id": receiver,
            "merchant_id": receiver, "amount": 25, "token_id": str(uuid.uuid4()),
            "timestamp": datetime.now(timezone.utc).isoformat(), "signature": "audit-invalid-signature",
            "propagated_to_peers": 1,
        }
        data.update(overrides)
        return data

    before = client.get("/api/v1/auth/profile", headers=sender_auth).json()["balance"]
    tx = transaction(amount=before + 1000)
    response = client.post("/api/v1/sync", headers=sender_auth, json=[tx])
    after = client.get("/api/v1/auth/profile", headers=sender_auth).json()["balance"]
    results["overspend_and_balance"] = {"status": response.status_code, "before": before,
                                        "after": after, "response": response.json()}

    duplicate = transaction(token_id=tx["token_id"])
    response = client.post("/api/v1/sync", headers=sender_auth, json=[duplicate])
    results["duplicate_token"] = {"status": response.status_code, "response": response.json()}

    results["anonymous_financial_reads"] = {
        route: client.get(route).status_code for route in [
            f"/api/v1/merchant/{receiver}/transactions", f"/api/v1/merchant/{receiver}/summary",
            f"/api/v1/spend/analyze/{sender}", f"/api/v1/spend/credit-score/{sender}",
            f"/api/v1/spend/insights/{sender}", f"/api/v1/ledger/{sender}",
        ]
    }
    response = client.post(f"/api/v1/spend/budget/{sender}", json={"category": "FOOD", "monthly_limit": -1})
    results["anonymous_negative_budget"] = {"status": response.status_code, "response": response.json()}

    response = client.post("/api/v1/gossip", json={
        "message_id": str(uuid.uuid4()), "transaction_id": tx["transaction_id"],
        "source_peer_id": sender, "payload": {"amount": 25, "receiver_id": receiver}, "hops": 1,
    })
    results["client_gossip_contract"] = {"status": response.status_code, "response": response.json()}

    response = client.post(f"/api/v1/spend/seed-demo/{sender}?count=5", headers=sender_auth)
    results["demo_seed_despite_disabled_setting"] = {"status": response.status_code, "response": response.json()}

    validated = Transaction(**transaction(amount="Infinity"))
    results["non_finite_amount_validation"] = {"accepted": True, "finite": math.isfinite(validated.amount)}

    client.post("/api/v1/auth/generate-keys", headers=sender_auth)
    response = client.post("/api/v1/sync", headers=sender_auth, json=[transaction()])
    results["invalid_signature_with_registered_key"] = {"status": response.status_code, "response": response.json()}

    first = transaction()
    response = client.post("/api/v1/sync", headers=sender_auth,
                           json=[first, transaction(sender_id=receiver)])
    with SessionLocal() as db:
        persisted = db.query(TransactionRecord).filter_by(transaction_id=first["transaction_id"]).count()
    results["partial_batch"] = {"status": response.status_code, "first_transaction_persisted": bool(persisted)}

    client.post("/api/v1/register-guardians", headers=sender_auth, json={"guardian_ids": [guardian]})
    recovery = client.post("/api/v1/initiate-recovery", json={"user_id": sender}).json()
    replacement = client.post("/api/v1/initiate-recovery", json={"user_id": sender}).json()
    old = client.get(f"/api/v1/recovery/{recovery['recovery_id']}").json()
    results["public_recovery_replacement"] = {"old_status": old["status"], "new_status": replacement["status"]}
    approved = client.post("/api/v1/approve-recovery", headers=guardian_auth,
                           json={"recovery_id": replacement["recovery_id"]}).json()
    results["keyless_recovery"] = {"status": approved["status"], "required_approvals": approved["required_approvals"]}

    results["unregistered_ppay_routes"] = {
        "set_handle": client.post("/api/v1/auth/set-ppay-id", headers=sender_auth,
                                   json={"ppay_id": "audit_sender@ppay"}).status_code,
        "transfer": client.post("/api/v1/transfers/ppay", headers=sender_auth,
                                 json={"receiver_ppay_id": "audit_receiver@ppay", "amount": 5}).status_code,
    }

engine.dispose()
TEMP.cleanup()
destination = Path(__file__).parent / "backend-probes.json"
destination.write_text(json.dumps(results, indent=2), encoding="utf-8")
print(json.dumps(results, indent=2))
