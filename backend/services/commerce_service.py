"""Server-side cart, inventory and demo orders (WS-M).

* Prices, names and availability always come from the store catalogue at
  the moment of checkout; the client only sends product ids and quantities.
* Only purchasable store products (``products`` collection, positive price,
  ``in_stock`` not false) can be carted or ordered. Reference-catalogue
  articles are refused.
* Inventory lives in the new ``inventory`` collection (``_id`` = product id,
  ``quantity``). A product without an inventory row is unlimited while it is
  ``in_stock``. Decrements are atomic and conditional; a failed order
  restores what it already took. ``products`` is never written.
* Orders are paid through Razorpay (WS-P4, see ``order_lifecycle``) or,
  outside production, placed as demo orders with no payment
  (``payment_status: "not_charged_demo"``). Totals are priced server-side by
  ``services.pricing``. Each order records a server-side ``purchase`` intent
  event, which clients can no longer send (WS-B3 B3-4).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from config import settings
from services.catalog import CatalogItem, from_store
from services.order_lifecycle import expire_stale, history, mark_failed
from services.pricing import PricingError, from_minor, price_order
from services.razorpay_client import PaymentGatewayError, gateway_status, razorpay, require_enabled
from services.shipping import shipping_provider

MAX_LINES = 50
MAX_QUANTITY = 20


class CommerceError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _key(line: dict) -> tuple:
    return (line["product_id"], line.get("size") or None, line.get("color") or None)


def _normalise_lines(lines: list[dict]) -> list[dict]:
    """Merge duplicate lines (same product, size and colour) and bound them."""
    merged: dict[tuple, int] = {}
    for line in lines:
        merged[_key(line)] = merged.get(_key(line), 0) + int(line["quantity"])
    if len(merged) > MAX_LINES:
        raise CommerceError(422, f"At most {MAX_LINES} different products per cart.")
    per_product: dict[str, int] = {}
    for (pid, _, _), qty in merged.items():
        per_product[pid] = per_product.get(pid, 0) + qty
    if any(qty > MAX_QUANTITY for qty in per_product.values()):
        raise CommerceError(422, f"At most {MAX_QUANTITY} of one product.")
    out = []
    for (pid, size, color), qty in merged.items():
        if qty > 0:
            line = {"product_id": pid, "quantity": qty}
            if size:
                line["size"] = size
            if color:
                line["color"] = color
            out.append(line)
    return out


def _check_variant(item: CatalogItem, line: dict) -> None:
    """A size/colour must be one the product offers; required when there is a choice."""
    for field, options, label in (("size", item.sizes, "size"), ("color", item.colors, "colour")):
        value = line.get(field)
        if value is not None and value not in options:
            raise CommerceError(422, f"{item.name} is not available in {label} {value}.")
        if value is None and len(options) > 1:
            raise CommerceError(422, f"Choose a {label} for {item.name}.")


class CommerceService:
    def __init__(self, db):
        self.db = db

    async def _store_items(self, ids: list[str]) -> dict[str, CatalogItem]:
        docs = await self.db["products"].find({"_id": {"$in": ids}}).to_list(length=len(ids))
        return {str(d["_id"]): from_store(d) for d in docs}

    async def _sellable(self, lines: list[dict]) -> dict[str, CatalogItem]:
        items = await self._store_items([line["product_id"] for line in lines])
        for line in lines:
            item = items.get(line["product_id"])
            if item is None or not item.purchasable:
                raise CommerceError(422, f"Product {line['product_id']} is not available for purchase.")
            if item.in_stock is False:
                raise CommerceError(409, f"{item.name} is out of stock.")
            _check_variant(item, line)
        return items

    # ---- cart -------------------------------------------------------------

    async def get_cart(self, user_id: str) -> dict:
        doc = await self.db["carts"].find_one({"_id": user_id}) or {"items": []}
        lines = doc.get("items", [])
        items = await self._store_items([line["product_id"] for line in lines]) if lines else {}
        out = []
        for line in lines:
            item = items.get(line["product_id"])
            if item is None:
                continue  # product removed from the store: drop silently
            out.append({**line, "product": item.model_dump()})
        subtotal = round(sum((l["product"]["price"] or 0) * l["quantity"] for l in out), 2)
        return {"items": out, "subtotal": subtotal, "currency": "USD"}

    async def replace_cart(self, user_id: str, lines: list[dict]) -> dict:
        lines = _normalise_lines(lines)
        if lines:
            await self._sellable(lines)
        await self.db["carts"].update_one(
            {"_id": user_id},
            {"$set": {"items": lines, "updated_at": _now()}},
            upsert=True,
        )
        return await self.get_cart(user_id)

    # ---- inventory --------------------------------------------------------

    async def _reserve(self, product_id: str, quantity: int) -> bool:
        inv = self.db["inventory"]
        row = await inv.find_one({"_id": product_id})
        if row is None:
            return True  # untracked: unlimited while in stock
        result = await inv.update_one(
            {"_id": product_id, "quantity": {"$gte": quantity}},
            {"$inc": {"quantity": -quantity}},
        )
        return result.modified_count == 1

    async def _release(self, product_id: str, quantity: int) -> None:
        await self.db["inventory"].update_one({"_id": product_id}, {"$inc": {"quantity": quantity}})

    async def set_inventory(self, product_id: str, quantity: int) -> dict:
        items = await self._store_items([product_id])
        if product_id not in items:
            raise CommerceError(404, "Product not found in the store catalogue.")
        await self.db["inventory"].update_one(
            {"_id": product_id}, {"$set": {"quantity": quantity, "updated_at": _now()}}, upsert=True
        )
        return {"product_id": product_id, "quantity": quantity}

    async def list_inventory(self) -> list[dict]:
        products = await self.db["products"].find({}).to_list(length=1000)
        rows = await self.db["inventory"].find({}).to_list(length=1000)
        tracked = {r["_id"]: r.get("quantity") for r in rows}
        return [
            {
                "product_id": str(p["_id"]),
                "name": p.get("name"),
                "in_stock": p.get("in_stock", True),
                "quantity": tracked.get(str(p["_id"])),  # None = untracked
            }
            for p in products
        ]

    # ---- orders -----------------------------------------------------------

    async def checkout_lines(self, lines: list[dict]) -> tuple[list[dict], dict]:
        """Validate cart lines and attach server-side prices."""
        lines = _normalise_lines(lines)
        if not lines:
            raise CommerceError(422, "The cart is empty.")
        items = await self._sellable(lines)
        order_lines = []
        for line in lines:
            item = items[line["product_id"]]
            order_lines.append({
                "product_id": item.id,
                "name": item.name,
                "unit_price": item.price,
                "currency": item.currency or "USD",
                "quantity": line["quantity"],
                "line_total": round((item.price or 0) * line["quantity"], 2),
                "category": item.category,
                "size": line.get("size"),
                "color": line.get("color"),
                "sku": item.sku,
                "image": item.image,
            })
        return order_lines, items

    async def quote(self, lines: list[dict], coupon: Optional[str], delivery: str) -> dict:
        order_lines, _ = await self.checkout_lines(lines)
        try:
            totals = await price_order(self.db, order_lines, coupon, delivery)
        except PricingError as exc:
            raise CommerceError(exc.status, exc.detail)
        merchandise = totals.subtotal - totals.discount
        return {**totals.as_dict(), "items": order_lines,
                "delivery_options": [o.as_dict() for o in shipping_provider().options(merchandise)]}

    async def place_order(self, user_id: str, email: Optional[str], lines: list[dict],
                          session_id: Optional[str] = None, record_event=None, *,
                          payment_method: str = "demo", delivery: str = "standard",
                          coupon: Optional[str] = None, shipping_address: Optional[dict] = None,
                          idempotency_key: Optional[str] = None) -> dict:
        if idempotency_key:
            existing = await self.db["orders"].find_one({"user_id": user_id, "idempotency_key": idempotency_key})
            if existing:
                return await self._checkout_response(existing)
        if payment_method == "demo" and not demo_checkout_allowed():
            raise CommerceError(403, "Demo checkout is disabled on this server.")
        if payment_method == "razorpay":
            try:
                require_enabled()
            except PaymentGatewayError as exc:
                raise CommerceError(exc.status, exc.detail)

        await expire_stale(self.db)
        order_lines, items = await self.checkout_lines(lines)
        try:
            totals = await price_order(self.db, order_lines, coupon, delivery)
        except PricingError as exc:
            raise CommerceError(exc.status, exc.detail)

        # Stock is tracked per product, so reserve the summed quantity.
        wanted: dict[str, int] = {}
        for line in order_lines:
            wanted[line["product_id"]] = wanted.get(line["product_id"], 0) + line["quantity"]
        reserved: list[tuple[str, int]] = []
        for pid, qty in wanted.items():
            if not await self._reserve(pid, qty):
                for rpid, rqty in reserved:
                    await self._release(rpid, rqty)
                raise CommerceError(409, f"Not enough stock for {items[pid].name}.")
            reserved.append((pid, qty))

        demo = payment_method == "demo"
        status = "placed" if demo else "pending_payment"
        order = {
            "_id": ObjectId(),
            "user_id": user_id,
            "email": email,
            "items": order_lines,
            "total": from_minor(totals.total),
            "totals": totals.as_dict(),
            "coupon_code": totals.coupon_code,
            "currency": totals.currency,
            "delivery": totals.delivery.as_dict(),
            "shipping_address": shipping_address,
            "status": status,
            "status_history": [history(status, "Demo order: no payment taken" if demo else "Awaiting payment", "customer")],
            "demo": demo,
            "payment_method": payment_method,
            "payment_status": "not_charged_demo" if demo else "created",
            "created_at": _now(),
        }
        if idempotency_key:
            order["idempotency_key"] = idempotency_key
        try:
            await self.db["orders"].insert_one(order)
        except DuplicateKeyError:  # concurrent retry with the same idempotency key
            for rpid, rqty in reserved:
                await self._release(rpid, rqty)
            existing = await self.db["orders"].find_one({"user_id": user_id, "idempotency_key": idempotency_key})
            return await self._checkout_response(existing)

        if demo:
            await self.db["carts"].update_one({"_id": user_id}, {"$set": {"items": [], "updated_at": _now()}}, upsert=True)
            if totals.coupon_code:
                await self.db["coupons"].update_one({"_id": totals.coupon_code}, {"$inc": {"used_count": 1}})
        else:
            try:
                rzp = await razorpay.create_order(totals.total, totals.currency, str(order["_id"]),
                                                  {"order_id": str(order["_id"])})
            except PaymentGatewayError as exc:
                await mark_failed(self.db, order["_id"], "Could not start payment")
                raise CommerceError(exc.status, exc.detail)
            await self.db["orders"].update_one({"_id": order["_id"]}, {"$set": {"razorpay_order_id": rzp["id"]}})
            order["razorpay_order_id"] = rzp["id"]

        if session_id and record_event is not None:
            for l in order_lines:
                try:
                    await record_event(session_id=session_id, event_type="purchase",
                                       category=l["category"], product_id=l["product_id"])
                except Exception:  # noqa: BLE001 - personalisation must not fail an order
                    pass
        return await self._checkout_response(order)

    async def _checkout_response(self, order: dict) -> dict:
        out = serialise_order(order)
        if order.get("payment_status") == "created" and order.get("razorpay_order_id"):
            out["payment"] = {"provider": "razorpay", "key_id": gateway_status().get("key_id"),
                              "razorpay_order_id": order["razorpay_order_id"],
                              "amount_minor": order["totals"]["total_minor"], "currency": order["currency"]}
        return out

    async def list_orders(self, user_id: Optional[str] = None, limit: int = 50) -> list[dict]:
        query = {"user_id": user_id} if user_id else {}
        docs = await self.db["orders"].find(query).sort("created_at", -1).limit(limit).to_list(length=limit)
        return [serialise_order(d) for d in docs]

    async def get_order(self, user_id: str, order_id: str) -> Optional[dict]:
        if not ObjectId.is_valid(order_id):
            return None
        doc = await self.db["orders"].find_one({"_id": ObjectId(order_id), "user_id": user_id})
        return serialise_order(doc) if doc else None


PRIVATE_ORDER_FIELDS = {"_id", "idempotency_key", "stock_released"}


def _iso(value):
    return value.isoformat() if isinstance(value, datetime) else value


def serialise_order(doc: dict) -> dict:
    out = {k: v for k, v in doc.items() if k not in PRIVATE_ORDER_FIELDS}
    out["id"] = str(doc["_id"])
    for key in ("created_at", "paid_at"):
        if key in out:
            out[key] = _iso(out[key])
    if "status_history" in out:
        out["status_history"] = [{**h, "at": _iso(h.get("at"))} for h in out["status_history"]]
    return out


def demo_checkout_allowed() -> bool:
    return settings.demo_checkout_enabled and settings.app_env.lower() != "production"
