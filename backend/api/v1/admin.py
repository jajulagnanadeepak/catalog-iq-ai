"""Admin management (WS-P5): products, images, users, audit log, metrics.

Every route requires ``require_admin``, which reads the role from the users
collection on each request (a role claim in a token is never trusted).
Every write is recorded in ``audit_log``. Nothing here hard-deletes data:
products are archived, users are suspended.
"""

from __future__ import annotations

import io
import re
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path as FsPath
from typing import Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, File, HTTPException, Path, Query, UploadFile
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field, field_validator, model_validator
from pymongo.errors import DuplicateKeyError

from dependencies import get_db, require_admin, user_query
from models.schemas import TokenData
from services.order_lifecycle import ORDER_STATUSES

router = APIRouter(prefix="/admin", tags=["Admin"])

UPLOAD_DIR = FsPath(__file__).resolve().parents[2] / "uploads" / "products"
UPLOAD_URL = "/api/uploads/products"
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_IMAGES = 8
CATEGORIES = ("Outerwear", "Tops", "Dresses", "Trousers", "Footwear", "Bags", "Accessories", "Knitwear", "Swimwear")
GENDERS = ("men", "women", "unisex")
PAID = ("paid", "refund_pending")


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def audit(db, admin: TokenData, action: str, target: str, detail: Optional[dict] = None) -> None:
    await db["audit_log"].insert_one({"at": _now(), "actor": admin.user_id, "actor_email": admin.email,
                                      "action": action, "target": target, **({"detail": detail} if detail else {})})


def _iso(v):
    return v.isoformat() if isinstance(v, datetime) else v


# ---- products --------------------------------------------------------------

