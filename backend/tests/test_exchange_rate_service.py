"""WS-E3.22: unit tests for ExchangeRateService (current behaviour).

HTTP goes through httpx.MockTransport: httpx.AsyncClient is replaced inside the
test, so no request leaves the process. Rates are fixed test data.
"""

from datetime import datetime

import httpx
import pytest

import services.exchange_rate_service as fx_mod
from services.exchange_rate_service import ExchangeRateService

RATES = {"USD": 1.0, "INR": 83.0, "EUR": 0.9, "GBP": 0.8}
GENERIC_ERROR = "Unable to retrieve current exchange rates"


@pytest.fixture
def mock_api(monkeypatch):
    """Route get_rates() through a MockTransport handler; returns the request log."""
    real_client = httpx.AsyncClient

    def install(handler):
        requests = []

        def recording_handler(request):
            requests.append(request)
            return handler(request)

        monkeypatch.setattr(
            fx_mod.httpx,
            "AsyncClient",
            lambda **kwargs: real_client(
                transport=httpx.MockTransport(recording_handler), **kwargs
            ),
        )
        return requests

    return install


def _no_rates_call(*args, **kwargs):
    raise AssertionError("get_rates must not be called")


# ---------------------------------------------------------------------------
# convert_with_rates
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    ("amount", "source", "target", "expected"),
    [
        (10000, "INR", "USD", 120.48),
        (200, "eur", "USD", 222.22),  # lower-case codes are accepted
        (100, "GBP", "INR", 10375.0),
    ],
)
def test_convert_with_rates(amount, source, target, expected):
    assert ExchangeRateService().convert_with_rates(amount, source, target, RATES) == expected


def test_convert_with_rates_rejects_negative_amount():
    with pytest.raises(ValueError, match="negative"):
        ExchangeRateService().convert_with_rates(-1, "USD", "INR", RATES)


def test_convert_with_rates_rejects_unsupported_currency():
    with pytest.raises(ValueError, match="Unsupported currency"):
        ExchangeRateService().convert_with_rates(10, "USD", "JPY", RATES)


def test_convert_with_rates_requires_rate_in_table():
    rates = {"USD": 1.0, "INR": 83.0}
    with pytest.raises(ValueError, match="Missing exchange rate"):
        ExchangeRateService().convert_with_rates(10, "USD", "GBP", rates)


# ---------------------------------------------------------------------------
# convert
# ---------------------------------------------------------------------------

async def test_convert_same_currency_rounds_without_fetching_rates(monkeypatch):
    service = ExchangeRateService()
    monkeypatch.setattr(service, "get_rates", _no_rates_call)

    assert await service.convert(10.456, "usd", "USD") == 10.46


async def test_convert_uses_fetched_rates(monkeypatch):
    service = ExchangeRateService()

    async def fake_get_rates():
        return {"base": "USD", "rates": dict(RATES), "date": "2026-01-01"}

    monkeypatch.setattr(service, "get_rates", fake_get_rates)

    assert await service.convert(166, "INR", "USD") == 2.0


async def test_convert_validates_before_fetching_rates(monkeypatch):
    service = ExchangeRateService()
    monkeypatch.setattr(service, "get_rates", _no_rates_call)

    with pytest.raises(ValueError, match="negative"):
        await service.convert(-5, "USD", "INR")
    with pytest.raises(ValueError, match="Unsupported currency"):
        await service.convert(5, "USD", "JPY")


# ---------------------------------------------------------------------------
# get_rates (mocked HTTP transport)
# ---------------------------------------------------------------------------

async def test_get_rates_success(mock_api):
    requests = mock_api(lambda request: httpx.Response(200, json={
        "amount": 1.0, "base": "USD", "date": "2026-01-02",
        "rates": {"INR": 83.5, "EUR": 0.92, "GBP": 0.79},
    }))

    data = await ExchangeRateService().get_rates()

    assert len(requests) == 1
    url = requests[0].url
    assert url.host == "api.frankfurter.dev"
    assert dict(url.params) == {"base": "USD", "symbols": "INR,EUR,GBP"}
    assert data["base"] == "USD"
    # USD is added as 1.0; the API does not return the base currency.
    assert data["rates"] == {"USD": 1.0, "INR": 83.5, "EUR": 0.92, "GBP": 0.79}
    assert all(isinstance(v, float) for v in data["rates"].values())
    assert data["date"] == "2026-01-02"
    assert datetime.fromisoformat(data["fetched_at"]).tzinfo is not None


@pytest.mark.parametrize(
    "rates",
    [
        {"INR": 83.0, "EUR": 0.9},               # GBP missing
        {"INR": 0, "EUR": 0.9, "GBP": 0.8},      # non-positive rate
    ],
)
async def test_get_rates_rejects_invalid_rates(mock_api, rates):
    mock_api(lambda request: httpx.Response(200, json={"date": "2026-01-02", "rates": rates}))

    with pytest.raises(RuntimeError, match=GENERIC_ERROR):
        await ExchangeRateService().get_rates()


def _http_500(request):
    return httpx.Response(500, json={"message": "server error"})


def _connection_refused(request):
    raise httpx.ConnectError("connection refused", request=request)


@pytest.mark.parametrize("handler", [_http_500, _connection_refused], ids=["http-500", "connect-error"])
async def test_get_rates_wraps_transport_failures(mock_api, handler):
    mock_api(handler)

    with pytest.raises(RuntimeError, match=GENERIC_ERROR):
        await ExchangeRateService().get_rates()
