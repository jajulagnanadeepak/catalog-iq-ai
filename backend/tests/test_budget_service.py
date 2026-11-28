"""WS-E3.21b: unit tests for BudgetService (current behaviour, quirks included).

The product and exchange-rate services are replaced on the instance by local
fakes, so nothing connects to MongoDB or calls the exchange-rate API.
"""

import copy

import pytest

from services.budget_service import BudgetService

RATES = {
    "base": "USD",
    "rates": {"USD": 1.0, "INR": 83.0, "EUR": 0.9, "GBP": 0.8},
    "date": "2026-01-01",
}

PRODUCTS = [
    {
        "name": "Oxford Shirt", "category": "Shirts", "brand": "Mercer",
        "tags": ["shirt"], "description": "Cotton.", "price": 40.0,
        "original_price": 60.0, "rating": 4.5, "reviews": 100,
    },
    {
        "name": "Linen Shirt", "category": "Shirts", "brand": "Mercer",
        "tags": [], "description": "Linen.", "price": 80.0,
        "original_price": None, "rating": 4.0, "reviews": 50,
    },
    {
        "name": "Denim Jeans", "category": "Trousers", "brand": "Mercer",
        "tags": ["denim"], "description": "Blue.", "price": 30.0,
        "original_price": None, "rating": 4.8, "reviews": 80,
    },
]


class FakeExchangeRateService:
    def __init__(self, error=None):
        self.error = error
        self.calls = 0

    async def get_rates(self):
        self.calls += 1
        if self.error:
            raise self.error
        return copy.deepcopy(RATES)


class FakeProductService:
    def __init__(self, items):
        self.items = items
        self.calls = []

    async def list_products(self, **kwargs):
        self.calls.append(kwargs)
        return {"items": copy.deepcopy(self.items)}


def make_service(items=PRODUCTS, fx_error=None):
    service = BudgetService()
    service.product_service = FakeProductService(items)
    service.exchange_rate_service = FakeExchangeRateService(fx_error)
    return service


# ---------------------------------------------------------------------------
# Pure helpers
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("shirts under $200", {"currency": "USD", "max_price": 200.0}),
        ("shirts under ₹2,000", {"currency": "INR", "max_price": 2000.0}),
        ("shoes below €99.50", {"currency": "EUR", "max_price": 99.5}),
        ("bags under £150", {"currency": "GBP", "max_price": 150.0}),
        ("jeans under usd 80", {"currency": "USD", "max_price": 80.0}),
        # Quirk: priority follows the pattern list (INR first), not text order.
        ("jeans under $50 or ₹4000", {"currency": "INR", "max_price": 4000.0}),
        # Quirk: no currency means no parsed budget (IntentDetector still
        # classifies this as budget_search).
        ("shirts under 200", None),
    ],
)
def test_parse_budget(query, expected):
    assert BudgetService().parse_budget(query) == expected


@pytest.mark.parametrize(
    ("query", "expected"),
    [
        ("shirts under $200", "shirts"),
        ("Trousers under ₹15000", "trousers"),
        ("black shoes €99", "black shoes"),
    ],
)
def test_extract_product_query(query, expected):
    assert BudgetService().extract_product_query(query) == expected


def test_normalize_search_terms_expands_aliases_and_keeps_filler_words():
    terms = BudgetService().normalize_search_terms("shirts for a party")
    # Aliases expand; 1-character tokens are dropped. Quirk: filler words such
    # as "for" stay, and matching is OR, so they widen the filter.
    assert terms == ["shirt", "shirts", "for", "party"]


def test_product_matches_query_uses_whole_words():
    service = BudgetService()
    terms = ["shirt", "shirts"]
    assert service.product_matches_query({"name": "Oxford Shirt"}, terms) is True
    assert service.product_matches_query({"name": "Grey Sweatshirt"}, terms) is False


def test_product_matches_query_with_no_terms_matches_everything():
    assert BudgetService().product_matches_query({"name": "Anything"}, []) is True


