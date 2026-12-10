"""Minimal Razorpay client (WS-P4): orders, payment fetch, refunds, signatures.

Uses the documented REST API over httpx (no extra dependency). Keys come from
the environment only and are never logged. Card data never touches this
server: the browser hands it to Razorpay Checkout directly.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
from typing import Optional

import httpx

from config import settings

log = logging.getLogger(__name__)
API = "https://api.razorpay.com/v1"


class PaymentGatewayError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def gateway_status() -> dict:
    """Public, secret-free description of the gateway state."""
    key = settings.razorpay_key_id
    if not key or not settings.razorpay_key_secret:
        return {"provider": "razorpay", "enabled": False, "mode": None,
                "reason": "Razorpay keys are not configured on the server."}
    live = key.startswith("rzp_live_")
    if live and not settings.razorpay_allow_live:
        return {"provider": "razorpay", "enabled": False, "mode": "live",
                "reason": "Live Razorpay keys are blocked until RAZORPAY_ALLOW_LIVE=true."}
    return {"provider": "razorpay", "enabled": True, "mode": "live" if live else "test",
            "key_id": key, "reason": None}


def require_enabled() -> None:
    state = gateway_status()
    if not state["enabled"]:
        raise PaymentGatewayError(503, state["reason"])


def _hmac(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def verify_payment_signature(razorpay_order_id: str, razorpay_payment_id: str, signature: str) -> bool:
    if not settings.razorpay_key_secret:
        return False
    expected = _hmac(settings.razorpay_key_secret, f"{razorpay_order_id}|{razorpay_payment_id}".encode())
    return hmac.compare_digest(expected, signature or "")


def verify_webhook_signature(raw_body: bytes, signature: Optional[str]) -> bool:
    if not settings.razorpay_webhook_secret or not signature:
        return False
    return hmac.compare_digest(_hmac(settings.razorpay_webhook_secret, raw_body), signature)


class RazorpayClient:
    """Thin async wrapper. Swap ``transport`` in tests (httpx.MockTransport)."""

    transport: Optional[httpx.AsyncBaseTransport] = None

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=API, auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
            timeout=15, transport=self.transport,
        )

    async def _call(self, method: str, path: str, json: Optional[dict] = None, idempotency_key: Optional[str] = None) -> dict:
        require_enabled()
        headers = {"X-Razorpay-Idempotency-Key": idempotency_key} if idempotency_key else None
        try:
            async with self._client() as client:
                resp = await client.request(method, path, json=json, headers=headers)
        except httpx.HTTPError as exc:
            log.warning("razorpay %s %s failed: %s", method, path, type(exc).__name__)
            raise PaymentGatewayError(502, "The payment provider could not be reached. Please try again.")
        if resp.status_code >= 400:
            try:
                reason = resp.json().get("error", {}).get("description") or "request rejected"
            except ValueError:
                reason = "request rejected"
            log.warning("razorpay %s %s -> %s: %s", method, path, resp.status_code, reason)
            raise PaymentGatewayError(502, f"The payment provider rejected the request: {reason}")
        return resp.json()

    async def create_order(self, amount_minor: int, currency: str, receipt: str, notes: dict) -> dict:
        return await self._call("POST", "/orders", {"amount": amount_minor, "currency": currency,
                                                   "receipt": receipt, "notes": notes})

    async def fetch_payment(self, payment_id: str) -> dict:
        return await self._call("GET", f"/payments/{payment_id}")

    async def refund(self, payment_id: str, amount_minor: int, receipt: str) -> dict:
        return await self._call("POST", f"/payments/{payment_id}/refund",
                                {"amount": amount_minor, "receipt": receipt, "speed": "normal"},
                                idempotency_key=f"refund-{receipt}")


razorpay = RazorpayClient()
