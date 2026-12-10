"""WS-M: server-side cart, demo checkout, inventory, orders, admin RBAC.

Runs the real routers against mongomock-motor (in-memory MongoDB).
"""

import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

import utils.jwt as jwt_utils
from api.v1 import auth, commerce
from dependencies import get_db
from scripts.grant_admin import set_role

PASSWORD = "StrongPassword123!"
STORE = [
    {"_id": "p-001", "name": "Wool Coat", "category": "Outerwear", "price": 289.0, "in_stock": True,
     "description": "Coat", "brand": "Arket", "rating": 4.8, "reviews": 3, "image": "x"},
    {"_id": "p-002", "name": "Linen Shirt", "category": "Tops", "price": 95.0, "in_stock": True,
     "description": "Shirt"},
    {"_id": "p-003", "name": "Sold Out Boot", "category": "Footwear", "price": 150.0, "in_stock": False,
     "description": "Boot"},
]
REFERENCE = [{"_id": "0108775015", "name": "Strap top", "category": "Garment Upper body"}]


@pytest.fixture
def shop(monkeypatch):
    monkeypatch.setattr(jwt_utils.settings, "jwt_secret", "k" * 40)
    db = AsyncMongoMockClient()["shop"]
    asyncio.run(db["products"].insert_many([dict(d) for d in STORE]))
    asyncio.run(db["catalog_products"].insert_many([dict(d) for d in REFERENCE]))
    events = []

    async def record_event(**kwargs):
        events.append(kwargs)

    monkeypatch.setattr(commerce.session_intent_service, "record_event", record_event)
    app = FastAPI()
    for r in (auth.router, commerce.router, commerce.admin_router):
        app.include_router(r, prefix="/api")
    app.dependency_overrides[get_db] = lambda: db
    return TestClient(app), db, events


def login(client, email="a@example.com"):
    r = client.post("/api/auth/signup", json={"email": email, "password": PASSWORD})
    if r.status_code == 409:
        r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def order(client, headers, items, **extra):
    return client.post("/api/orders", json={"items": items, **extra}, headers=headers)


# ---- cart ---------------------------------------------------------------------

def test_cart_requires_login(shop):
    client, _, _ = shop
    assert client.get("/api/cart").status_code == 401
    assert client.post("/api/orders", json={"items": []}).status_code == 401


def test_cart_round_trip_uses_server_prices(shop):
    client, _, _ = shop
    h = login(client)
    r = client.put("/api/cart", json={"items": [{"product_id": "p-001", "quantity": 2},
                                                 {"product_id": "p-002", "quantity": 1}]}, headers=h)
    assert r.status_code == 200
    cart = client.get("/api/cart", headers=h).json()
    assert [(l["product_id"], l["quantity"]) for l in cart["items"]] == [("p-001", 2), ("p-002", 1)]
    assert cart["subtotal"] == 673.0
    assert cart["items"][0]["product"]["name"] == "Wool Coat"


def test_cart_rejects_reference_and_unknown_items(shop):
    client, _, _ = shop
    h = login(client)
    for pid in ("0108775015", "nope"):
        r = client.put("/api/cart", json={"items": [{"product_id": pid, "quantity": 1}]}, headers=h)
        assert r.status_code == 422
    r = client.put("/api/cart", json={"items": [{"product_id": "p-001", "quantity": 99}]}, headers=h)
    assert r.status_code == 422


def test_carts_are_per_user(shop):
    client, _, _ = shop
    a, b = login(client, "a@example.com"), login(client, "b@example.com")
    client.put("/api/cart", json={"items": [{"product_id": "p-001", "quantity": 1}]}, headers=a)
    assert client.get("/api/cart", headers=b).json()["items"] == []


# ---- checkout -----------------------------------------------------------------

def test_demo_checkout_creates_order_clears_cart_and_records_purchase(shop):
    client, db, events = shop
    h = login(client)
    client.put("/api/cart", json={"items": [{"product_id": "p-002", "quantity": 1}]}, headers=h)
    r = order(client, h, [{"product_id": "p-001", "quantity": 1}, {"product_id": "p-002", "quantity": 2}],
              session_id="sess-1")
    assert r.status_code == 201, r.text
    o = r.json()
    assert o["total"] == 479.0 and o["demo"] is True and o["payment_status"] == "not_charged_demo"
    assert [l["unit_price"] for l in o["items"]] == [289.0, 95.0]
    assert client.get("/api/cart", headers=h).json()["items"] == []
    assert [(e["event_type"], e["product_id"]) for e in events] == [("purchase", "p-001"), ("purchase", "p-002")]
    assert client.get(f"/api/orders/{o['id']}", headers=h).json()["id"] == o["id"]
    assert [x["id"] for x in client.get("/api/orders", headers=h).json()] == [o["id"]]
    # Store catalogue untouched.
    assert asyncio.run(db["products"].find_one({"_id": "p-001"}))["price"] == 289.0


