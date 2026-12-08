"""In-memory sliding-window rate limiting (WS-B3 B3-1; S-01, S-06).

One process, no new infrastructure. ``RateLimiter`` is the only state; a
Redis-backed implementation can replace it behind the same ``hit`` method.

Client IP is ``request.client.host``. ``X-Forwarded-For`` is used only when
``TRUST_PROXY_HEADERS=true`` (set it only behind a proxy you control, or
clients could pick their own key).
"""

from __future__ import annotations

import math
import time
from collections import deque
from dataclasses import dataclass

from fastapi import HTTPException, Request

from config import settings

MAX_TRACKED_KEYS = 50_000


@dataclass(frozen=True)
class Limit:
    name: str
    max_requests: int
    window_seconds: float


# Strict on authentication, moderate on expensive or writable public routes.
LOGIN_PER_IP = Limit("login-ip", 20, 300)
LOGIN_PER_EMAIL = Limit("login-email", 10, 900)
SIGNUP_PER_IP = Limit("signup-ip", 10, 3600)
SEARCH_PER_IP = Limit("semantic-search", 60, 60)
COPILOT_PER_IP = Limit("copilot", 30, 60)
VISUAL_SEARCH_PER_IP = Limit("visual-search", 10, 60)
INTENT_EVENT_PER_IP = Limit("intent-event", 120, 60)


class RateLimiter:
    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._hits: dict[str, deque[float]] = {}

    def hit(self, limit: Limit, key: str) -> float | None:
        """Record one request. Returns None if allowed, else seconds to wait."""
        now = self._clock()
        bucket_key = f"{limit.name}:{key}"
        bucket = self._hits.get(bucket_key)
        if bucket is None:
            if len(self._hits) >= MAX_TRACKED_KEYS:
                self._prune(now)
            bucket = self._hits[bucket_key] = deque()
        cutoff = now - limit.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= limit.max_requests:
            return max(bucket[0] + limit.window_seconds - now, 0.0)
        bucket.append(now)
        return None

    def _prune(self, now: float) -> None:
        # Drop buckets with no recent hits; the longest window is one hour.
        for key in [k for k, b in self._hits.items() if not b or b[-1] <= now - 3600]:
            del self._hits[key]

    def reset(self) -> None:
        self._hits.clear()


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    if settings.trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for", "")
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    return request.client.host if request.client else "unknown"


def enforce(limit: Limit, key: str) -> None:
    if not settings.rate_limit_enabled:
        return
    retry_after = limiter.hit(limit, key)
    if retry_after is not None:
        raise HTTPException(
            status_code=429,
            detail="Too many requests. Please try again later.",
            headers={"Retry-After": str(max(1, math.ceil(retry_after)))},
        )


def per_ip(limit: Limit):
    """Route dependency: limit requests per client IP."""

    async def dependency(request: Request) -> None:
        enforce(limit, client_ip(request))

    return dependency
