"""WS-B4 B4-2 / B4-3: unique email index, live account checks, logout revocation."""

import asyncio
import copy

import pytest
from bson import ObjectId
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pymongo.errors import DuplicateKeyError

import utils.jwt as jwt_utils
from api.v1 import auth
from dependencies import get_db
from services.user_indexes import DuplicateEmailsError, ensure_user_indexes
from utils.jwt import create_access_token

PASSWORD = "StrongPassword123!"


class Cursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, length=None):
        return self.rows


class FakeUsers:
    """Just enough of a Motor collection, with an optional unique email index."""

    def __init__(self, docs=()):
        self.docs = [copy.deepcopy(d) for d in docs]
        self.unique_email = False
        self.indexes = []
        self.existing = {"_id_": {"key": [("_id", 1)]}}

    async def index_information(self):
        return self.existing

    def _match(self, doc, query):
        return all(doc.get(k) == v for k, v in query.items())

    async def find_one(self, query, projection=None):
        for doc in self.docs:
            if self._match(doc, query):
                return copy.deepcopy(doc)
        return None

    async def insert_one(self, doc):
        if self.unique_email and any(d["email"] == doc["email"] for d in self.docs):
            raise DuplicateKeyError("E11000 duplicate key")
        doc = {**doc, "_id": ObjectId()}
        self.docs.append(doc)
        return type("R", (), {"inserted_id": doc["_id"]})()

    async def update_one(self, query, update):
        for doc in self.docs:
            if self._match(doc, query):
                for k, v in update.get("$set", {}).items():
                    doc[k] = v
                for k, v in update.get("$inc", {}).items():
                    doc[k] = doc.get(k, 0) + v
                return

    def aggregate(self, pipeline):
        counts = {}
        for d in self.docs:
            counts[d["email"]] = counts.get(d["email"], 0) + 1
        return Cursor([{"_id": e, "count": c} for e, c in counts.items() if c > 1])

    async def create_index(self, key, unique=False, name=None, **_options):
        if key == "email":
            self.indexes.append((key, unique, name))
            self.unique_email = unique


@pytest.fixture
def api(monkeypatch):
    monkeypatch.setattr(jwt_utils.settings, "jwt_secret", "k" * 40)
    users = FakeUsers()
    app = FastAPI()
    app.include_router(auth.router, prefix="/api")
    app.dependency_overrides[get_db] = lambda: {"users": users}
    return TestClient(app), users


def signup(client, email="a@example.com"):
    r = client.post("/api/auth/signup", json={"email": email, "password": PASSWORD})
    assert r.status_code == 201, r.text
    return r.json()["access_token"]


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


# ---- B4-3 -----------------------------------------------------------------

def test_token_carries_iat_jti_and_version(api):
    import jwt

    client, _ = api
    claims = jwt.decode(signup(client), "k" * 40, algorithms=["HS256"])
    assert {"sub", "email", "exp", "iat", "jti", "tv"} <= set(claims)
    assert claims["tv"] == 0


def test_tokens_have_unique_jti(api):
    import jwt

    client, _ = api
    signup(client)
    t1 = client.post("/api/auth/login", json={"email": "a@example.com", "password": PASSWORD}).json()["access_token"]
    t2 = client.post("/api/auth/login", json={"email": "a@example.com", "password": PASSWORD}).json()["access_token"]
    jti = lambda t: jwt.decode(t, "k" * 40, algorithms=["HS256"])["jti"]
    assert jti(t1) != jti(t2)


def test_deactivated_user_token_is_refused(api):
    client, users = api
    token = signup(client)
    assert client.get("/api/auth/me", headers=bearer(token)).status_code == 200

    users.docs[0]["is_active"] = False

    r = client.get("/api/auth/me", headers=bearer(token))
    assert r.status_code == 403
    assert client.put("/api/auth/profile", json={"full_name": "X"}, headers=bearer(token)).status_code == 403


def test_deleted_user_token_is_refused(api):
    client, users = api
    token = signup(client)
    users.docs.clear()
    assert client.get("/api/auth/me", headers=bearer(token)).status_code == 401


