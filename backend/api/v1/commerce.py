"""Cart, demo checkout, orders and admin inventory (WS-M)."""

from typing import Literal, Optional

from bson import ObjectId

from fastapi import APIRouter, Depends, HTTPException, Path, status
from pydantic import BaseModel, Field

from dependencies import get_db, get_required_user, require_admin
from models.schemas import TokenData
from services.commerce_service import MAX_LINES, MAX_QUANTITY, CommerceError, CommerceService
from services.session_intent_service import session_intent_service

router = APIRouter(tags=["Commerce"])
admin_router = APIRouter(prefix="/admin", tags=["Admin"])


class CartLine(BaseModel):
    product_id: str = Field(min_length=1, max_length=128)
    quantity: int = Field(ge=0, le=MAX_QUANTITY)
    size: Optional[str] = Field(default=None, min_length=1, max_length=20)
    color: Optional[str] = Field(default=None, min_length=1, max_length=40)


class CartBody(BaseModel):
    items: list[CartLine] = Field(default_factory=list, max_length=MAX_LINES)


class OrderBody(CartBody):
    session_id: Optional[str] = Field(default=None, max_length=128)
    payment_method: Literal["demo", "razorpay"] = "demo"
    delivery: Literal["standard", "express"] = "standard"
    coupon: Optional[str] = Field(default=None, max_length=40)
    address_id: Optional[str] = Field(default=None, max_length=40)
    idempotency_key: Optional[str] = Field(default=None, min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


class QuoteBody(CartBody):
    delivery: Literal["standard", "express"] = "standard"
    coupon: Optional[str] = Field(default=None, max_length=40)


ADDRESS_FIELDS = ("full_name", "phone", "line1", "line2", "city", "state", "postal_code", "country")


async def _shipping_address(db, user_id: str, address_id: Optional[str]) -> Optional[dict]:
    if not address_id:
        return None
    if not ObjectId.is_valid(address_id):
        raise HTTPException(status_code=422, detail="Choose a saved shipping address.")
    doc = await db["addresses"].find_one({"_id": ObjectId(address_id), "user_id": user_id})
    if doc is None:
        raise HTTPException(status_code=422, detail="Choose a saved shipping address.")
    return {k: doc.get(k) for k in ADDRESS_FIELDS}  # snapshot: later edits don't change the order


class InventoryBody(BaseModel):
    quantity: int = Field(ge=0, le=1_000_000)


def _raise(exc: CommerceError):
    raise HTTPException(status_code=exc.status, detail=exc.detail)


@router.get("/cart", summary="Current user's server-side cart")
async def get_cart(user: TokenData = Depends(get_required_user), db=Depends(get_db)):
    return await CommerceService(db).get_cart(user.user_id)


@router.put("/cart", summary="Replace the server-side cart")
async def put_cart(body: CartBody, user: TokenData = Depends(get_required_user), db=Depends(get_db)):
    try:
        return await CommerceService(db).replace_cart(user.user_id, [l.model_dump() for l in body.items])
    except CommerceError as exc:
        _raise(exc)


@router.post("/checkout/quote", summary="Server-calculated totals for a cart")
async def checkout_quote(body: QuoteBody, _: TokenData = Depends(get_required_user), db=Depends(get_db)):
    try:
        return await CommerceService(db).quote([l.model_dump() for l in body.items], body.coupon, body.delivery)
    except CommerceError as exc:
        _raise(exc)


@router.post(
    "/orders",
    status_code=status.HTTP_201_CREATED,
    summary="Place an order: Razorpay payment, or a demo order with no payment",
)
async def place_order(body: OrderBody, user: TokenData = Depends(get_required_user), db=Depends(get_db)):
    address = await _shipping_address(db, user.user_id, body.address_id)
    if body.payment_method == "razorpay" and address is None:
        raise HTTPException(status_code=422, detail="Choose a shipping address.")
    try:
        return await CommerceService(db).place_order(
            user.user_id, user.email, [l.model_dump() for l in body.items],
            session_id=body.session_id, record_event=session_intent_service.record_event,
            payment_method=body.payment_method, delivery=body.delivery, coupon=body.coupon,
            shipping_address=address, idempotency_key=body.idempotency_key,
        )
    except CommerceError as exc:
        _raise(exc)


@router.get("/orders", summary="Current user's orders, newest first")
async def list_orders(user: TokenData = Depends(get_required_user), db=Depends(get_db)):
    return await CommerceService(db).list_orders(user.user_id)


@router.get("/orders/{order_id}", summary="One of the current user's orders")
async def get_order(order_id: str = Path(max_length=64), user: TokenData = Depends(get_required_user), db=Depends(get_db)):
    order = await CommerceService(db).get_order(user.user_id, order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found.")
    return order


@admin_router.get("/orders", summary="All orders (admin)")
async def admin_orders(_: TokenData = Depends(require_admin), db=Depends(get_db)):
    return await CommerceService(db).list_orders(None, limit=200)


@admin_router.get("/inventory", summary="Store products with tracked stock (admin)")
async def admin_inventory(_: TokenData = Depends(require_admin), db=Depends(get_db)):
    return await CommerceService(db).list_inventory()


@admin_router.put("/inventory/{product_id}", summary="Set tracked stock for a store product (admin)")
async def admin_set_inventory(
    body: InventoryBody,
    product_id: str = Path(min_length=1, max_length=128),
    _: TokenData = Depends(require_admin),
    db=Depends(get_db),
):
    try:
        return await CommerceService(db).set_inventory(product_id, body.quantity)
    except CommerceError as exc:
        _raise(exc)
