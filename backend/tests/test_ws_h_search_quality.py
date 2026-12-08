"""WS-H: intent word boundaries, recommendation branch, copilot reranker,
exchange-rate cache, bounded stylist search."""

import pytest

from ai.intent_detector import IntentDetector
import routes.semantic_search as route

detect = IntentDetector().detect_intent


# ---- H-1 -----------------------------------------------------------------

@pytest.mark.parametrize("query, expected", [
    # F-05 verified misclassifications
    ("white trainers", "semantic_search"),
    ("knitwear", "semantic_search"),
    ("swimwear for women", "semantic_search"),
    ("bestseller dress", "semantic_search"),
    ("brainstorm tee", "semantic_search"),
    ("matchbox print shirt", "semantic_search"),
    # still recognised
    ("recommend a summer dress", "recommendation"),
    ("any recommendations for jeans", "recommendation"),
    ("best black jeans", "recommendation"),
    ("raincoat for monsoon", "seasonal_search"),
    ("rainy day boots", "seasonal_search"),
    ("what to wear with chinos", "styling"),
    ("outfit ideas", "styling"),
    ("styling a blazer", "styling"),
    ("shoes that goes with a navy suit", "styling"),
    ("formal shirt", "occasion_search"),
    ("dress under $50", "budget_search"),
    ("shoes like this", "visual_search"),
])
def test_intent_word_boundaries(query, expected):
    assert detect(query)["intent"] == expected


# ---- H-2 -----------------------------------------------------------------

class RecordingReranker:
    version = "test"

    def __init__(self):
        self.calls = []

    def rerank(self, query, results, limit, max_category_ratio, session_intent):
        self.calls.append({"limit": limit, "session_intent": session_intent})
        return [r["product"] for r in results][:limit]


@pytest.fixture
def rec_route(monkeypatch):
    results = [
        {"rank": i, "article_id": str(i), "distance": 0.1,
         "product": {"id": str(i), "name": f"Item {i}", "category": "Dresses"}}
        for i in range(40)
    ]

    async def fake_search(query, top_k=10):
        return results[:top_k]

    async def fake_session_intent(session_id):
        return {"top_category": "dresses"}

    rr = RecordingReranker()
    monkeypatch.setattr(route, "semantic_search", fake_search)
    monkeypatch.setattr(route, "active_reranker", lambda: rr)
    monkeypatch.setattr(route.settings, "search_v2_out_of_catalog", False)
    monkeypatch.setattr(route.session_intent_service, "get_session_intent", fake_session_intent)
    return rr


async def test_recommendation_honours_top_k_and_session(rec_route):
    resp = await route.search_products(
        route.SearchRequest(query="recommend a dress", top_k=3, session_id="s1")
    )
    assert resp["intent"]["intent"] == "recommendation"
    assert resp["count"] == 3
    assert [p["name"] for p in resp["products"]] == ["Item 0", "Item 1", "Item 2"]
    assert all(p["reason"] for p in resp["products"])
    assert rec_route.calls == [{"limit": 6, "session_intent": {"top_category": "dresses"}}]
    assert resp["rerank_version"] == "test"


async def test_recommendation_top_k_above_ten(rec_route):
    resp = await route.search_products(route.SearchRequest(query="suggest dresses", top_k=25))
    assert resp["count"] == 25


# ---- H-3 -----------------------------------------------------------------

async def test_copilot_uses_active_reranker(monkeypatch):
    import ai.copilot as copilot_module

    rr = RecordingReranker()
    monkeypatch.setattr(route, "active_reranker", lambda: rr)

    async def fake_search(query, top_k=10):
        return [{"product": {"id": "1", "name": "Blazer", "category": "Jackets"}}]

    monkeypatch.setattr(copilot_module, "semantic_search", fake_search)
    out = await copilot_module.ShoppingCopilot().chat("navy blazer")
    assert rr.calls and rr.calls[0]["limit"] == 5
    assert "Blazer" in str(out)


# ---- H-5 -----------------------------------------------------------------

