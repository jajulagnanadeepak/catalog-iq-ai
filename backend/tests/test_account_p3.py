"""WS-P3: account self-service (password, email, deletion, addresses)."""

import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

import utils.jwt as jwt_utils
from api.v1 import account, auth, commerce
from core.rate_limit import limiter
from dependencies import get_db

PASSWORD = "StrongPassword123!"
ADDRESS = {"full_name": "Asha Rao", "phone": "+91 98765 43210", "line1": "12 MG Road",
           "city": "Bengaluru", "state": "Karnataka", "postal_code": "560001", "country": "IN"}


@pytest.fixture
def app(monkeypatch):
    monkeypatch.setattr(jwt_utils.settings, "jwt_secret", "k" * 40)
    limiter.reset()
    db = AsyncMongoMockClient()["acct"]
    asyncio.run(db["users"].create_index("email", unique=True))
    a = FastAPI()
    for r in (auth.router, account.router, commerce.router):
        a.include_router(r, prefix="/api")
    a.dependency_overrides[get_db] = lambda: db
    return TestClient(a), db


def signup(client, email="a@example.com"):
    r = client.post("/api/auth/signup", json={"email": email, "password": PASSWORD})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_profile_phone_is_validated_and_saved(app):
    client, _ = app
    h = signup(client)
    assert client.put("/api/auth/profile", json={"phone": "call me"}, headers=h).status_code == 422
    r = client.put("/api/auth/profile", json={"phone": "+91 98765 43210"}, headers=h)
    assert r.json()["phone"] == "+91 98765 43210"
    assert client.put("/api/auth/profile", json={"phone": ""}, headers=h).json()["phone"] is None


def test_change_password_requires_current_and_revokes_other_sessions(app):
    client, _ = app
    h = signup(client)
    bad = client.post("/api/account/password", json={"current_password": "wrong", "new_password": "NewPassword456!"}, headers=h)
    assert bad.status_code == 403
    r = client.post("/api/account/password", json={"current_password": PASSWORD, "new_password": "NewPassword456!"}, headers=h)
    assert r.status_code == 200
    assert client.get("/api/auth/me", headers=h).status_code == 401  # old token revoked
    fresh = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get("/api/auth/me", headers=fresh).status_code == 200
    login = client.post("/api/auth/login", json={"email": "a@example.com", "password": "NewPassword456!"})
    assert login.status_code == 200


def test_change_email_conflict_and_success(app):
    client, _ = app
    signup(client, "taken@example.com")
    h = signup(client)
    r = client.post("/api/account/email", json={"new_email": "taken@example.com", "current_password": PASSWORD}, headers=h)
    assert r.status_code == 409
    r = client.post("/api/account/email", json={"new_email": "New@Example.com", "current_password": PASSWORD}, headers=h)
    fresh = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get("/api/auth/me", headers=fresh).json()["email"] == "new@example.com"


def test_address_crud_and_single_default(app):
    client, _ = app
    h = signup(client)
    assert client.post("/api/account/addresses", json={**ADDRESS, "postal_code": "012345"}, headers=h).status_code == 422
    first = client.post("/api/account/addresses", json=ADDRESS, headers=h).json()
    assert first[0]["is_default"] is True  # first address becomes default
    both = client.post("/api/account/addresses", json={**ADDRESS, "line1": "Flat 4, Park St", "is_default": True}, headers=h).json()
    assert [a["is_default"] for a in both] == [True, False]
    assert both[0]["line1"] == "Flat 4, Park St"
    edited = client.put(f"/api/account/addresses/{both[1]['id']}", json={**ADDRESS, "city": "Mysuru"}, headers=h).json()
    assert any(a["city"] == "Mysuru" for a in edited)
    left = client.delete(f"/api/account/addresses/{both[0]['id']}", headers=h).json()
    assert len(left) == 1 and left[0]["is_default"] is True  # default moves to the remaining one


def test_addresses_are_private_to_their_owner(app):
    client, _ = app
    h1 = signup(client, "one@example.com")
    h2 = signup(client, "two@example.com")
    addr = client.post("/api/account/addresses", json=ADDRESS, headers=h1).json()[0]
    assert client.get("/api/account/addresses", headers=h2).json() == []
    assert client.delete(f"/api/account/addresses/{addr['id']}", headers=h2).status_code == 404
    assert client.put(f"/api/account/addresses/{addr['id']}", json=ADDRESS, headers=h2).status_code == 404


def test_delete_account_requires_password_and_confirmation(app):
    client, db = app
    h = signup(client)
    client.post("/api/account/addresses", json=ADDRESS, headers=h)
    assert client.post("/api/account/delete", json={"current_password": PASSWORD, "confirm": "yes"}, headers=h).status_code == 422
    assert client.post("/api/account/delete", json={"current_password": "nope", "confirm": "DELETE"}, headers=h).status_code == 403
    assert client.post("/api/account/delete", json={"current_password": PASSWORD, "confirm": "DELETE"}, headers=h).status_code == 204
    assert asyncio.run(db["users"].count_documents({})) == 0
    assert asyncio.run(db["addresses"].count_documents({})) == 0
    assert client.get("/api/auth/me", headers=h).status_code == 401
