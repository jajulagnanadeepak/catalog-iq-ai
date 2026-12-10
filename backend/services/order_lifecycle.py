"""Order lifecycle, payments and refunds (WS-P4).

Statuses
  pending_payment -> confirmed -> processing -> shipped -> out_for_delivery -> delivered
  placed (demo checkout, no money moved) -> processing -> ...
  any pre-shipment status -> cancelled
  delivered -> return_requested -> returned | delivered (rejected)
  pending_payment -> payment_failed | expired

A payment is only ever marked ``paid`` after a Razorpay signature (checkout
callback) or a signed webhook has been verified. Every transition is appended
to ``status_history``; payments and refunds are also kept in ``payments``.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from services.razorpay_client import PaymentGatewayError, razorpay

log = logging.getLogger(__name__)

PENDING_TTL = timedelta(minutes=30)
RETURN_WINDOW = timedelta(days=30)

ORDER_STATUSES = (
    "pending_payment", "placed", "confirmed", "processing", "shipped", "out_for_delivery",
    "delivered", "cancelled", "payment_failed", "expired", "return_requested", "returned",
)
PAYMENT_STATUSES = ("not_charged_demo", "created", "paid", "failed", "refund_pending", "refunded")

# Admin-driven fulfilment transitions.
ADMIN_TRANSITIONS: dict[str, tuple[str, ...]] = {
    "placed": ("processing", "cancelled"),
    "confirmed": ("processing", "cancelled"),
    "processing": ("shipped", "cancelled"),
    "shipped": ("out_for_delivery", "delivered"),
    "out_for_delivery": ("delivered",),
    "return_requested": ("returned", "delivered"),
}
CUSTOMER_CANCELLABLE = ("pending_payment", "placed", "confirmed", "processing")


class OrderError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def history(status: str, note: Optional[str] = None, by: str = "system") -> dict:
    entry = {"status": status, "at": now(), "by": by}
    if note:
        entry["note"] = note
    return entry


async def release_stock(db, order: dict) -> None:
    """Return reserved stock once (guarded by ``stock_released``)."""
    res = await db["orders"].update_one({"_id": order["_id"], "stock_released": {"$ne": True}},
                                        {"$set": {"stock_released": True}})
    if res.modified_count != 1:
        return
    wanted: dict[str, int] = {}
    for line in order.get("items", []):
        wanted[line["product_id"]] = wanted.get(line["product_id"], 0) + line["quantity"]
    for pid, qty in wanted.items():
        await db["inventory"].update_one({"_id": pid}, {"$inc": {"quantity": qty}})


async def expire_stale(db) -> int:
    """Expire unpaid orders older than PENDING_TTL and release their stock."""
    cutoff = now() - PENDING_TTL
    count = 0
    async for order in db["orders"].find({"status": "pending_payment", "created_at": {"$lt": cutoff}}):
        res = await db["orders"].update_one(
            {"_id": order["_id"], "status": "pending_payment"},
            {"$set": {"status": "expired"}, "$push": {"status_history": history("expired", "Payment not completed in time")}},
        )
        if res.modified_count:
            await release_stock(db, order)
            count += 1
    return count


async def _after_paid(db, order: dict) -> None:
    await db["carts"].update_one({"_id": order["user_id"]}, {"$set": {"items": [], "updated_at": now()}}, upsert=True)
    if order.get("coupon_code"):
        await db["coupons"].update_one({"_id": order["coupon_code"]}, {"$inc": {"used_count": 1}})


async def mark_paid(db, order_id: ObjectId, payment: dict, source: str) -> dict:
    """Idempotently record a verified payment. ``payment`` holds provider ids."""
    order = await db["orders"].find_one({"_id": order_id})
    if order is None:
        raise OrderError(404, "Order not found.")
    if payment.get("amount") is not None and int(payment["amount"]) != order["totals"]["total_minor"]:
        log.error("payment amount mismatch for order %s", order_id)
        raise OrderError(409, "Payment amount does not match the order total.")
    try:
        await db["payments"].insert_one({
            "_id": payment["payment_id"], "kind": "payment", "order_id": order_id,
            "provider": "razorpay", "provider_order_id": payment.get("order_id"),
            "amount_minor": order["totals"]["total_minor"], "currency": order["currency"],
            "method": payment.get("method"), "status": "captured_or_authorized",
            "source": source, "created_at": now(),
        })
    except DuplicateKeyError:
        pass  # same payment reported twice (callback + webhook)

    if order.get("payment_status") == "paid":
        return order
    # A late payment on an expired/cancelled order is still money received:
    # keep it, but flag the order for review instead of silently confirming.
    late = order["status"] not in ("pending_payment", "payment_failed")
    update = {
        "$set": {"payment_status": "paid", "razorpay_payment_id": payment["payment_id"], "paid_at": now(),
                 **({"needs_review": True} if late else {"status": "confirmed"})},
        "$push": {"status_history": history("confirmed" if not late else order["status"],
                                            "Payment confirmed by Razorpay" + (" after the order closed" if late else ""))},
    }
    updated = await db["orders"].find_one_and_update(
        {"_id": order_id, "payment_status": {"$ne": "paid"}}, update, return_document=ReturnDocument.AFTER)
    if updated is None:  # lost a race with the other notification path
        return await db["orders"].find_one({"_id": order_id})
    await _after_paid(db, updated)
    return updated


async def mark_failed(db, order_id: ObjectId, reason: str) -> None:
    order = await db["orders"].find_one_and_update(
        {"_id": order_id, "payment_status": "created"},
        {"$set": {"payment_status": "failed", "status": "payment_failed", "payment_error": reason[:200]},
         "$push": {"status_history": history("payment_failed", reason[:200])}},
        return_document=ReturnDocument.AFTER,
    )
    if order:
        await release_stock(db, order)


async def refund(db, order: dict, reason: str) -> dict:
    """Full refund of a paid order through Razorpay. Idempotent per order."""
    if order.get("payment_status") != "paid":
        return order
    claimed = await db["orders"].find_one_and_update(
        {"_id": order["_id"], "payment_status": "paid"},
        {"$set": {"payment_status": "refund_pending"}}, return_document=ReturnDocument.AFTER)
    if claimed is None:
        return await db["orders"].find_one({"_id": order["_id"]})
    try:
        result = await razorpay.refund(order["razorpay_payment_id"], order["totals"]["total_minor"], str(order["_id"]))
    except PaymentGatewayError:
        await db["orders"].update_one({"_id": order["_id"]}, {"$set": {"payment_status": "paid"}})
        raise
    await db["payments"].update_one(
        {"_id": result["id"]},
        {"$setOnInsert": {"kind": "refund", "order_id": order["_id"], "provider": "razorpay",
                          "payment_id": order["razorpay_payment_id"], "amount_minor": result.get("amount"),
                          "status": result.get("status"), "reason": reason, "created_at": now()}},
        upsert=True,
    )
    processed = result.get("status") == "processed"
    return await db["orders"].find_one_and_update(
        {"_id": order["_id"]},
        {"$set": {"payment_status": "refunded" if processed else "refund_pending", "refund_id": result["id"]},
         "$push": {"status_history": history(order["status"], "Refund " + ("completed" if processed else "initiated"))}},
        return_document=ReturnDocument.AFTER)


async def cancel(db, order: dict, by: str, reason: str) -> dict:
    if order["status"] not in CUSTOMER_CANCELLABLE:
        raise OrderError(409, "This order can no longer be cancelled.")
    updated = await db["orders"].find_one_and_update(
        {"_id": order["_id"], "status": order["status"]},
        {"$set": {"status": "cancelled", "cancel_reason": reason[:300]},
         "$push": {"status_history": history("cancelled", reason[:300], by)}},
        return_document=ReturnDocument.AFTER)
    if updated is None:
        raise OrderError(409, "The order changed meanwhile. Please reload it.")
    await release_stock(db, updated)
    if updated.get("payment_status") == "paid":
        updated = await refund(db, updated, f"Order cancelled by {by}")
    return updated


async def request_return(db, order: dict, reason: str) -> dict:
    if order["status"] != "delivered":
        raise OrderError(409, "Only delivered orders can be returned.")
    delivered_at = next((h["at"] for h in reversed(order.get("status_history", [])) if h["status"] == "delivered"), None)
    if delivered_at and now() - _aware(delivered_at) > RETURN_WINDOW:
        raise OrderError(409, "The 30-day return window has closed for this order.")
    return await db["orders"].find_one_and_update(
        {"_id": order["_id"], "status": "delivered"},
        {"$set": {"status": "return_requested", "return_reason": reason[:500]},
         "$push": {"status_history": history("return_requested", reason[:500], "customer")}},
        return_document=ReturnDocument.AFTER)


async def admin_transition(db, order: dict, target: str, *, carrier: Optional[str] = None,
                           tracking_number: Optional[str] = None, note: Optional[str] = None) -> dict:
    if target == "cancelled":
        return await cancel(db, order, "admin", note or "Cancelled by the store")
    if target not in ADMIN_TRANSITIONS.get(order["status"], ()):
        raise OrderError(409, f"An order that is '{order['status']}' can't move to '{target}'.")
    if order.get("payment_status") in ("created", "failed"):
        raise OrderError(409, "Unpaid orders can't be fulfilled.")
    fields: dict = {"status": target}
    if target == "shipped":
        if not (carrier and tracking_number):
            raise OrderError(422, "Carrier and tracking number are required to mark an order shipped.")
        fields.update(carrier=carrier.strip()[:60], tracking_number=tracking_number.strip()[:60])
    updated = await db["orders"].find_one_and_update(
        {"_id": order["_id"], "status": order["status"]},
        {"$set": fields, "$push": {"status_history": history(target, note, "admin")}},
        return_document=ReturnDocument.AFTER)
    if updated is None:
        raise OrderError(409, "The order changed meanwhile. Please reload it.")
    if target == "returned" and updated.get("payment_status") == "paid":
        updated = await refund(db, updated, "Return accepted")
    return updated
