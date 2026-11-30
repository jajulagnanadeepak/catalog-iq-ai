"""WS-B2: input bounds and non-finite numbers on four endpoints.

Covers POST /api/semantic-search, GET /api/recommend, POST /api/stylist and
POST /api/budget. Each bound is tested at its limit (accepted, passed through
untruncated) and one past it (422). Infinity, -Infinity and NaN, plus 1e309
(which JSON parsing turns into Infinity), are rejected with a serialisable 422
instead of a 500 or a silent accept.

A small app holds only these routers and the application's validation handler.
Search, sessions, exchange rates, recommendations and MongoDB are replaced
with fakes: nothing touches the network, the index or a database.
"""

import json

import pytest
from fastapi import FastAPI
from fastapi.exception_handlers import (
    request_validation_exception_handler as fastapi_default_handler,
)
from fastapi.exceptions import RequestValidationError
from fastapi.testclient import TestClient

import routes.semantic_search as semantic_route
from api.v1 import budget_optimizer, recommend
from dependencies import get_db
from routes import stylist
from services.exchange_rate_service import ExchangeRateService
from utils.validation_errors import (
    _finite_safe,
    request_validation_exception_handler,
)

NON_FINITE_JSON = ["Infinity", "-Infinity", "NaN", "1e309"]
NON_FINITE_QUERY = ["inf", "Infinity", "-inf", "nan", "NaN"]


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    async def to_list(self, length=None):
        return list(self._docs)


class FakeCollection:
    def find(self, *args, **kwargs):
        return FakeCursor([])


class FakeSessionIntentService:
    async def get_session_intent(self, session_id):
        return None


@pytest.fixture
def seen(monkeypatch):
    """Records what the fakes received, so tests can check nothing was truncated."""
    state = {"search_queries": [], "recommend_calls": []}

    async def fake_semantic_search(query, top_k=20):
        state["search_queries"].append(query)
        return []

    class FakeRecommendationService:
        def __init__(self, db):
            pass

        async def get_recommendations(self, **kwargs):
            state["recommend_calls"].append(kwargs)
            return []

    class FakeExchangeRateService(ExchangeRateService):
        async def get_rates(self):
            return {"base": "USD", "rates": {"USD": 1.0, "INR": 83.0, "EUR": 0.9, "GBP": 0.8},
                    "date": "2026-01-01"}

    monkeypatch.setattr(semantic_route, "semantic_search", fake_semantic_search)
    monkeypatch.setattr(semantic_route.intent_detector, "detect_intent",
                        lambda q: {"intent": "semantic_search", "confidence": 0.8})
    monkeypatch.setattr(semantic_route, "session_intent_service", FakeSessionIntentService())
    monkeypatch.setattr(semantic_route.settings, "search_rerank_version", "v1")
    monkeypatch.setattr(recommend, "RecommendationService", FakeRecommendationService)
    monkeypatch.setattr(recommend, "ExchangeRateService", FakeExchangeRateService)
    monkeypatch.setattr(recommend, "session_intent_service", FakeSessionIntentService())
    return state


@pytest.fixture
def client(seen):
    app = FastAPI()
    for router in (semantic_route.router, recommend.router, stylist.router,
                   budget_optimizer.router):
        app.include_router(router, prefix="/api")
    app.add_exception_handler(RequestValidationError, request_validation_exception_handler)
    app.dependency_overrides[get_db] = lambda: {"products": FakeCollection()}
    return TestClient(app, raise_server_exceptions=False)


def _reject_constant(token):
    raise AssertionError(f"response contains non-standard JSON constant {token}")


def post_raw(client, path, raw_json):
    return client.post(path, content=raw_json, headers={"content-type": "application/json"})


def assert_422(response, field):
    assert response.status_code == 422, response.text
    detail = response.json()["detail"]
    assert any(error["loc"][-1] == field or field in error["loc"] for error in detail), detail
    return detail


