"""Unified catalogue access (WS-C).

Two MongoDB collections hold products for historical reasons:

* ``products``: the curated demo store (ids ``p-001``…), with real price,
  stock, images, ratings. Purchasable.
* ``catalog_products``: the H&M reference catalogue (~105k articles, ids are
  10-digit ``article_id`` strings) behind semantic search. It has **no**
  price, stock, image or rating data.

``CatalogItem`` is the one schema both are mapped onto. Values a source does
not have stay ``None``; nothing is invented. H&M items are
``purchasable=False`` so they can be viewed (search results can be opened)
but never carted or priced. The two id spaces cannot collide (``p-…`` vs
digits), and ``products`` wins if they ever did.

Reads only. The additive ``catalog_items`` migration lives in
``database/migrations/001_canonical_catalog.py``.
"""

from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

from database.connection import get_database

STORE_COLLECTION = "products"
REFERENCE_COLLECTION = "catalog_products"

Source = Literal["store", "hm_reference"]


class CatalogItem(BaseModel):
    id: str
    name: str
    source: Source
    purchasable: bool
    brand: Optional[str] = None
    category: str = "Uncategorized"
    product_type: Optional[str] = None
    department: Optional[str] = None
    description: str = ""
    price: Optional[float] = None
    currency: Optional[str] = None
    original_price: Optional[float] = None
    rating: Optional[float] = None
    reviews: Optional[int] = None
    image: Optional[str] = None
    colors: list[str] = Field(default_factory=list)
    sizes: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    in_stock: Optional[bool] = None
    # Catalogue v2 (store products only; None/empty for reference articles).
    images: list[str] = Field(default_factory=list)
    gender: Optional[str] = None
    sku: Optional[str] = None
    specs: dict[str, str] = Field(default_factory=dict)
    demo: bool = False


class CatalogDataError(ValueError):
    """A stored document cannot be mapped to a valid CatalogItem."""


def _text(doc: dict, *keys: str) -> Optional[str]:
    for key in keys:
        value = doc.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def _number(value: Any) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if value == value and abs(value) != float("inf") else None


def _strings(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, list):
        return [v.strip() for v in value if isinstance(v, str) and v.strip()]
    return []


def from_store(doc: dict) -> CatalogItem:
    name = _text(doc, "name", "title")
    if doc.get("_id") is None or not name:
        raise CatalogDataError("store product without _id or name")
    price = _number(doc.get("price"))
    if price is not None and price <= 0:
        price = None
    return CatalogItem(
        id=str(doc["_id"]),
        name=name,
        source="store",
        purchasable=price is not None,
        brand=_text(doc, "brand"),
        category=_text(doc, "category") or "Uncategorized",
        description=_text(doc, "description") or "",
        price=price,
        currency=(_text(doc, "currency") or "USD").upper() if price is not None else None,
        original_price=_number(doc.get("original_price")),
        rating=_number(doc.get("rating")),
        reviews=int(doc["reviews"]) if isinstance(doc.get("reviews"), int) else None,
        image=_text(doc, "image"),
        colors=_strings(doc.get("colors")),
        sizes=_strings(doc.get("sizes")),
        tags=_strings(doc.get("tags")),
        in_stock=doc.get("in_stock") if isinstance(doc.get("in_stock"), bool) else True,
        product_type=_text(doc, "product_type"),
        images=_strings(doc.get("images")) or ([_text(doc, "image")] if _text(doc, "image") else []),
        gender=_text(doc, "gender"),
        sku=_text(doc, "sku"),
        specs={str(k): str(v) for k, v in (doc.get("specs") or {}).items()} if isinstance(doc.get("specs"), dict) else {},
        demo=doc.get("demo") is True,
    )


def from_reference(doc: dict) -> CatalogItem:
    name = _text(doc, "name", "prod_name")
    item_id = doc.get("_id", doc.get("article_id"))
    if item_id is None or not name:
        raise CatalogDataError("reference article without id or name")
    return CatalogItem(
        id=str(item_id),
        name=name,
        source="hm_reference",
        purchasable=False,
        category=_text(doc, "category") or "Uncategorized",
        product_type=_text(doc, "product_type"),
        department=_text(doc, "department"),
        description=_text(doc, "description") or "",
        colors=_strings(doc.get("colour")),
        tags=[t for t in (_text(doc, "product_type"), _text(doc, "section")) if t],
    )


class CatalogService:
    """Look up any catalogue id, whichever collection holds it."""

    def __init__(self, db=None):
        self._db = db

    @property
    def db(self):
        return self._db if self._db is not None else get_database()

    async def get_item(self, item_id: str) -> Optional[CatalogItem]:
        doc = await self.db[STORE_COLLECTION].find_one({"_id": item_id})
        if doc is not None:
            return from_store(doc)
        doc = await self.db[REFERENCE_COLLECTION].find_one({"_id": item_id})
        if doc is not None:
            return from_reference(doc)
        return None