RATES = {"base": "USD", "rates": {"USD": 1.0, "INR": 83.0, "EUR": 0.9, "GBP": 0.8},
         "date": "2026-12-08", "fetched_at": "x"}


async def test_rates_cached_within_ttl(monkeypatch):
    from services.exchange_rate_service import ExchangeRateService

    calls = []

    async def fetch(self):
        calls.append(1)
        return dict(RATES)

    monkeypatch.setattr(ExchangeRateService, "_fetch_rates", fetch)
    a = await ExchangeRateService().get_rates()
    b = await ExchangeRateService().get_rates()
    assert a == b == RATES
    assert len(calls) == 1


async def test_stale_rates_used_when_provider_fails(monkeypatch):
    import services.exchange_rate_service as ers
    from services.exchange_rate_service import ExchangeRateService

    now = [1000.0]
    monkeypatch.setattr(ers.time, "monotonic", lambda: now[0])
    state = {"fail": False}

    async def fetch(self):
        if state["fail"]:
            raise RuntimeError("down")
        return dict(RATES)

    monkeypatch.setattr(ExchangeRateService, "_fetch_rates", fetch)
    await ExchangeRateService().get_rates()

    state["fail"] = True
    now[0] += 2 * 3600  # past the TTL, within the stale window
    stale = await ExchangeRateService().get_rates()
    assert stale["stale"] is True and stale["rates"] == RATES["rates"]

    now[0] += 24 * 3600  # too old: fail as before
    with pytest.raises(RuntimeError):
        await ExchangeRateService().get_rates()


# ---- H-6 -----------------------------------------------------------------

def test_stylist_candidates_are_bounded_and_keep_cheap_items():
    from routes.stylist import CHEAPEST_PER_CATEGORY, TOP_PER_CATEGORY, bound_candidates

    # Ranked by score; the cheapest items have the lowest scores.
    ranked = [{"id": str(i), "price": 1000 - i} for i in range(200)]
    kept = bound_candidates(ranked)
    assert len(kept) == TOP_PER_CATEGORY + CHEAPEST_PER_CATEGORY
    assert kept[:TOP_PER_CATEGORY] == ranked[:TOP_PER_CATEGORY]
    assert {p["id"] for p in kept[TOP_PER_CATEGORY:]} == {str(i) for i in range(190, 200)}
    assert bound_candidates(ranked[:5]) == ranked[:5]


# ---- live run 2026-12-09: budgets written in words -------------------------

@pytest.mark.parametrize("query, expected", [
    ("I need a warm jacket under 100 dollars", ("USD", 100.0)),
    ("shoes for 2,000 rupees", ("INR", 2000.0)),
    ("bag within 50 euros", ("EUR", 50.0)),
    ("shirts under $200", ("USD", 200.0)),
    ("₹1500 kurta", ("INR", 1500.0)),
])
def test_budget_amounts_with_currency_words(query, expected):
    from services.budget_service import BudgetService

    parsed = BudgetService.__new__(BudgetService).parse_budget(query)
    assert (parsed["currency"], parsed["max_price"]) == expected


def test_budget_words_are_removed_from_product_query():
    from services.budget_service import BudgetService

    svc = BudgetService.__new__(BudgetService)
    assert svc.extract_product_query("warm jacket under 100 dollars") == "warm jacket"
    assert svc.extract_product_query("no budget here") == "no budget here"
    assert svc.parse_budget("size 42 shoes") is None


def test_stylist_first_look_explains_cheapest_outfit():
    """Live run 2026-12-09: a $400 budget gave 'No additional outfit' with no reason."""
    from routes.stylist import no_outfit_summary

    cands = {"tops": [{"price": 79}], "trousers": [{"price": 135}], "footwear": [{"price": 295}, {"price": 490}]}
    assert "$509.00" in no_outfit_summary(cands, ["tops", "trousers", "footwear"])
    assert "trousers" in no_outfit_summary({**cands, "trousers": []}, ["tops", "trousers", "footwear"])
