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
* Orders are **demo only**: no payment is taken (``payment_status:
  "not_charged_demo"``). Each order records a server-side ``purchase`` intent
  event, which clients can no longer send (WS-B3 B3-4).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from bson import ObjectId

from services.catalog import CatalogItem, from_store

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

    async def place_order(self, user_id: str, email: Optional[str], lines: list[dict],
                          session_id: Optional[str] = None, record_event=None) -> dict:
        lines = _normalise_lines(lines)
        if not lines:
            raise CommerceError(422, "The cart is empty.")
        items = await self._sellable(lines)

        # Stock is tracked per product, so reserve the summed quantity.
        wanted: dict[str, int] = {}
        for line in lines:
            wanted[line["product_id"]] = wanted.get(line["product_id"], 0) + line["quantity"]
        reserved: list[tuple[str, int]] = []
        for pid, qty in wanted.items():
            if not await self._reserve(pid, qty):
                for rpid, rqty in reserved:
                    await self._release(rpid, rqty)
                raise CommerceError(409, f"Not enough stock for {items[pid].name}.")
            reserved.append((pid, qty))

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
        order = {
            "_id": ObjectId(),
            "user_id": user_id,
            "email": email,
            "items": order_lines,
            "total": round(sum(l["line_total"] for l in order_lines), 2),
            "currency": "USD",
            "status": "placed",
            "demo": True,
            "payment_status": "not_charged_demo",
            "created_at": _now(),
        }
        await self.db["orders"].insert_one(order)
        await self.db["carts"].update_one({"_id": user_id}, {"$set": {"items": [], "updated_at": _now()}}, upsert=True)

        if session_id and record_event is not None:
            for l in order_lines:
                try:
                    await record_event(session_id=session_id, event_type="purchase",
                                       category=l["category"], product_id=l["product_id"])
                except Exception:  # noqa: BLE001 - personalisation must not fail an order
                    pass
        return serialise_order(order)

    async def list_orders(self, user_id: Optional[str] = None, limit: int = 50) -> list[dict]:
        query = {"user_id": user_id} if user_id else {}
        docs = await self.db["orders"].find(query).sort("created_at", -1).limit(limit).to_list(length=limit)
        return [serialise_order(d) for d in docs]

    async def get_order(self, user_id: str, order_id: str) -> Optional[dict]:
        if not ObjectId.is_valid(order_id):
            return None
        doc = await self.db["orders"].find_one({"_id": ObjectId(order_id), "user_id": user_id})
        return serialise_order(doc) if doc else None


def serialise_order(doc: dict) -> dict:
    out = {k: v for k, v in doc.items() if k != "_id"}
    out["id"] = str(doc["_id"])
    if isinstance(out.get("created_at"), datetime):
        out["created_at"] = out["created_at"].isoformat()
    return out
