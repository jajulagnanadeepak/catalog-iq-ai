"""Server-side order pricing (WS-P4).

Every total the customer pays is computed here from catalogue prices in the
database. Prices sent by the browser are never used.

Money is handled in integer minor units (cents/paise) to avoid float drift;
the public dicts expose both ``*_minor`` integers and 2-dp decimals.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from config import settings
from services.shipping import ShippingQuote, shipping_provider


class PricingError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def to_minor(amount: float) -> int:
    return int(round((amount or 0) * 100))


def from_minor(minor: int) -> float:
    return round(minor / 100, 2)


@dataclass
class Totals:
    subtotal: int
    discount: int
    shipping: int
    tax: int
    coupon_code: Optional[str]
    delivery: ShippingQuote
    currency: str

    @property
    def total(self) -> int:
        return self.subtotal - self.discount + self.shipping + self.tax

    def as_dict(self) -> dict:
        return {
            "currency": self.currency,
            "subtotal": from_minor(self.subtotal),
            "discount": from_minor(self.discount),
            "shipping": from_minor(self.shipping),
            "tax": from_minor(self.tax),
            "total": from_minor(self.total),
            "total_minor": self.total,
            "coupon_code": self.coupon_code,
            "tax_rate": settings.tax_rate,
            "tax_configured": settings.tax_rate > 0,
            "delivery": self.delivery.as_dict(),
        }


def _aware(dt):
    if isinstance(dt, datetime) and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


async def find_coupon(db, code: str, subtotal_minor: int) -> dict:
    """Return a usable coupon or raise PricingError with a customer-facing reason."""
    code = code.strip().upper()
    coupon = await db["coupons"].find_one({"_id": code})
    now = datetime.now(timezone.utc)
    if not coupon or not coupon.get("active", True):
        raise PricingError(422, "That coupon code isn't valid.")
    if coupon.get("expires_at") and _aware(coupon["expires_at"]) < now:
        raise PricingError(422, "That coupon has expired.")
    if coupon.get("starts_at") and _aware(coupon["starts_at"]) > now:
        raise PricingError(422, "That coupon isn't active yet.")
    limit = coupon.get("max_uses")
    if limit is not None and coupon.get("used_count", 0) >= limit:
        raise PricingError(422, "That coupon has reached its usage limit.")
    minimum = to_minor(coupon.get("min_subtotal") or 0)
    if subtotal_minor < minimum:
        raise PricingError(422, f"That coupon needs a subtotal of at least {from_minor(minimum):.2f}.")
    return coupon


def coupon_discount(coupon: dict, subtotal_minor: int) -> int:
    if coupon["kind"] == "percent":
        discount = subtotal_minor * float(coupon["value"]) / 100
    else:
        discount = to_minor(float(coupon["value"]))
    return max(0, min(subtotal_minor, int(round(discount))))


async def price_order(db, order_lines: list[dict], coupon_code: Optional[str], delivery: str) -> Totals:
    """``order_lines`` must already carry server-side ``unit_price`` values."""
    subtotal = sum(to_minor(l["unit_price"]) * l["quantity"] for l in order_lines)
    discount = 0
    code = None
    if coupon_code and coupon_code.strip():
        coupon = await find_coupon(db, coupon_code, subtotal)
        discount = coupon_discount(coupon, subtotal)
        code = coupon["_id"]
    quote = shipping_provider().quote(delivery, subtotal - discount)
    if quote is None:
        raise PricingError(422, "That delivery option isn't available.")
    taxable = subtotal - discount
    tax = int(round(taxable * settings.tax_rate))
    return Totals(subtotal, discount, quote.fee_minor, tax, code, quote, settings.store_currency)
