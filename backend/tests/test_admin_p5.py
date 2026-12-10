"""WS-P5: admin products, images, users, audit log and metrics."""

import asyncio
import io

import pytest
from bson import ObjectId
from fastapi import FastAPI
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient
from PIL import Image

import utils.jwt as jwt_utils
from api.v1 import admin, auth, commerce, products
from core.rate_limit import limiter
from dependencies import get_db
from scripts.grant_admin import set_role

PASSWORD = "StrongPassword123!"
NEW = {"name": "Linen Camp Shirt", "brand": "Harbor & Pine", "category": "Tops", "price": 64.0,
       "description": "Relaxed linen shirt with a camp collar.", "gender": "men",
       "colors": ["Sand", "Sand", " "], "sizes": ["S", "M"], "tags": ["linen"]}


@pytest.fixture
def env(monkeypatch, tmp_path):
    monkeypatch.setattr(jwt_utils.settings, "jwt_secret", "k" * 40)
    monkeypatch.setattr(admin, "UPLOAD_DIR", tmp_path)
    limiter.reset()
    db = AsyncMongoMockClient()["adm"]
    asyncio.run(db["products"].insert_many([
        {"_id": "p-001", "name": "Wool Coat", "brand": "Kiln", "category": "Outerwear", "price": 289.0,
         "description": "Coat", "in_stock": True, "image": "x", "images": ["x"]},
        {"_id": "p-012", "name": "Tee", "brand": "Kiln", "category": "Tops", "price": 20.0,
         "description": "Tee", "in_stock": True, "image": "y"},
    ]))
    app = FastAPI()
    for r in (auth.router, admin.router, products.router, commerce.router):
        app.include_router(r, prefix="/api")
    app.dependency_overrides[get_db] = lambda: db
    monkeypatch.setattr("services.product_service.get_database", lambda: db)
    monkeypatch.setattr("services.catalog.get_database", lambda: db)
    return TestClient(app), db


def login(client, email):
    r = client.post("/api/auth/signup", json={"email": email, "password": PASSWORD})
    if r.status_code != 201:
        r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def admin_headers(client, db, email="boss@example.com"):
    login(client, email)
    asyncio.run(set_role(db, email, "admin"))
    return login(client, email)


def png(w=400, h=400, fmt="PNG"):
    buf = io.BytesIO()
    Image.new("RGB", (w, h), "navy").save(buf, fmt)
    return buf.getvalue()


def test_every_admin_route_rejects_customers(env):
    client, _ = env
    h = login(client, "shopper@example.com")
    for method, url in [("GET", "/api/admin/products"), ("POST", "/api/admin/products"),
                        ("GET", "/api/admin/users"), ("PATCH", "/api/admin/users/x"),
                        ("GET", "/api/admin/audit-log"), ("GET", "/api/admin/metrics"),
                        ("POST", "/api/admin/products/p-001/archive")]:
        assert client.request(method, url, headers=h, json={}).status_code == 403, url
        assert client.request(method, url, json={}).status_code == 401, url


def test_create_validates_and_assigns_id_sku(env):
    client, db = env
    h = admin_headers(client, db)
    bad = client.post("/api/admin/products", json={**NEW, "original_price": 50}, headers=h)
    assert bad.status_code == 422  # "sale" price higher than original
    assert client.post("/api/admin/products", json={**NEW, "category": "Spaceships"}, headers=h).status_code == 422
    r = client.post("/api/admin/products", json=NEW, headers=h)
    assert r.status_code == 201
    p = r.json()
    assert (p["id"], p["sku"], p["colors"], p["rating"]) == ("p-013", "CIQ-013", ["Sand"], None)
    assert client.get("/api/products/p-013").json()["name"] == "Linen Camp Shirt"


def test_archive_hides_from_store_and_blocks_checkout(env):
    client, db = env
    h = admin_headers(client, db)
    assert client.post("/api/admin/products/p-001/archive", json={"archived": True}, headers=h).status_code == 200
    ids = [p["id"] for p in client.get("/api/products", params={"pageSize": 50}).json()["items"]]
    assert "p-001" not in ids and "p-012" in ids
    shopper = login(client, "s@example.com")
    r = client.post("/api/orders", json={"items": [{"product_id": "p-001", "quantity": 1}]}, headers=shopper)
    assert r.status_code == 409
    assert client.get("/api/admin/products", params={"status": "archived"}, headers=h).json()[0]["id"] == "p-001"
    client.post("/api/admin/products/p-001/archive", json={"archived": False}, headers=h)
    assert asyncio.run(db["products"].find_one({"_id": "p-001"}))["archived"] is False


