"""WS-E3.27c: route tests for GET /api/recommend (api/v1/recommend.py).

A small app holds only this router. The exchange-rate service, the session
intent service and RecommendationService are replaced in the route module, and
get_db is overridden, so nothing touches MongoDB or the network.
"""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.v1 import recommend
from dependencies import get_db
from services.exchange_rate_service import ExchangeRateService

RATES = {
    "base": "USD",
    "rates": {"USD": 1.0, "INR": 83.0, "EUR": 0.9, "GBP": 0.8},
    "date": "2026-01-01",
}


@pytest.fixture
def env(monkeypatch):
    state = {"rate_calls": 0, "rate_error": None, "service_calls": [], "session_calls": []}

    class FakeExchangeRateService(ExchangeRateService):
        async def get_rates(self):
            state["rate_calls"] += 1
            if state["rate_error"]:
                raise state["rate_error"]
            return {**RATES, "rates": dict(RATES["rates"])}

    class FakeRecommendationService:
        def __init__(self, db):
            pass

        async def get_recommendations(self, **kwargs):
            state["service_calls"].append(kwargs)
            return [{"id": "r-0", "product": {"price": 50.0, "original_price": 60.0, "currency": "USD"}}]

    class FakeSessionIntentService:
        async def get_session_intent(self, session_id):
            state["session_calls"].append(session_id)
            return {"primary_category": "outerwear", "confidence": 0.8}

    monkeypatch.setattr(recommend, "ExchangeRateService", FakeExchangeRateService)
    monkeypatch.setattr(recommend, "RecommendationService", FakeRecommendationService)
    monkeypatch.setattr(recommend, "session_intent_service", FakeSessionIntentService())

    app = FastAPI()
    app.include_router(recommend.router, prefix="/api")
    app.dependency_overrides[get_db] = lambda: {"products": None}
    return TestClient(app), state


def test_unsupported_currency_returns_400(env):
    client, state = env

    response = client.get("/api/recommend", params={"currency": "JPY"})

    assert response.status_code == 400
    assert response.json() == {"detail": "Unsupported currency. Use USD, INR, EUR, or GBP."}
    assert state["rate_calls"] == 0
    assert state["service_calls"] == []


def test_exchange_rate_failure_returns_503(env):
    client, state = env
    state["rate_error"] = RuntimeError("Unable to retrieve current exchange rates.")

    response = client.get("/api/recommend", params={"currency": "INR", "max_price": 8300})

    assert response.status_code == 503
    assert response.json() == {"detail": "Unable to retrieve current exchange rates."}
    assert state["service_calls"] == []


def test_inr_budget_and_prices_are_converted(env):
    client, state = env

    body = client.get("/api/recommend", params={"currency": "inr", "max_price": 8300}).json()

    call = state["service_calls"][0]
    assert call["max_price"] == pytest.approx(100.0)  # sent to the service in USD
    assert (call["display_budget"], call["display_currency"]) == (8300, "INR")
    assert body["currency"] == "INR"
    assert body["budget"] == 8300
    assert body["exchange_rate_date"] == "2026-01-01"
    product = body["recommendations"][0]["product"]
    assert (product["price"], product["original_price"], product["currency"]) == (4150.0, 4980.0, "INR")


def test_session_id_is_used_for_session_intent(env):
    client, state = env

    body = client.get("/api/recommend", params={"session_id": "s1", "limit": 3}).json()

    assert state["session_calls"] == ["s1"]
    call = state["service_calls"][0]
    assert call["session_intent"] == {"primary_category": "outerwear", "confidence": 0.8}
    assert call["limit"] == 3
    # USD: no rates fetched and nothing converted.
    assert state["rate_calls"] == 0
    assert body["exchange_rate_date"] is None
    assert body["recommendations"][0]["product"]["price"] == 50.0
