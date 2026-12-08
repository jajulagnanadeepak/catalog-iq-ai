import logging
import time
from datetime import datetime, timezone

import httpx


logger = logging.getLogger("catalogiq.exchange_rates")


class ExchangeRateService:
    """Fetch and convert rates using USD as the base currency."""

    API_URL = "https://api.frankfurter.dev/v1/latest"
    SUPPORTED_CURRENCIES = {"USD", "INR", "EUR", "GBP"}

    # WS-H H-5 (P-03): reference rates change daily, so one fetch per hour is
    # plenty. If the provider fails, the last good table is used for up to a
    # day and marked "stale": true; after that the request fails as before.
    CACHE_TTL_SECONDS = 3600
    STALE_MAX_SECONDS = 24 * 3600

    # Shared by all instances (routes create their own service objects).
    _cache: dict | None = None
    _cached_at: float = 0.0

    @classmethod
    def clear_cache(cls) -> None:
        cls._cache = None
        cls._cached_at = 0.0

    async def get_rates(self) -> dict:
        """Latest rates: cached for an hour, last-good fallback on failure."""
        # No lock: two concurrent misses may both fetch, which is harmless.
        cls = type(self)
        age = time.monotonic() - cls._cached_at
        if cls._cache is not None and age < self.CACHE_TTL_SECONDS:
            return dict(cls._cache)
        try:
            fresh = await self._fetch_rates()
        except RuntimeError:
            if cls._cache is not None and age < self.STALE_MAX_SECONDS:
                logger.warning("Using cached exchange rates (%.0f s old)", age)
                return {**cls._cache, "stale": True}
            raise
        cls._cache, cls._cached_at = fresh, time.monotonic()
        return dict(fresh)

    async def _fetch_rates(self) -> dict:
        """Fetch the latest available exchange rates from the provider."""
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                response = await client.get(
                    self.API_URL,
                    params={
                        "base": "USD",
                        "symbols": "INR,EUR,GBP",
                    },
                )
                response.raise_for_status()
                data = response.json()

            rates = data.get("rates", {})
            required = ("INR", "EUR", "GBP")

            for currency in required:
                if currency not in rates or float(rates[currency]) <= 0:
                    raise ValueError(
                        f"Missing or invalid rate for {currency}"
                    )

            return {
                "base": "USD",
                "rates": {
                    "USD": 1.0,
                    **{
                        currency: float(rates[currency])
                        for currency in required
                    },
                },
                "date": data.get("date"),
                "fetched_at": datetime.now(timezone.utc).isoformat(),
            }

        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            # The details come from the rate provider or this service, never
            # from the client request.
            logger.warning(
                "Exchange-rate request failed: %s: %s",
                type(exc).__name__,
                exc,
            )
            raise RuntimeError(
                "Unable to retrieve current exchange rates. "
                "Please try again later."
            ) from exc

    def convert_with_rates(
        self,
        amount: float,
        from_currency: str,
        to_currency: str,
        rates: dict,
    ) -> float:
        """Convert using an already-fetched USD-based rate table."""
        if amount < 0:
            raise ValueError("Amount cannot be negative.")

        source = from_currency.upper()
        target = to_currency.upper()

        if (
            source not in self.SUPPORTED_CURRENCIES
            or target not in self.SUPPORTED_CURRENCIES
        ):
            raise ValueError("Unsupported currency.")

        if source not in rates or target not in rates:
            raise ValueError("Missing exchange rate.")

        amount_in_usd = amount / rates[source]
        return round(amount_in_usd * rates[target], 2)

    async def convert(
        self,
        amount: float,
        from_currency: str,
        to_currency: str,
    ) -> float:
        """Convert an amount between supported currencies."""
        if amount < 0:
            raise ValueError("Amount cannot be negative.")

        source = from_currency.upper()
        target = to_currency.upper()

        if (
            source not in self.SUPPORTED_CURRENCIES
            or target not in self.SUPPORTED_CURRENCIES
        ):
            raise ValueError("Unsupported currency.")

        if source == target:
            return round(amount, 2)

        data = await self.get_rates()
        return self.convert_with_rates(
            amount,
            source,
            target,
            data["rates"],
        )