def test_client_prices_are_ignored(shop):
    client, _, _ = shop
    h = login(client)
    r = order(client, h, [{"product_id": "p-002", "quantity": 1, "price": 0.01}])
    # Order total = server price 95.00 + 7.00 standard shipping (under the free threshold).
    assert r.status_code == 201 and r.json()["total"] == 102.0
    assert r.json()["items"][0]["unit_price"] == 95.0


def test_checkout_refusals(shop):
    client, _, _ = shop
    h = login(client)
    assert order(client, h, []).status_code == 422
    assert order(client, h, [{"product_id": "p-003", "quantity": 1}]).status_code == 409
    assert order(client, h, [{"product_id": "0108775015", "quantity": 1}]).status_code == 422


def test_orders_are_private(shop):
    client, _, _ = shop
    a, b = login(client, "a@example.com"), login(client, "b@example.com")
    oid = order(client, a, [{"product_id": "p-002", "quantity": 1}]).json()["id"]
    assert client.get(f"/api/orders/{oid}", headers=b).status_code == 404
    assert client.get("/api/orders", headers=b).json() == []
    assert client.get("/api/orders/not-an-id", headers=a).status_code == 404


# ---- inventory + admin ----------------------------------------------------------

def make_admin(client, db, email="admin@example.com"):
    login(client, email)
    assert asyncio.run(set_role(db, email, "admin"))
    return login(client, email)  # role change bumped token_version


def test_admin_routes_require_admin(shop):
    client, _, _ = shop
    h = login(client)
    assert client.get("/api/admin/orders", headers=h).status_code == 403
    assert client.put("/api/admin/inventory/p-001", json={"quantity": 1}, headers=h).status_code == 403
    assert client.get("/api/admin/orders").status_code == 401


def test_role_grant_revokes_old_tokens_and_shows_in_profile(shop):
    client, db, _ = shop
    old = login(client, "boss@example.com")
    asyncio.run(set_role(db, "boss@example.com", "admin"))
    assert client.get("/api/auth/me", headers=old).status_code == 401
    new = login(client, "boss@example.com")
    assert client.get("/api/auth/me", headers=new).json()["role"] == "admin"


def test_role_claim_in_token_is_not_trusted(shop):
    client, db, _ = shop
    login(client)
    user = asyncio.run(db["users"].find_one({"email": "a@example.com"}))
    forged = jwt_utils.create_access_token({"sub": str(user["_id"]), "role": "admin"})
    assert client.get("/api/admin/orders", headers={"Authorization": f"Bearer {forged}"}).status_code == 403


def test_inventory_is_decremented_atomically_and_enforced(shop):
    client, db, _ = shop
    admin = make_admin(client, db)
    assert client.put("/api/admin/inventory/p-001", json={"quantity": 2}, headers=admin).status_code == 200
    assert client.put("/api/admin/inventory/0108775015", json={"quantity": 2}, headers=admin).status_code == 404

    h = login(client)
    assert order(client, h, [{"product_id": "p-001", "quantity": 2}]).status_code == 201
    r = order(client, h, [{"product_id": "p-001", "quantity": 1}])
    assert r.status_code == 409 and "Not enough stock" in r.json()["detail"]

    inv = {row["product_id"]: row["quantity"] for row in client.get("/api/admin/inventory", headers=admin).json()}
    assert inv["p-001"] == 0 and inv["p-002"] is None  # untracked


def test_failed_order_releases_reserved_stock(shop):
    client, db, _ = shop
    admin = make_admin(client, db)
    client.put("/api/admin/inventory/p-001", json={"quantity": 5}, headers=admin)
    client.put("/api/admin/inventory/p-002", json={"quantity": 0}, headers=admin)
    h = login(client)
    r = order(client, h, [{"product_id": "p-001", "quantity": 3}, {"product_id": "p-002", "quantity": 1}])
    assert r.status_code == 409
    assert asyncio.run(db["inventory"].find_one({"_id": "p-001"}))["quantity"] == 5
    assert asyncio.run(db["orders"].count_documents({})) == 0


def test_admin_sees_all_orders(shop):
    client, db, _ = shop
    order(client, login(client, "x@example.com"), [{"product_id": "p-002", "quantity": 1}])
    order(client, login(client, "y@example.com"), [{"product_id": "p-002", "quantity": 1}])
    admin = make_admin(client, db)
    assert {o["email"] for o in client.get("/api/admin/orders", headers=admin).json()} == {"x@example.com", "y@example.com"}