# ── POST /api/semantic-search ───────────────────────────────────────────────

def test_search_query_at_limit_is_accepted_untruncated(client, seen):
    query = "a" * 2000
    response = client.post("/api/semantic-search", json={"query": query})
    assert response.status_code == 200
    assert seen["search_queries"] == [query]


def test_search_query_over_limit_is_rejected(client, seen):
    response = client.post("/api/semantic-search", json={"query": "a" * 2001})
    assert_422(response, "query")
    assert seen["search_queries"] == []


def test_search_empty_query_is_still_rejected(client):
    assert_422(client.post("/api/semantic-search", json={"query": ""}), "query")


def test_search_session_id_bounds(client):
    ok = client.post("/api/semantic-search", json={"query": "dress", "session_id": "s" * 128})
    assert ok.status_code == 200
    too_long = client.post("/api/semantic-search",
                           json={"query": "dress", "session_id": "s" * 129})
    assert_422(too_long, "session_id")


@pytest.mark.parametrize("session_id", [None, ""])
def test_search_missing_or_empty_session_id_still_accepted(client, session_id):
    response = client.post("/api/semantic-search",
                           json={"query": "dress", "session_id": session_id})
    assert response.status_code == 200


def test_search_frontend_payload_still_accepted(client, seen):
    # Shape sent by src/routes/search.tsx: extra filter fields are ignored.
    payload = {"query": "warm coat for rainy commutes under $300", "page": 1,
               "pageSize": 8, "sort": "relevance"}
    assert client.post("/api/semantic-search", json=payload).status_code == 200
    assert seen["search_queries"] == [payload["query"]]


# ── GET /api/recommend ──────────────────────────────────────────────────────

@pytest.mark.parametrize("field, limit", [("query", 2000), ("category", 100),
                                          ("session_id", 128)])
def test_recommend_string_bounds(client, seen, field, limit):
    ok = client.get("/api/recommend", params={field: "x" * limit})
    assert ok.status_code == 200
    passed = seen["recommend_calls"][-1]
    if field != "session_id":
        assert passed[field] == "x" * limit
    assert_422(client.get("/api/recommend", params={field: "x" * (limit + 1)}), field)


@pytest.mark.parametrize("value", NON_FINITE_QUERY)
def test_recommend_non_finite_max_price_is_rejected(client, seen, value):
    response = client.get("/api/recommend", params={"max_price": value})
    assert_422(response, "max_price")
    assert seen["recommend_calls"] == []


@pytest.mark.parametrize("value", ["0", "49.99", "1000000000"])
def test_recommend_finite_max_price_is_accepted(client, value):
    assert client.get("/api/recommend", params={"max_price": value}).status_code == 200


def test_recommend_frontend_request_still_accepted(client):
    # src/lib/api/services.ts sends only `limit`.
    response = client.get("/api/recommend", params={"limit": 4})
    assert response.status_code == 200
    assert response.json()["recommendations"] == []


# ── POST /api/stylist ───────────────────────────────────────────────────────

@pytest.mark.parametrize("field, limit", [("occasion", 100), ("style", 100),
                                          ("bodyType", 100), ("notes", 2000)])
def test_stylist_string_bounds(client, field, limit):
    ok = client.post("/api/stylist", json={field: "x" * limit})
    assert ok.status_code == 200
    assert_422(client.post("/api/stylist", json={field: "x" * (limit + 1)}), field)


STYLIST_TEXT_LIMITS = [("occasion", 100), ("style", 100), ("bodyType", 100), ("notes", 2000)]


def edge_value(limit):
    """A value exactly `limit` characters long that stripping or cutting would change:
    leading/trailing spaces, a non-ASCII character and a distinct final character."""
    return " é" + "x" * (limit - 4) + "z "