class ProductBody(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    brand: str = Field(min_length=1, max_length=60)
    category: Literal[CATEGORIES]  # type: ignore[valid-type]
    price: float = Field(gt=0, le=100_000)
    original_price: Optional[float] = Field(default=None, gt=0, le=100_000)
    currency: str = Field(default="USD", pattern=r"^[A-Z]{3}$")
    description: str = Field(min_length=10, max_length=2000)
    gender: Literal[GENDERS] = "unisex"  # type: ignore[valid-type]
    product_type: Optional[str] = Field(default=None, max_length=60)
    colors: list[str] = Field(default_factory=list, max_length=20)
    sizes: list[str] = Field(default_factory=list, max_length=20)
    tags: list[str] = Field(default_factory=list, max_length=30)
    specs: dict[str, str] = Field(default_factory=dict, max_length=20)
    in_stock: bool = True

    @field_validator("colors", "sizes", "tags")
    @classmethod
    def clean_list(cls, values: list[str]) -> list[str]:
        out = []
        for v in values:
            v = v.strip()[:40]
            if v and v not in out:
                out.append(v)
        return out

    @model_validator(mode="after")
    def check_sale(self):
        if self.original_price is not None and self.original_price <= self.price:
            raise ValueError("The original price must be higher than the sale price (or left empty).")
        return self


def _product_out(doc: dict) -> dict:
    out = {k: _iso(v) for k, v in doc.items() if k != "_id"}
    out["id"] = str(doc["_id"])
    return out


async def _next_product_id(db) -> str:
    ids = await db["products"].find({"_id": {"$regex": r"^p-\d+$"}}, {"_id": 1}).to_list(length=10_000)
    nums = [int(d["_id"][2:]) for d in ids]
    return f"p-{(max(nums) + 1) if nums else 1:03d}"


@router.get("/products", summary="All store products including archived (admin)")
async def list_products(q: Optional[str] = Query(default=None, max_length=80),
                        status: Literal["all", "active", "archived"] = "all",
                        _: TokenData = Depends(require_admin), db=Depends(get_db)):
    query: dict = {}
    if status == "active":
        query["archived"] = {"$ne": True}
    elif status == "archived":
        query["archived"] = True
    if q and q.strip():
        pattern = {"$regex": re.escape(q.strip()), "$options": "i"}
        query["$or"] = [{"name": pattern}, {"brand": pattern}, {"_id": pattern}, {"sku": pattern}]
    docs = await db["products"].find(query).sort("_id", 1).to_list(length=1000)
    stock = {r["_id"]: r.get("quantity") for r in await db["inventory"].find({}).to_list(length=5000)}
    return [{**_product_out(d), "stock": stock.get(str(d["_id"]))} for d in docs]


@router.post("/products", status_code=201, summary="Create a store product (admin)")
async def create_product(body: ProductBody, admin: TokenData = Depends(require_admin), db=Depends(get_db)):
    for _ in range(3):
        pid = await _next_product_id(db)
        doc = {**body.model_dump(), "_id": pid, "sku": f"CIQ-{pid[2:].upper()}", "image": "", "images": [],
               "rating": None, "reviews": None, "demo": False, "created_at": _now(), "updated_at": _now()}
        try:
            await db["products"].insert_one(doc)
            break
        except DuplicateKeyError:
            continue
    else:
        raise HTTPException(status_code=409, detail="Could not allocate a product id. Please retry.")
    await audit(db, admin, "product.create", pid, {"name": body.name})
    return _product_out(doc)


@router.put("/products/{product_id}", summary="Edit a store product (admin)")
async def update_product(body: ProductBody, product_id: str = Path(max_length=40),
                         admin: TokenData = Depends(require_admin), db=Depends(get_db)):
    fields = body.model_dump()
    res = await db["products"].update_one({"_id": product_id}, {"$set": {**fields, "updated_at": _now()}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Product not found.")
    await audit(db, admin, "product.update", product_id)
    return _product_out(await db["products"].find_one({"_id": product_id}))


class ArchiveBody(BaseModel):
    archived: bool


@router.post("/products/{product_id}/archive", summary="Archive or restore a product (admin)")
async def archive_product(body: ArchiveBody, product_id: str = Path(max_length=40),
                          admin: TokenData = Depends(require_admin), db=Depends(get_db)):
    update = {"archived": body.archived, "updated_at": _now()}
    if body.archived:
        update["in_stock"] = False  # can't be carted or ordered while archived
    res = await db["products"].update_one({"_id": product_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Product not found.")
    await audit(db, admin, "product.archive" if body.archived else "product.restore", product_id)
    return _product_out(await db["products"].find_one({"_id": product_id}))


@router.post("/products/{product_id}/images", summary="Upload a product image (admin)")
async def upload_image(product_id: str = Path(max_length=40), image: UploadFile = File(...),
                       admin: TokenData = Depends(require_admin), db=Depends(get_db)):
    product = await db["products"].find_one({"_id": product_id}, {"images": 1, "image": 1})
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found.")
    if len(product.get("images") or []) >= MAX_IMAGES:
        raise HTTPException(status_code=422, detail=f"A product can have at most {MAX_IMAGES} images.")
    if image.content_type not in ("image/jpeg", "image/png", "image/webp"):
        raise HTTPException(status_code=415, detail="Upload a JPG, PNG or WebP image.")
    raw = await image.read(MAX_IMAGE_BYTES + 1)
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Images must be 5 MB or smaller.")
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(raw)) as img:
            if img.width < 200 or img.height < 200:
                raise HTTPException(status_code=422, detail="Images must be at least 200×200 pixels.")
            if img.width * img.height > 40_000_000:
                raise HTTPException(status_code=422, detail="Image dimensions are too large.")
            # Re-encode: strips metadata (EXIF/GPS) and any non-image payload.
            img = img.convert("RGB")
            img.thumbnail((1600, 1600))
            out = io.BytesIO()
            img.save(out, "WEBP", quality=85)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(status_code=400, detail="The file is not a valid image.")
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    name = f"{product_id}-{secrets.token_hex(8)}.webp"  # server-chosen name: no path tricks
    (UPLOAD_DIR / name).write_bytes(out.getvalue())
    url = f"{UPLOAD_URL}/{name}"
    images = [*(product.get("images") or []), url]
    update = {"images": images, "updated_at": _now()}
    if not product.get("image"):
        update["image"] = url
    await db["products"].update_one({"_id": product_id}, {"$set": update})
    await audit(db, admin, "product.image_upload", product_id, {"url": url})
    return _product_out(await db["products"].find_one({"_id": product_id}))


class ImageOrder(BaseModel):
    images: list[str] = Field(max_length=MAX_IMAGES)


@router.put("/products/{product_id}/images", summary="Reorder or remove product images (admin)")
async def set_images(body: ImageOrder, product_id: str = Path(max_length=40),
                     admin: TokenData = Depends(require_admin), db=Depends(get_db)):
    product = await db["products"].find_one({"_id": product_id}, {"images": 1, "image": 1})
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found.")
    current = list(dict.fromkeys([*(product.get("images") or []), *([product["image"]] if product.get("image") else [])]))
    if not set(body.images) <= set(current):
        raise HTTPException(status_code=422, detail="Only existing images can be kept or reordered.")
    if not body.images:
        raise HTTPException(status_code=422, detail="Keep at least one image.")
    await db["products"].update_one({"_id": product_id}, {"$set": {"images": body.images, "image": body.images[0], "updated_at": _now()}})
    await audit(db, admin, "product.images", product_id)
    return _product_out(await db["products"].find_one({"_id": product_id}))


# ---- users -----------------------------------------------------------------

USER_FIELDS = {"email": 1, "full_name": 1, "role": 1, "is_active": 1, "created_at": 1, "phone": 1}


def _user_out(doc: dict, orders: int = 0) -> dict:
    return {"id": str(doc["_id"]), "email": doc.get("email"), "full_name": doc.get("full_name"),
            "role": doc.get("role") if doc.get("role") in ("customer", "admin") else "customer",
            "is_active": doc.get("is_active", True), "created_at": _iso(doc.get("created_at")),
            "orders": orders}


@router.get("/users", summary="Registered users (admin)")
async def list_users(q: Optional[str] = Query(default=None, max_length=80),
                     role: Literal["all", "customer", "admin"] = "all",
                     status: Literal["all", "active", "suspended"] = "all",
                     page: int = Query(default=1, ge=1, le=1000), page_size: int = Query(default=25, ge=1, le=100),
                     _: TokenData = Depends(require_admin), db=Depends(get_db)):
    query: dict = {}
    if q and q.strip():
        pattern = {"$regex": re.escape(q.strip()), "$options": "i"}
        query["$or"] = [{"email": pattern}, {"full_name": pattern}]
    if role == "admin":
        query["role"] = "admin"
    elif role == "customer":
        query["role"] = {"$ne": "admin"}
    if status == "active":
        query["is_active"] = {"$ne": False}
    elif status == "suspended":
        query["is_active"] = False
    total = await db["users"].count_documents(query)
    docs = await db["users"].find(query, USER_FIELDS).sort("_id", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    ids = [str(d["_id"]) for d in docs]
    counts = {r["_id"]: r["n"] async for r in db["orders"].aggregate([
        {"$match": {"user_id": {"$in": ids}}}, {"$group": {"_id": "$user_id", "n": {"$sum": 1}}}])}
    return {"items": [_user_out(d, counts.get(str(d["_id"]), 0)) for d in docs], "total": total,
            "page": page, "page_size": page_size}


class UserUpdate(BaseModel):
    role: Optional[Literal["customer", "admin"]] = None
    is_active: Optional[bool] = None


@router.patch("/users/{user_id}", summary="Change a user's role or suspend/reactivate (admin)")
async def update_user(body: UserUpdate, user_id: str = Path(max_length=40),
                      admin: TokenData = Depends(require_admin), db=Depends(get_db)):
    if body.role is None and body.is_active is None:
        raise HTTPException(status_code=422, detail="Nothing to change.")
    target = await db["users"].find_one(user_query(user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="User not found.")
    if str(target["_id"]) == admin.user_id:
        raise HTTPException(status_code=409, detail="You can't change your own role or status.")
    demoting = body.role == "customer" and target.get("role") == "admin"
    suspending_admin = body.is_active is False and target.get("role") == "admin"
    if demoting or suspending_admin:
        others = await db["users"].count_documents({"role": "admin", "is_active": {"$ne": False}, "_id": {"$ne": target["_id"]}})
        if others == 0:
            raise HTTPException(status_code=409, detail="The store must keep at least one active admin.")
    fields = {k: v for k, v in body.model_dump().items() if v is not None}
    # Any role/status change revokes the user's existing sessions.
    await db["users"].update_one({"_id": target["_id"]}, {"$set": fields, "$inc": {"token_version": 1}})
    await audit(db, admin, "user.update", str(target["_id"]),
                {k: {"from": target.get(k, "customer" if k == "role" else True), "to": v} for k, v in fields.items()})
    updated = await db["users"].find_one({"_id": target["_id"]}, USER_FIELDS)
    return _user_out(updated, await db["orders"].count_documents({"user_id": str(target["_id"])}))


# ---- audit log -------------------------------------------------------------

@router.get("/audit-log", summary="Admin actions, newest first (admin)")
async def audit_log(action: Optional[str] = Query(default=None, max_length=40),
                    limit: int = Query(default=100, ge=1, le=500),
                    _: TokenData = Depends(require_admin), db=Depends(get_db)):
    query = {"action": {"$regex": f"^{re.escape(action)}"}} if action else {}
    docs = await db["audit_log"].find(query).sort("at", -1).limit(limit).to_list(length=limit)
    return [{"id": str(d["_id"]), "at": _iso(d.get("at")), "actor": d.get("actor"),
             "actor_email": d.get("actor_email"), "action": d.get("action"),
             "target": d.get("target"), "detail": d.get("detail")} for d in docs]


# ---- metrics ---------------------------------------------------------------

@router.get("/metrics", summary="Dashboard metrics from live data (admin)")
async def metrics(days: int = Query(default=30, ge=7, le=365),
                  _: TokenData = Depends(require_admin), db=Depends(get_db)):
    since = _now() - timedelta(days=days)
    by_status = {r["_id"]: r["n"] async for r in db["orders"].aggregate([{"$group": {"_id": "$status", "n": {"$sum": 1}}}])}
    revenue = [{"currency": r["_id"], "amount": round(r["amount"], 2), "orders": r["n"]} async for r in db["orders"].aggregate([
        {"$match": {"payment_status": {"$in": list(PAID)}}},
        {"$group": {"_id": "$currency", "amount": {"$sum": "$total"}, "n": {"$sum": 1}}}])]
    daily = [{"date": r["_id"], "orders": r["n"], "revenue": round(r["amount"], 2)} async for r in db["orders"].aggregate([
        {"$match": {"created_at": {"$gte": since}, "payment_status": {"$in": list(PAID)}}},
        {"$group": {"_id": {"$dateToString": {"format": "%Y-%m-%d", "date": "$created_at"}},
                    "n": {"$sum": 1}, "amount": {"$sum": "$total"}}},
        {"$sort": {"_id": 1}}])]
    categories = [{"category": r["_id"] or "Other", "units": r["units"], "revenue": round(r["revenue"], 2)} async for r in db["orders"].aggregate([
        {"$match": {"payment_status": {"$in": list(PAID)}}}, {"$unwind": "$items"},
        {"$group": {"_id": "$items.category", "units": {"$sum": "$items.quantity"}, "revenue": {"$sum": "$items.line_total"}}},
        {"$sort": {"revenue": -1}}])]
    top = [{"product_id": r["_id"], "name": r["name"], "units": r["units"]} async for r in db["orders"].aggregate([
        {"$match": {"status": {"$nin": ["cancelled", "expired", "payment_failed", "pending_payment"]}}}, {"$unwind": "$items"},
        {"$group": {"_id": "$items.product_id", "name": {"$first": "$items.name"}, "units": {"$sum": "$items.quantity"}}},
        {"$sort": {"units": -1}}, {"$limit": 5}])]
    low = await db["inventory"].find({"quantity": {"$lte": 5}}).sort("quantity", 1).to_list(length=50)
    names = {d["_id"]: d.get("name") for d in await db["products"].find({"_id": {"$in": [r["_id"] for r in low]}}, {"name": 1}).to_list(length=50)}
    return {
        "products": {"total": await db["products"].count_documents({}),
                     "active": await db["products"].count_documents({"archived": {"$ne": True}}),
                     "out_of_stock": await db["products"].count_documents({"archived": {"$ne": True}, "in_stock": False})},
        "users": {"total": await db["users"].count_documents({}),
                  "admins": await db["users"].count_documents({"role": "admin"}),
                  "suspended": await db["users"].count_documents({"is_active": False})},
        "orders": {"total": sum(by_status.values()), "by_status": {s: by_status.get(s, 0) for s in ORDER_STATUSES if by_status.get(s)},
                   "demo": await db["orders"].count_documents({"demo": True}),
                   "pending_fulfilment": sum(by_status.get(s, 0) for s in ("confirmed", "placed", "processing")),
                   "returns_requested": by_status.get("return_requested", 0)},
        "revenue": revenue,  # verified payments only; demo orders are never revenue
        "daily": daily,
        "days": days,
        "categories": categories,
        "top_products": top,
        "low_stock": [{"product_id": r["_id"], "name": names.get(r["_id"]), "quantity": r.get("quantity")} for r in low],
    }
