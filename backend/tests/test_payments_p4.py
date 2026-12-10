"""WS-P4: server pricing, Razorpay (mocked transport), webhooks, lifecycle."""

import asyncio
import hashlib
import hmac
import json
from datetime import timedelta

import httpx
import pytest
from bson import ObjectId
from fastapi import FastAPI
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient

import utils.jwt as jwt_utils
from api.v1 import account, auth, commerce, payments
from config import settings
from core.rate_limit import limiter
from dependencies import get_db
from scripts.grant_admin import set_role
from services import order_lifecycle
from services.razorpay_client import razorpay

PASSWORD = "StrongPassword123!"
KEY_SECRET = "test_secret_abc"
WEBHOOK_SECRET = "whsec_test"
STORE = [
    {"_id": "p-001", "name": "Wool Coat", "category": "Outerwear", "price": 120.0, "in_stock": True, "description": "c"},
    {"_id": "p-002", "name": "Tee", "category": "Tops", "price": 20.0, "in_stock": True, "description": "t"},
]
ADDRESS = {"full_name": "Asha Rao", "phone": "+91 98765 43210", "line1": "12 MG Road",
           "city": "Bengaluru", "state": "Karnataka", "postal_code": "560001", "country": "IN"}


class FakeRazorpay:
    def __init__(self):
        self.calls = []
        self.fail = False

    def handler(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content or b"{}")
        self.calls.append((request.method, request.url.path, body))
        if self.fail:
            return httpx.Response(400, json={"error": {"description": "bad request"}})
        if request.url.path.endswith("/orders"):
            return httpx.Response(200, json={"id": f"order_rzp{len(self.calls)}", "amount": body["amount"], "status": "created"})
        if request.url.path.endswith("/refund"):
            return httpx.Response(200, json={"id": "rfnd_1", "amount": body["amount"], "status": "processed"})
        return httpx.Response(404, json={})


@pytest.fixture
def shop(monkeypatch):
    monkeypatch.setattr(jwt_utils.settings, "jwt_secret", "k" * 40)
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_test_123")
    monkeypatch.setattr(settings, "razorpay_key_secret", KEY_SECRET)
    monkeypatch.setattr(settings, "razorpay_webhook_secret", WEBHOOK_SECRET)
    monkeypatch.setattr(settings, "tax_rate", 0.0)
    limiter.reset()
    fake = FakeRazorpay()
    monkeypatch.setattr(razorpay, "transport", httpx.MockTransport(fake.handler))
    db = AsyncMongoMockClient()["pay"]
    asyncio.run(db["products"].insert_many([dict(d) for d in STORE]))
    asyncio.run(db["inventory"].insert_one({"_id": "p-001", "quantity": 5}))
    app = FastAPI()
    for r in (auth.router, account.router, commerce.router, commerce.admin_router, payments.router, payments.admin_router):
        app.include_router(r, prefix="/api")
    app.dependency_overrides[get_db] = lambda: db

    async def no_event(**_):
        return None

    monkeypatch.setattr(commerce.session_intent_service, "record_event", no_event)
    return TestClient(app), db, fake


def login(client, email="a@example.com"):
    r = client.post("/api/auth/signup", json={"email": email, "password": PASSWORD})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def address_id(client, h):
    return client.post("/api/account/addresses", json=ADDRESS, headers=h).json()[0]["id"]