@pytest.fixture
def stylist_spy(monkeypatch):
    """Stylist app whose database and scoring record what reached the handler.

    The fake `products` collection records each query; the wrapped
    `product_score` (called by the handler with the validated payload for every
    product) records the payload, then delegates to the real function.
    """
    calls = {"db_queries": [], "payloads": []}
    docs = [
        {"_id": pid, "name": pid, "category": category, "price": price, "rating": 4.0,
         "colors": [], "tags": [], "description": ""}
        for pid, category, price in (("t", "Tops", 50), ("p", "Trousers", 60),
                                     ("f", "Footwear", 70))
    ]

    class RecordingCollection:
        def find(self, query, *args, **kwargs):
            calls["db_queries"].append(query)
            return FakeCursor([dict(doc) for doc in docs])

    real_product_score = stylist.product_score

    def spy_product_score(product, payload):
        calls["payloads"].append(payload.model_copy())
        return real_product_score(product, payload)

    monkeypatch.setattr(stylist, "product_score", spy_product_score)

    app = FastAPI()
    app.include_router(stylist.router, prefix="/api")
    app.add_exception_handler(RequestValidationError, request_validation_exception_handler)
    app.dependency_overrides[get_db] = lambda: {"products": RecordingCollection()}
    return TestClient(app, raise_server_exceptions=False), calls


def test_stylist_edge_value_helper_has_exact_length():
    for _, limit in STYLIST_TEXT_LIMITS:
        assert len(edge_value(limit)) == limit
        assert edge_value(limit) != edge_value(limit).strip()


@pytest.mark.parametrize("field, limit", STYLIST_TEXT_LIMITS)
def test_stylist_value_at_limit_reaches_handler_unchanged(stylist_spy, field, limit):
    client, calls = stylist_spy
    value = edge_value(limit)

    response = client.post("/api/stylist", json={field: value})

    assert response.status_code == 200
    assert len(calls["db_queries"]) == 1
    assert calls["payloads"], "the handler never scored a product"
    assert all(getattr(p, field) == value for p in calls["payloads"])


@pytest.mark.parametrize("field, limit", STYLIST_TEXT_LIMITS)
def test_stylist_value_over_limit_is_rejected_before_processing(stylist_spy, field, limit):
    client, calls = stylist_spy

    response = client.post("/api/stylist", json={field: "x" * (limit + 1)})

    detail = assert_422(response, field)
    assert detail[0]["type"] == "string_too_long"
    assert detail[0]["ctx"] == {"max_length": limit}
    assert calls == {"db_queries": [], "payloads": []}


def test_stylist_all_fields_at_limit_together_reach_handler_unchanged(stylist_spy):
    client, calls = stylist_spy
    payload = {field: edge_value(limit) for field, limit in STYLIST_TEXT_LIMITS}

    response = client.post("/api/stylist", json={**payload, "budget": 500})

    assert response.status_code == 200
    assert len(calls["db_queries"]) == 1
    received = calls["payloads"][0]
    assert {field: getattr(received, field) for field in payload} == payload
    assert received.budget == 500


@pytest.mark.parametrize("value", NON_FINITE_JSON)
def test_stylist_non_finite_budget_is_rejected_before_processing(stylist_spy, value):
    client, calls = stylist_spy
    assert_422(post_raw(client, "/api/stylist", '{"budget": %s}' % value), "budget")
    assert calls == {"db_queries": [], "payloads": []}


@pytest.mark.parametrize("value", NON_FINITE_JSON)
def test_stylist_non_finite_budget_is_rejected(client, value):
    assert_422(post_raw(client, "/api/stylist", '{"budget": %s}' % value), "budget")


@pytest.mark.parametrize("budget", [0.01, 800, 1e12])
def test_stylist_finite_budget_is_accepted_without_upper_cap(client, budget):
    assert client.post("/api/stylist", json={"budget": budget}).status_code == 200


