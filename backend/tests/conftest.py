"""
PrahariPay Test Configuration
Shared fixtures for all test modules.
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.database import Base, get_db
from app.main import app

@pytest.fixture(scope="function")
def db_session(tmp_path):
    """Create a fresh database for each test."""
    db_path = tmp_path / "test_praharipay.db"
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
    )
    testing_session_local = sessionmaker(
        autocommit=False, autoflush=False, bind=engine
    )

    Base.metadata.create_all(bind=engine)
    session = testing_session_local()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture(scope="function")
def client(db_session, monkeypatch):
    """FastAPI TestClient with overridden DB dependency."""

    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    monkeypatch.setattr('app.main.init_db', lambda: None)
    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as c:
            yield c
    finally:
        app.dependency_overrides.clear()


@pytest.fixture
def registered_user(client):
    """Register a test user and return (user_data, tokens)."""
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "username": "testuser",
            "password": "testpass123",
            "is_merchant": False,
        },
    )
    assert resp.status_code == 201
    return resp.json()


@pytest.fixture
def merchant_user(client):
    """Register a merchant user."""
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "username": "merchant_001",
            "password": "merchantpass",
            "is_merchant": True,
        },
    )
    assert resp.status_code == 201
    return resp.json()


@pytest.fixture
def auth_header(registered_user):
    """Authorization header for the test user."""
    return {"Authorization": f"Bearer {registered_user['access_token']}"}


@pytest.fixture
def merchant_header(merchant_user):
    """Authorization header for the merchant."""
    return {"Authorization": f"Bearer {merchant_user['access_token']}"}



@pytest.fixture
def funded_sender(registered_user, db_session):
    from app.core.security import generate_keypair
    from app.db.models import User

    user = db_session.get(User, registered_user["user_id"])
    private_key, user.public_key = generate_keypair()
    user.balance = 20_000
    user.offline_credit_limit = 20_000
    db_session.commit()
    return user, private_key