def test_image_upload_validates_and_reencodes(env, tmp_path):
    client, db = env
    h = admin_headers(client, db)
    url = "/api/admin/products/p-012/images"
    assert client.post(url, files={"image": ("x.txt", b"hi", "text/plain")}, headers=h).status_code == 415
    assert client.post(url, files={"image": ("x.png", b"not an image", "image/png")}, headers=h).status_code == 400
    assert client.post(url, files={"image": ("s.png", png(50, 50), "image/png")}, headers=h).status_code == 422
    r = client.post(url, files={"image": ("../../evil.png", png(), "image/png")}, headers=h)
    assert r.status_code == 200
    stored = r.json()["images"][-1]
    assert stored.startswith("/api/uploads/products/p-012-") and stored.endswith(".webp")
    files = list(tmp_path.iterdir())
    assert len(files) == 1 and files[0].suffix == ".webp" and "evil" not in files[0].name
    reorder = client.put(url, json={"images": [stored]}, headers=h)
    assert reorder.json()["image"] == stored
    assert client.put(url, json={"images": ["https://elsewhere/x.jpg"]}, headers=h).status_code == 422


def test_user_management_guards(env):
    client, db = env
    boss = admin_headers(client, db)
    shopper = login(client, "shopper@example.com")
    users = client.get("/api/admin/users", headers=boss).json()
    assert users["total"] == 2 and all("hashed_password" not in u for u in users["items"])
    me = next(u for u in users["items"] if u["email"] == "boss@example.com")
    target = next(u for u in users["items"] if u["email"] == "shopper@example.com")

    assert client.patch(f"/api/admin/users/{me['id']}", json={"role": "customer"}, headers=boss).status_code == 409
    r = client.patch(f"/api/admin/users/{target['id']}", json={"is_active": False}, headers=boss)
    assert r.status_code == 200 and r.json()["is_active"] is False
    assert client.get("/api/auth/me", headers=shopper).status_code in (401, 403)  # sessions revoked
    assert client.post("/api/auth/login", json={"email": "shopper@example.com", "password": PASSWORD}).status_code == 403
    assert client.get("/api/admin/users", params={"status": "suspended"}, headers=boss).json()["total"] == 1

    # Promote, then the last-admin guard protects the remaining admin.
    client.patch(f"/api/admin/users/{target['id']}", json={"is_active": True, "role": "admin"}, headers=boss)
    second = login(client, "shopper@example.com")
    assert client.patch(f"/api/admin/users/{me['id']}", json={"role": "customer"}, headers=second).status_code == 200
    assert client.patch(f"/api/admin/users/{target['id']}", json={"role": "customer"}, headers=second).status_code == 409

    log = client.get("/api/admin/audit-log", headers=second).json()
    assert [e["action"] for e in log][:3] == ["user.update", "user.update", "user.update"]
    assert log[-1]["detail"] == {"is_active": {"from": True, "to": False}}


def test_metrics_count_only_verified_revenue(env):
    client, db = env
    h = admin_headers(client, db)
    now = admin._now()
    asyncio.run(db["orders"].insert_many([
        {"_id": ObjectId(), "status": "confirmed", "payment_status": "paid", "currency": "USD", "total": 100.0,
         "created_at": now, "user_id": "u", "items": [{"product_id": "p-001", "name": "Wool Coat", "category": "Outerwear", "quantity": 1, "line_total": 100.0}]},
        {"_id": ObjectId(), "status": "placed", "payment_status": "not_charged_demo", "demo": True, "currency": "USD",
         "total": 999.0, "created_at": now, "user_id": "u", "items": [{"product_id": "p-012", "name": "Tee", "category": "Tops", "quantity": 3, "line_total": 60.0}]},
    ]))
    asyncio.run(db["inventory"].insert_one({"_id": "p-012", "quantity": 2}))
    m = client.get("/api/admin/metrics", headers=h).json()
    assert m["revenue"] == [{"currency": "USD", "amount": 100.0, "orders": 1}]  # demo excluded
    assert m["orders"]["total"] == 2 and m["orders"]["demo"] == 1
    assert m["categories"] == [{"category": "Outerwear", "units": 1, "revenue": 100.0}]
    assert m["low_stock"] == [{"product_id": "p-012", "name": "Tee", "quantity": 2}]
    assert m["users"]["admins"] == 1