def sign(order_id, payment_id, secret=KEY_SECRET):
    return hmac.new(secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()


def rzp_order(client, h, items=None, **extra):
    body = {"items": items or [{"product_id": "p-001", "quantity": 1}], "payment_method": "razorpay",
            "address_id": address_id(client, h), **extra}
    return client.post("/api/orders", json=body, headers=h)


def stock(db, pid="p-001"):
    return asyncio.run(db["inventory"].find_one({"_id": pid}))["quantity"]


# ---- pricing ---------------------------------------------------------------------

def test_quote_uses_server_prices_shipping_coupon_and_tax(shop, monkeypatch):
    client, db, _ = shop
    h = login(client)
    q = client.post("/api/checkout/quote", json={"items": [{"product_id": "p-002", "quantity": 2}]}, headers=h).json()
    assert (q["subtotal"], q["shipping"], q["total"]) == (40.0, 7.0, 47.0)  # under the free-shipping threshold
    assert q["tax_configured"] is False

    asyncio.run(db["coupons"].insert_one({"_id": "SAVE10", "kind": "percent", "value": 10, "active": True}))
    monkeypatch.setattr(settings, "tax_rate", 0.18)
    q = client.post("/api/checkout/quote", json={"items": [{"product_id": "p-001", "quantity": 1}],
                                                 "coupon": "save10", "delivery": "express"}, headers=h).json()
    # 120 - 12 discount = 108 ; express 15 ; tax 18% of 108 = 19.44
    assert (q["discount"], q["shipping"], q["tax"], q["total"]) == (12.0, 15.0, 19.44, 142.44)
    assert q["total_minor"] == 14244


def test_invalid_and_expired_coupons_are_rejected(shop):
    client, db, _ = shop
    h = login(client)
    asyncio.run(db["coupons"].insert_one({"_id": "OLD", "kind": "fixed", "value": 5, "active": True,
                                          "expires_at": order_lifecycle.now() - timedelta(days=1)}))
    asyncio.run(db["coupons"].insert_one({"_id": "BIG", "kind": "fixed", "value": 5, "min_subtotal": 500}))
    items = [{"product_id": "p-002", "quantity": 1}]
    for code, msg in (("NOPE", "isn't valid"), ("OLD", "expired"), ("BIG", "at least")):
        r = client.post("/api/checkout/quote", json={"items": items, "coupon": code}, headers=h)
        assert r.status_code == 422 and msg in r.json()["detail"]


# ---- razorpay checkout -----------------------------------------------------------

def test_razorpay_checkout_requires_verified_signature(shop):
    client, db, fake = shop
    h = login(client)
    client.put("/api/cart", json={"items": [{"product_id": "p-001", "quantity": 1}]}, headers=h)
    r = rzp_order(client, h)
    assert r.status_code == 201
    order = r.json()
    assert order["status"] == "pending_payment" and order["payment_status"] == "created"
    assert order["payment"]["amount_minor"] == 12000 and order["payment"]["key_id"] == "rzp_test_123"
    assert "key_secret" not in json.dumps(order)
    assert fake.calls[0][2]["amount"] == 12000  # server price, sent in minor units
    assert stock(db) == 4  # reserved
    assert client.get("/api/cart", headers=h).json()["items"]  # cart kept until paid

    body = {"order_id": order["id"], "razorpay_order_id": order["razorpay_order_id"], "razorpay_payment_id": "pay_1"}
    bad = client.post("/api/payments/razorpay/verify", json={**body, "razorpay_signature": "forged"}, headers=h)
    assert bad.status_code == 400
    assert client.get(f"/api/orders/{order['id']}", headers=h).json()["payment_status"] == "created"

    good = client.post("/api/payments/razorpay/verify",
                       json={**body, "razorpay_signature": sign(order["razorpay_order_id"], "pay_1")}, headers=h)
    assert good.status_code == 200
    assert (good.json()["status"], good.json()["payment_status"]) == ("confirmed", "paid")
    assert client.get("/api/cart", headers=h).json()["items"] == []
    again = client.post("/api/payments/razorpay/verify",
                        json={**body, "razorpay_signature": sign(order["razorpay_order_id"], "pay_1")}, headers=h)
    assert again.status_code == 200  # idempotent
    assert asyncio.run(db["payments"].count_documents({"kind": "payment"})) == 1


def test_razorpay_requires_address_and_configured_keys(shop, monkeypatch):
    client, _, _ = shop
    h = login(client)
    r = client.post("/api/orders", json={"items": [{"product_id": "p-002", "quantity": 1}], "payment_method": "razorpay"}, headers=h)
    assert r.status_code == 422
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_live_abc")
    assert client.get("/api/payments/config").json()["razorpay"]["enabled"] is False
    assert rzp_order(client, h).status_code == 503
    monkeypatch.setattr(settings, "razorpay_key_id", "")
    cfg = client.get("/api/payments/config").json()
    assert cfg["razorpay"]["enabled"] is False and "key_secret" not in json.dumps(cfg)


def test_gateway_error_releases_stock(shop):
    client, db, fake = shop
    h = login(client)
    fake.fail = True
    assert rzp_order(client, h).status_code == 502
    assert stock(db) == 5


def test_idempotency_key_returns_the_same_order(shop):
    client, db, _ = shop
    h = login(client)
    first = rzp_order(client, h, idempotency_key="checkout-abc-123").json()
    second = rzp_order(client, h, idempotency_key="checkout-abc-123").json()
    assert first["id"] == second["id"]
    assert stock(db) == 4  # reserved once


def test_demo_checkout_disabled_in_production(shop, monkeypatch):
    client, _, _ = shop
    h = login(client)
    monkeypatch.setattr(settings, "app_env", "production")
    r = client.post("/api/orders", json={"items": [{"product_id": "p-002", "quantity": 1}]}, headers=h)
    assert r.status_code == 403


# ---- webhook ---------------------------------------------------------------------

def webhook(client, event, secret=WEBHOOK_SECRET, event_id="evt_1"):
    raw = json.dumps(event).encode()
    sig = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return client.post("/api/payments/razorpay/webhook", content=raw,
                       headers={"X-Razorpay-Signature": sig, "X-Razorpay-Event-Id": event_id, "Content-Type": "application/json"})


def captured(order, amount=12000):
    return {"event": "payment.captured", "payload": {"payment": {"entity": {
        "id": "pay_w1", "order_id": order["razorpay_order_id"], "amount": amount, "method": "upi"}}}}


def test_webhook_verifies_signature_dedupes_and_checks_amount(shop):
    client, db, _ = shop
    h = login(client)
    order = rzp_order(client, h).json()
    assert webhook(client, captured(order), secret="wrong").status_code == 400
    assert webhook(client, captured(order, amount=1), event_id="evt_0").status_code == 200
    assert client.get(f"/api/orders/{order['id']}", headers=h).json()["payment_status"] == "created"  # mismatch ignored
    assert webhook(client, captured(order)).json() == {"status": "ok"}
    assert client.get(f"/api/orders/{order['id']}", headers=h).json()["payment_status"] == "paid"
    assert webhook(client, captured(order)).json() == {"status": "duplicate"}


def test_payment_failed_releases_stock(shop):
    client, db, _ = shop
    h = login(client)
    order = rzp_order(client, h).json()
    event = {"event": "payment.failed", "payload": {"payment": {"entity": {
        "id": "pay_f", "order_id": order["razorpay_order_id"], "error_description": "Card declined"}}}}
    webhook(client, event)
    got = client.get(f"/api/orders/{order['id']}", headers=h).json()
    assert (got["status"], got["payment_status"]) == ("payment_failed", "failed")
    assert stock(db) == 5


# ---- lifecycle -------------------------------------------------------------------

def paid_order(client, h):
    order = rzp_order(client, h).json()
    client.post("/api/payments/razorpay/verify", headers=h, json={
        "order_id": order["id"], "razorpay_order_id": order["razorpay_order_id"], "razorpay_payment_id": "pay_1",
        "razorpay_signature": sign(order["razorpay_order_id"], "pay_1")})
    return order


def test_cancel_paid_order_refunds_through_provider(shop):
    client, db, fake = shop
    h = login(client)
    order = paid_order(client, h)
    r = client.post(f"/api/orders/{order['id']}/cancel", json={"reason": "Changed my mind"}, headers=h)
    assert r.status_code == 200
    assert (r.json()["status"], r.json()["payment_status"]) == ("cancelled", "refunded")
    assert fake.calls[-1][1].endswith("/payments/pay_1/refund") and fake.calls[-1][2]["amount"] == 12000
    assert stock(db) == 5
    assert client.post(f"/api/orders/{order['id']}/cancel", json={"reason": "again"}, headers=h).status_code == 409


def test_admin_fulfilment_transitions_and_returns(shop):
    client, db, _ = shop
    h = login(client)
    order = paid_order(client, h)
    other = login(client, "other@example.com")
    assert client.patch(f"/api/admin/orders/{order['id']}/status", json={"status": "processing"}, headers=other).status_code == 403
    assert client.post(f"/api/orders/{order['id']}/cancel", json={"reason": "nope"}, headers=other).status_code == 404

    login(client, "boss@example.com")
    asyncio.run(set_role(db, "boss@example.com", "admin"))
    admin = {"Authorization": f"Bearer {client.post('/api/auth/login', json={'email': 'boss@example.com', 'password': PASSWORD}).json()['access_token']}"}
    url = f"/api/admin/orders/{order['id']}/status"
    assert client.patch(url, json={"status": "delivered"}, headers=admin).status_code == 409
    assert client.patch(url, json={"status": "processing"}, headers=admin).status_code == 200
    assert client.patch(url, json={"status": "shipped"}, headers=admin).status_code == 422  # tracking required
    assert client.patch(url, json={"status": "shipped", "carrier": "Delhivery", "tracking_number": "DL123"}, headers=admin).status_code == 200
    assert client.post(f"/api/orders/{order['id']}/return", json={"reason": "Too small"}, headers=h).status_code == 409
    done = client.patch(url, json={"status": "delivered"}, headers=admin).json()
    assert [s["status"] for s in done["status_history"]] == ["pending_payment", "confirmed", "processing", "shipped", "delivered"]
    assert done["tracking_number"] == "DL123"
    assert client.post(f"/api/orders/{order['id']}/return", json={"reason": "Too small"}, headers=h).json()["status"] == "return_requested"
    returned = client.patch(url, json={"status": "returned"}, headers=admin).json()
    assert (returned["status"], returned["payment_status"]) == ("returned", "refunded")
    assert asyncio.run(db["audit_log"].count_documents({"action": "order.status"})) == 4


def test_stale_pending_orders_expire_and_release_stock(shop):
    client, db, _ = shop
    h = login(client)
    order = rzp_order(client, h).json()
    asyncio.run(db["orders"].update_one({"_id": ObjectId(order["id"])},
                                        {"$set": {"created_at": order_lifecycle.now() - timedelta(hours=1)}}))
    assert asyncio.run(order_lifecycle.expire_stale(db)) == 1
    assert stock(db) == 5
    assert client.get(f"/api/orders/{order['id']}", headers=h).json()["status"] == "expired"


def test_demo_order_still_works_and_is_labelled(shop):
    client, _, _ = shop
    h = login(client)
    r = client.post("/api/orders", json={"items": [{"product_id": "p-002", "quantity": 1}]}, headers=h)
    assert r.status_code == 201
    assert (r.json()["status"], r.json()["payment_status"], r.json()["demo"]) == ("placed", "not_charged_demo", True)
    assert r.json()["totals"]["total"] == 27.0  # 20 + 7 shipping