def test_rank_products_weights_and_zero_budget():
    service = BudgetService()
    a = {"name": "Black Shirt", "rating": 5, "reviews": 100, "price": 50}
    b = {"name": "Blue Jeans", "rating": 4, "reviews": 50, "price": 100}

    ranked = service.rank_products([b, a], ["shirt", "shirts"], max_price=200)

    # 45% relevance + 25% rating + 15% popularity + 15% budget fit.
    assert [p["name"] for p in ranked] == ["Black Shirt", "Blue Jeans"]
    assert a["recommendation_score"] == pytest.approx(0.7375)
    assert b["recommendation_score"] == pytest.approx(0.35)

    # max_price <= 0: the budget-fit part is 0.
    c = {"name": "C", "rating": 5, "reviews": 10, "price": 10}
    service.rank_products([c], [], max_price=0)
    assert c["recommendation_score"] == pytest.approx(0.4)


# ---------------------------------------------------------------------------
# BudgetService.search
# ---------------------------------------------------------------------------

async def test_search_without_parsed_budget_calls_nothing():
    service = make_service()

    result = await service.search("shirts under 200")

    assert result["success"] is False
    assert "couldn't determine the budget" in result["message"]
    assert result["items"] == []
    assert service.exchange_rate_service.calls == 0
    assert service.product_service.calls == []


async def test_search_usd_budget():
    service = make_service()

    result = await service.search("shirts under $200")

    assert service.exchange_rate_service.calls == 1
    # Quirk: at most the 100 cheapest in-budget products are considered.
    assert service.product_service.calls == [
        {"page": 1, "page_size": 100, "max_price": 200.0, "sort": "price-asc"}
    ]
    assert result["success"] is True
    assert (result["currency"], result["catalog_currency"]) == ("USD", "USD")
    assert result["max_price"] == 200.0
    assert result["exchange_rate_date"] == "2026-01-01"
    assert result["query"] == "shirts"
    assert result["total"] == 2
    assert {p["name"] for p in result["items"]} == {"Oxford Shirt", "Linen Shirt"}
    prices = {p["name"]: p["price"] for p in result["items"]}
    assert prices == {"Oxford Shirt": 40.0, "Linen Shirt": 80.0}


async def test_search_inr_budget_is_converted_both_ways():
    service = make_service()

    result = await service.search("shirts under ₹8300")

    assert service.product_service.calls[0]["max_price"] == pytest.approx(100.0)
    assert result["currency"] == "INR"
    assert result["max_price"] == 8300.0
    by_name = {p["name"]: p for p in result["items"]}
    assert by_name["Oxford Shirt"]["price"] == 3320.0
    assert by_name["Oxford Shirt"]["original_price"] == 4980.0
    assert by_name["Linen Shirt"]["price"] == 6640.0
    assert by_name["Linen Shirt"]["original_price"] is None
    assert all(p["currency"] == "INR" and p["catalog_currency"] == "USD"
               for p in result["items"])


@pytest.mark.parametrize(
    ("query", "currency", "rate"),
    [
        ("shirts under €90", "EUR", 0.9),
        ("shirts under £80", "GBP", 0.8),
    ],
)
async def test_search_eur_and_gbp_conversion(query, currency, rate):
    service = make_service()

    result = await service.search(query)

    assert service.product_service.calls[0]["max_price"] == pytest.approx(100.0)
    assert result["currency"] == currency
    prices = {p["name"]: p["price"] for p in result["items"]}
    assert prices == {
        "Oxford Shirt": round(40.0 * rate, 2),
        "Linen Shirt": round(80.0 * rate, 2),
    }


async def test_search_page_size_truncates_results():
    service = make_service()

    result = await service.search("shirts under $200", page_size=1)

    assert result["total"] == 1
    assert len(result["items"]) == 1
    # The candidate fetch itself is unchanged.
    assert service.product_service.calls[0]["page_size"] == 100


async def test_search_empty_catalogue():
    service = make_service(items=[])

    result = await service.search("shirts under $200")

    assert result["success"] is True
    assert result["total"] == 0
    assert result["items"] == []


async def test_search_fx_error_returns_failure_without_db_call():
    service = make_service(fx_error=RuntimeError("Unable to retrieve current exchange rates."))

    result = await service.search("shirts under $200")

    assert result == {
        "success": False,
        "message": "Unable to retrieve current exchange rates.",
        "currency": "USD",
        "items": [],
    }
    assert service.product_service.calls == []