def test_stylist_frontend_payload_still_accepted(client):
    payload = {"occasion": "Wedding guest", "style": "Romantic", "bodyType": "Hourglass",
               "budget": 800, "notes": "Avoid bright colours, prefer natural fabrics"}
    assert client.post("/api/stylist", json=payload).status_code == 200


# ── POST /api/budget ────────────────────────────────────────────────────────

def test_budget_category_count_bounds(client):
    ok = client.post("/api/budget", json={"budget": 100, "categories": ["Tops"] * 20})
    assert ok.status_code == 200
    too_many = client.post("/api/budget", json={"budget": 100, "categories": ["Tops"] * 21})
    assert_422(too_many, "categories")


def test_budget_category_length_bounds(client):
    ok = client.post("/api/budget", json={"budget": 100, "categories": ["x" * 100]})
    assert ok.status_code == 200
    assert [a for a in ok.json()["allocations"]] == []
    too_long = client.post("/api/budget", json={"budget": 100, "categories": ["x" * 101]})
    detail = assert_422(too_long, "categories")
    assert detail[0]["loc"] == ["body", "categories", 0]


@pytest.mark.parametrize("value", NON_FINITE_JSON)
def test_budget_non_finite_budget_is_rejected(client, value):
    assert_422(post_raw(client, "/api/budget", '{"budget": %s}' % value), "budget")


@pytest.mark.parametrize("budget", [0.01, 600, 1e12])
def test_budget_finite_budget_is_accepted_without_upper_cap(client, budget):
    response = client.post("/api/budget", json={"budget": budget})
    assert response.status_code == 200
    assert response.json()["saved"] == budget


def test_budget_invalid_priority_still_returns_400(client):
    response = client.post("/api/budget", json={"budget": 100, "priority": "cheapest"})
    assert response.status_code == 400
    assert response.json()["detail"] == "Priority must be value, quality, or balanced."


def test_budget_frontend_payload_still_accepted(client):
    payload = {"budget": 600, "categories": ["Bags", "Footwear", "Outerwear", "Swimwear",
                                             "Tops", "Trousers"], "priority": "balanced"}
    assert client.post("/api/budget", json=payload).status_code == 200


# ── Validation handler ──────────────────────────────────────────────────────

@pytest.mark.parametrize("raw, echoed", [("Infinity", "Infinity"), ("-Infinity", "-Infinity"),
                                         ("NaN", "NaN"), ("1e309", "Infinity")])
def test_non_finite_input_is_echoed_as_a_string(client, raw, echoed):
    response = post_raw(client, "/api/budget", '{"budget": %s}' % raw)
    assert response.status_code == 422
    # Strict JSON: parse_constant is called only for bare Infinity/-Infinity/NaN.
    body = json.loads(response.text, parse_constant=_reject_constant)
    assert body["detail"][0]["input"] == echoed


def test_ordinary_422_body_is_identical_to_fastapi_default(seen):
    def build(handler):
        app = FastAPI()
        app.include_router(semantic_route.router, prefix="/api")
        app.add_exception_handler(RequestValidationError, handler)
        return TestClient(app)

    payload = {"query": "", "top_k": 0, "session_id": "s" * 129}
    ours = build(request_validation_exception_handler).post("/api/semantic-search", json=payload)
    default = build(fastapi_default_handler).post("/api/semantic-search", json=payload)
    assert ours.status_code == default.status_code == 422
    assert ours.content == default.content


def test_finite_safe_replaces_only_non_finite_floats():
    value = {"a": [1, 2.5, float("inf"), float("-inf"), float("nan")],
             "b": ("x", None, True), "c": {"d": float("inf")}}
    assert _finite_safe(value) == {"a": [1, 2.5, "Infinity", "-Infinity", "NaN"],
                                   "b": ["x", None, True], "c": {"d": "Infinity"}}


def test_main_app_uses_the_finite_safe_validation_handler():
    import main

    handler = main.app.exception_handlers[RequestValidationError]
    assert handler is request_validation_exception_handler
