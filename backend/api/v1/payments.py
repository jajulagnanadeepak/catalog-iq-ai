"""Payments, order actions and coupons (WS-P4).

Customer: payment config, Razorpay verification, cancel, return request.
Provider: signed Razorpay webhook (no user auth; HMAC-verified, deduplicated).
Admin: order status updates, refunds, coupons.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime
from typing import Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, Header, HTTPException, Path, Request, status
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from core.rate_limit import Limit, per_ip
from dependencies import get_db, get_required_user, require_admin
from models.schemas import TokenData
from services import order_lifecycle as lifecycle
from services.commerce_service import demo_checkout_allowed, serialise_order
from services.order_lifecycle import OrderError
from services.razorpay_client import (
    PaymentGatewayError,
    gateway_status,
    verify_payment_signature,
    verify_webhook_signature,
)

log = logging.getLogger(__name__)
router = APIRouter(tags=["Payments"])
admin_router = APIRouter(prefix="/admin", tags=["Admin"])

WEBHOOK_LIMIT = Limit("razorpay_webhook", 120, 60)


def _oid(order_id: str) -> ObjectId:
    if not ObjectId.is_valid(order_id):
        raise HTTPException(status_code=404, detail="Order not found.")
    return ObjectId(order_id)


async def _own_order(db, user: TokenData, order_id: str) -> dict:
    order = await db["orders"].find_one({"_id": _oid(order_id), "user_id": user.user_id})
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found.")
    return order


def _wrap(exc: Exception):
    if isinstance(exc, (OrderError, PaymentGatewayError)):
        raise HTTPException(status_code=exc.status, detail=exc.detail)
    raise exc


@router.get("/payments/config", summary="Which payment options this server offers (no secrets)")
async def payments_config():
    state = gateway_status()
    return {"razorpay": state, "demo_checkout": demo_checkout_allowed()}


class VerifyBody(BaseModel):
    order_id: str = Field(max_length=40)
    razorpay_order_id: str = Field(max_length=64)
    razorpay_payment_id: str = Field(max_length=64)
    razorpay_signature: str = Field(max_length=256)


@router.post("/payments/razorpay/verify", summary="Verify a Razorpay Checkout callback and confirm the order")
async def verify_payment(body: VerifyBody, user: TokenData = Depends(get_required_user), db=Depends(get_db)):
    order = await _own_order(db, user, body.order_id)
    if order.get("razorpay_order_id") != body.razorpay_order_id:
        raise HTTPException(status_code=400, detail="This payment does not belong to this order.")
    if not verify_payment_signature(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature):
        log.warning("razorpay signature mismatch for order %s", order["_id"])
        raise HTTPException(status_code=400, detail="Payment could not be verified. You have not been charged twice; contact support if money left your account.")
    try:
        updated = await lifecycle.mark_paid(
            db, order["_id"], {"payment_id": body.razorpay_payment_id, "order_id": body.razorpay_order_id}, "checkout")
    except OrderError as exc:
        _wrap(exc)
    return serialise_order(updated)


class FailedBody(BaseModel):
    order_id: str = Field(max_length=40)
    reason: str = Field(default="Payment was not completed", max_length=200)


@router.post("/payments/razorpay/failed", summary="Record that the customer's payment attempt failed or was closed")
async def payment_failed(body: FailedBody, user: TokenData = Depends(get_required_user), db=Depends(get_db)):
    order = await _own_order(db, user, body.order_id)
    # Razorpay lets a customer retry inside the same checkout; only a closed
    # checkout or an explicit failure lands here. A later verified payment
    # (webhook) still wins: mark_paid handles failed orders.
    await lifecycle.mark_failed(db, order["_id"], body.reason)
    return serialise_order(await db["orders"].find_one({"_id": order["_id"]}))


@router.post("/payments/razorpay/webhook", status_code=200, dependencies=[Depends(per_ip(WEBHOOK_LIMIT))],
             summary="Razorpay webhook (HMAC-verified)", include_in_schema=False)
async def razorpay_webhook(request: Request, db=Depends(get_db),
                           x_razorpay_signature: Optional[str] = Header(default=None),
                           x_razorpay_event_id: Optional[str] = Header(default=None)):
    raw = await request.body()
    if len(raw) > 256_000 or not verify_webhook_signature(raw, x_razorpay_signature):
        raise HTTPException(status_code=400, detail="Invalid signature.")
    try:
        event = json.loads(raw)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid payload.")
    event_id = x_razorpay_event_id or f"{event.get('event')}:{event.get('created_at')}"
    try:
        await db["webhook_events"].insert_one({"_id": event_id, "event": event.get("event"), "received_at": lifecycle.now()})
    except DuplicateKeyError:
        return {"status": "duplicate"}

    kind = event.get("event", "")
    payload = event.get("payload", {})
    payment = payload.get("payment", {}).get("entity", {})
    order = None
    if payment.get("order_id"):
        order = await db["orders"].find_one({"razorpay_order_id": payment["order_id"]})
    try:
        if kind in ("payment.captured", "order.paid") and order:
            await lifecycle.mark_paid(db, order["_id"], {"payment_id": payment["id"], "order_id": payment["order_id"],
                                                         "amount": payment.get("amount"), "method": payment.get("method")}, "webhook")
        elif kind == "payment.failed" and order:
            await lifecycle.mark_failed(db, order["_id"], payment.get("error_description") or "Payment failed")
        elif kind == "refund.processed":
            refund = payload.get("refund", {}).get("entity", {})
            await db["payments"].update_one({"_id": refund.get("id")}, {"$set": {"status": "processed"}})
            await db["orders"].update_one({"refund_id": refund.get("id"), "payment_status": "refund_pending"},
                                          {"$set": {"payment_status": "refunded"},
                                           "$push": {"status_history": lifecycle.history("refunded", "Refund completed by Razorpay")}})
    except OrderError as exc:
        log.error("webhook %s for order %s not applied: %s", kind, order and order["_id"], exc.detail)
    return {"status": "ok"}


class ReasonBody(BaseModel):
    reason: str = Field(default="Cancelled by customer", min_length=3, max_length=500)


@router.post("/orders/{order_id}/cancel", summary="Cancel your order (a paid order is refunded)")
async def cancel_order(body: ReasonBody, order_id: str = Path(max_length=40),
                       user: TokenData = Depends(get_required_user), db=Depends(get_db)):
    order = await _own_order(db, user, order_id)
    try:
        return serialise_order(await lifecycle.cancel(db, order, "customer", body.reason))
    except (OrderError, PaymentGatewayError) as exc:
        _wrap(exc)


class ReturnBody(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post("/orders/{order_id}/return", summary="Request a return for a delivered order")
async def return_order(body: ReturnBody, order_id: str = Path(max_length=40),
                       user: TokenData = Depends(get_required_user), db=Depends(get_db)):
    order = await _own_order(db, user, order_id)
    try:
        return serialise_order(await lifecycle.request_return(db, order, body.reason))
    except OrderError as exc:
        _wrap(exc)


# ---- admin ------------------------------------------------------------------

class StatusBody(BaseModel):
    status: Literal["processing", "shipped", "out_for_delivery", "delivered", "returned", "cancelled"]
    carrier: Optional[str] = Field(default=None, max_length=60)
    tracking_number: Optional[str] = Field(default=None, max_length=60)
    note: Optional[str] = Field(default=None, max_length=300)


@admin_router.get("/orders/{order_id}", summary="One order (admin)")
async def admin_get_order(order_id: str = Path(max_length=40), _: TokenData = Depends(require_admin), db=Depends(get_db)):
    order = await db["orders"].find_one({"_id": _oid(order_id)})
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found.")
    return serialise_order(order)


@admin_router.patch("/orders/{order_id}/status", summary="Move an order through fulfilment (admin)")
async def admin_order_status(body: StatusBody, order_id: str = Path(max_length=40),
                             admin: TokenData = Depends(require_admin), db=Depends(get_db)):
    order = await db["orders"].find_one({"_id": _oid(order_id)})
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found.")
    try:
        updated = await lifecycle.admin_transition(db, order, body.status, carrier=body.carrier,
                                                   tracking_number=body.tracking_number, note=body.note)
    except (OrderError, PaymentGatewayError) as exc:
        _wrap(exc)
    await db["audit_log"].insert_one({"at": lifecycle.now(), "actor": admin.user_id, "action": "order.status",
                                      "target": order_id, "detail": {"from": order["status"], "to": body.status}})
    return serialise_order(updated)


@admin_router.post("/orders/{order_id}/refund", summary="Refund a paid order in full via Razorpay (admin)")
async def admin_refund(order_id: str = Path(max_length=40), admin: TokenData = Depends(require_admin), db=Depends(get_db)):
    order = await db["orders"].find_one({"_id": _oid(order_id)})
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found.")
    if order.get("payment_status") != "paid":
        raise HTTPException(status_code=409, detail="Only paid orders can be refunded.")
    try:
        updated = await lifecycle.refund(db, order, "Refunded by admin")
    except PaymentGatewayError as exc:
        _wrap(exc)
    await db["audit_log"].insert_one({"at": lifecycle.now(), "actor": admin.user_id, "action": "order.refund", "target": order_id})
    return serialise_order(updated)


class CouponBody(BaseModel):
    kind: Literal["percent", "fixed"]
    value: float = Field(gt=0, le=100_000)
    min_subtotal: float = Field(default=0, ge=0, le=1_000_000)
    max_uses: Optional[int] = Field(default=None, ge=1, le=1_000_000)
    expires_at: Optional[datetime] = None
    active: bool = True
    description: Optional[str] = Field(default=None, max_length=200)


def _coupon_out(doc: dict) -> dict:
    out = {k: v for k, v in doc.items() if k != "_id"}
    out["code"] = doc["_id"]
    for key in ("expires_at", "created_at", "updated_at"):
        if isinstance(out.get(key), datetime):
            out[key] = out[key].isoformat()
    return out


@admin_router.get("/coupons", summary="Coupons (admin)")
async def admin_coupons(_: TokenData = Depends(require_admin), db=Depends(get_db)):
    docs = await db["coupons"].find({}).sort("_id", 1).to_list(length=500)
    return [_coupon_out(d) for d in docs]


@admin_router.put("/coupons/{code}", summary="Create or update a coupon (admin)")
async def admin_put_coupon(body: CouponBody, code: str = Path(pattern=r"^[A-Za-z0-9_-]{3,40}$"),
                           admin: TokenData = Depends(require_admin), db=Depends(get_db)):
    if body.kind == "percent" and body.value > 90:
        raise HTTPException(status_code=422, detail="Percentage coupons are capped at 90%.")
    code = code.upper()
    await db["coupons"].update_one(
        {"_id": code},
        {"$set": {**body.model_dump(), "updated_at": lifecycle.now()},
         "$setOnInsert": {"used_count": 0, "created_at": lifecycle.now()}},
        upsert=True)
    await db["audit_log"].insert_one({"at": lifecycle.now(), "actor": admin.user_id, "action": "coupon.upsert", "target": code})
    return _coupon_out(await db["coupons"].find_one({"_id": code}))