def test_logout_revokes_all_existing_tokens(api):
    client, _ = api
    first = signup(client)
    second = client.post("/api/auth/login", json={"email": "a@example.com", "password": PASSWORD}).json()["access_token"]

    assert client.post("/api/auth/logout", headers=bearer(first)).status_code == 204

    for token in (first, second):
        r = client.get("/api/auth/me", headers=bearer(token))
        assert r.status_code == 401
        assert r.json()["detail"] == "Session is no longer valid. Please log in again."

    fresh = client.post("/api/auth/login", json={"email": "a@example.com", "password": PASSWORD}).json()["access_token"]
    assert client.get("/api/auth/me", headers=bearer(fresh)).status_code == 200


def test_logout_requires_authentication(api):
    client, _ = api
    assert client.post("/api/auth/logout").status_code == 401


def test_token_issued_before_versioning_still_works(api):
    """Tokens from before B4-3 carry no tv claim; they count as version 0."""
    client, users = api
    signup(client)
    uid = str(users.docs[0]["_id"])
    legacy = jwt_utils.jwt.encode(
        {"sub": uid, "email": "a@example.com", "exp": 4102444800}, "k" * 40, algorithm="HS256"
    )
    assert client.get("/api/auth/me", headers=bearer(legacy)).status_code == 200


def test_invalid_tv_claim_rejected(api):
    client, users = api
    signup(client)
    uid = str(users.docs[0]["_id"])
    bad = create_access_token({"sub": uid, "tv": "0"})
    assert client.get("/api/auth/me", headers=bearer(bad)).status_code == 401


# ---- B4-2 -----------------------------------------------------------------

def test_index_created_when_no_duplicates():
    users = FakeUsers([{"email": "a@x.com"}, {"email": "b@x.com"}])
    asyncio.run(ensure_user_indexes({"users": users, "orders": FakeUsers(), "addresses": FakeUsers()}))
    assert users.indexes == [("email", True, "email_unique")]


def test_startup_refuses_loudly_on_duplicates(caplog):
    users = FakeUsers([{"email": "a@x.com"}, {"email": "a@x.com"}])
    with pytest.raises(DuplicateEmailsError):
        asyncio.run(ensure_user_indexes({"users": users}))
    assert users.indexes == []
    assert "1 email address(es) belong to more than one user" in caplog.text
    assert "a@x.com" not in caplog.text  # no personal data in logs
    assert len(users.docs) == 2  # nothing merged or deleted


def test_duplicate_signup_race_returns_409(api, monkeypatch):
    """The pre-check misses a concurrent insert; the unique index answers 409."""
    client, users = api
    asyncio.run(ensure_user_indexes({"users": users, "orders": FakeUsers(), "addresses": FakeUsers()}))
    signup(client)

    real_find_one = users.find_one

    async def racing_find_one(query, projection=None):
        if projection == {"_id": 1}:  # signup's existence pre-check
            return None
        return await real_find_one(query, projection)

    monkeypatch.setattr(users, "find_one", racing_find_one)
    r = client.post("/api/auth/signup", json={"email": "a@example.com", "password": PASSWORD})
    assert r.status_code == 409
    assert len(users.docs) == 1


def test_existing_unique_email_index_under_another_name_is_reused():
    """Live databases may already have `unique_user_email`; startup must not fail."""
    users = FakeUsers([{"email": "a@x.com"}])
    users.existing["unique_user_email"] = {"key": [("email", 1)], "unique": True}
    asyncio.run(ensure_user_indexes({"users": users, "orders": FakeUsers(), "addresses": FakeUsers()}))
    assert users.indexes == []


def test_non_unique_email_index_does_not_count():
    users = FakeUsers([{"email": "a@x.com"}])
    users.existing["email_1"] = {"key": [("email", 1)]}
    asyncio.run(ensure_user_indexes({"users": users, "orders": FakeUsers(), "addresses": FakeUsers()}))
    assert users.indexes == [("email", True, "email_unique")]
