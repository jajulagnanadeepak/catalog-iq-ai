"""Shipping abstraction (WS-P4).

``ShippingProvider`` is the seam for a real carrier integration. The default
``ManualShippingProvider`` charges flat fees and ships by hand: it gives no
delivery estimates and no live tracking, because it has none. Admins record
the carrier and tracking number when they mark an order shipped.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Protocol


@dataclass(frozen=True)
class ShippingQuote:
    method: str
    label: str
    fee_minor: int
    estimate: Optional[str] = None  # only when a provider actually supplies one

    def as_dict(self) -> dict:
        return {"method": self.method, "label": self.label, "fee": round(self.fee_minor / 100, 2),
                "estimate": self.estimate}


class ShippingProvider(Protocol):
    name: str

    def options(self, merchandise_minor: int) -> list[ShippingQuote]: ...

    def quote(self, method: str, merchandise_minor: int) -> Optional[ShippingQuote]: ...

    def tracking_url(self, carrier: Optional[str], tracking_number: Optional[str]) -> Optional[str]: ...


class ManualShippingProvider:
    """Flat-rate shipping fulfilled manually by the store."""

    name = "manual"
    FREE_STANDARD_FROM = 10000  # 100.00 in minor units
    STANDARD = 700
    EXPRESS = 1500

    def options(self, merchandise_minor: int) -> list[ShippingQuote]:
        standard = 0 if merchandise_minor >= self.FREE_STANDARD_FROM else self.STANDARD
        return [
            ShippingQuote("standard", "Standard delivery", standard),
            ShippingQuote("express", "Express delivery", self.EXPRESS),
        ]

    def quote(self, method: str, merchandise_minor: int) -> Optional[ShippingQuote]:
        return next((o for o in self.options(merchandise_minor) if o.method == method), None)

    def tracking_url(self, carrier, tracking_number):
        return None  # no carrier integration: the number is shown as text only


_provider: ShippingProvider = ManualShippingProvider()


def shipping_provider() -> ShippingProvider:
    return _provider
