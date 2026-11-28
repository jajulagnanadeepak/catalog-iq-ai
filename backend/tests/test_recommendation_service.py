"""WS-E3.27b: unit tests for RecommendationService.get_recommendations.

A local recording fake collection is passed in as the database, so nothing
connects to MongoDB. Assertions check filters, relative ranking and output
shape rather than exact internal scores.
"""

import copy

import pytest
from pydantic import ValidationError

from services.recommendation_service import RecommendationService


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs
        self.length = None

    async def to_list(self, length=None):
        self.length = length
        return copy.deepcopy(self._docs)


class FakeCollection:
    def __init__(self, docs):
        self.docs = docs
        self.queries = []
        self.cursor = None

    def find(self, query, *args):
        self.queries.append(query)
        self.cursor = FakeCursor(self.docs)
        return self.cursor


def doc(pid, name, category, price=50.0, rating=4.0, reviews=100, tags=(), description=""):
    return {
        "_id": pid, "name": name, "brand": "Brand", "category": category,
        "price": price, "rating": rating, "reviews": reviews,
        "image": "https://example.test/i.jpg", "description": description,
        "tags": list(tags),
    }


def make_service(docs=()):
    collection = FakeCollection(list(docs))
    return RecommendationService({"products": collection}), collection


def names(recommendations):
    return [r["product"]["name"] for r in recommendations]


async def test_query_filters():
    service, collection = make_service()

    await service.get_recommendations(max_price=100, category="Outerwear")
    await service.get_recommendations(category="all")

    assert collection.queries == [
        {"in_stock": True, "price": {"$lte": 100}, "category": "Outerwear"},
        {"in_stock": True},
    ]
    assert collection.cursor.length == 100


async def test_empty_catalogue_returns_empty_list():
    service, _ = make_service([])
    assert await service.get_recommendations(query="jacket") == []


async def test_category_word_in_query_excludes_other_categories():
    service, _ = make_service([
        doc("p1", "Oxford Shirt", "Tops"),
        doc("p2", "Field Jacket", "Outerwear"),
    ])

    assert names(await service.get_recommendations(query="jacket")) == ["Field Jacket"]


async def test_descriptive_terms_must_match():
    service, _ = make_service([
        doc("p1", "Oxford Shirt", "Tops", tags=["shirt", "cotton"]),
        doc("p2", "Linen Relaxed Shirt", "Tops", tags=["linen", "shirt"]),
    ])

    assert names(await service.get_recommendations(query="linen shirt")) == ["Linen Relaxed Shirt"]


async def test_name_match_outranks_description_match():
    service, _ = make_service([
        doc("p1", "Field Jacket", "Outerwear", description="Made with denim panels."),
        doc("p2", "Denim Jacket", "Outerwear"),
    ])

    assert names(await service.get_recommendations(query="denim")) == ["Denim Jacket", "Field Jacket"]


async def test_session_intent_boosts_matching_category():
    service, _ = make_service([
        doc("p1", "Oxford Shirt", "Tops"),
        doc("p2", "Wool Coat", "Outerwear"),
    ])

    result = await service.get_recommendations(
        session_intent={"primary_category": "outerwear", "confidence": 0.9}
    )

    assert names(result)[0] == "Wool Coat"
    assert "matches your current interest in outerwear" in result[0]["reason"]


async def test_non_numeric_intent_confidence_is_ignored():
    service, _ = make_service([
        doc("p1", "Oxford Shirt", "Tops"),
        doc("p2", "Wool Coat", "Outerwear"),
    ])

    result = await service.get_recommendations(
        session_intent={"primary_category": "outerwear", "confidence": "high"}
    )

    # Confidence falls back to 0: no boost, catalogue order kept, no interest reason.
    assert names(result) == ["Oxford Shirt", "Wool Coat"]
    assert all("current interest" not in r["reason"] for r in result)


async def test_budget_prefers_cheaper_equal_products():
    service, _ = make_service([
        doc("p1", "Shirt A", "Tops", price=80),
        doc("p2", "Shirt B", "Tops", price=20),
    ])

    assert names(await service.get_recommendations(max_price=100)) == ["Shirt B", "Shirt A"]


async def test_limit_and_minimum_of_one():
    service, _ = make_service([doc(f"p{i}", f"Shirt {i}", "Tops") for i in range(5)])

    assert len(await service.get_recommendations(limit=2)) == 2
    # Quirk: limit is applied as max(1, limit).
    assert len(await service.get_recommendations(limit=0)) == 1


async def test_output_shape_and_score_clamp():
    service, _ = make_service([
        doc("p-1", "Denim Jacket", "Outerwear", rating=5.0, reviews=500),
        doc("p-2", "Oxford Shirt", "Tops", rating=1.0, reviews=0),
    ])

    result = await service.get_recommendations(
        query="denim",
        session_intent={"primary_category": "outerwear", "confidence": 1.0},
    )

    assert [r["id"] for r in result] == ["r-0"]  # "denim" filters out the shirt
    top = result[0]
    assert set(top) == {"id", "title", "reason", "ranking_score", "product"}
    assert top["title"] == "Recommended for you"
    # A perfect match scores 1.0 internally; the reported score is capped.
    assert top["ranking_score"] == 0.95
    assert top["product"]["id"] == "p-1"
    assert "_id" not in top["product"]


async def test_reason_text_uses_display_budget_and_currency():
    service, _ = make_service([doc("p1", "Field Jacket", "Outerwear", price=50, rating=4.5)])

    result = await service.get_recommendations(
        query="jacket", max_price=100, display_budget=8300, display_currency="INR"
    )

    assert result[0]["reason"] == (
        "Recommended because it matches your search for 'jacket', "
        "fits the Outerwear category, stays within your ₹8,300.00 budget."
    )


async def test_malformed_product_document_raises():
    bad = doc("p1", "Shirt", "Tops")
    del bad["price"]
    service, _ = make_service([bad])

    # Current behaviour: not handled here (the API would answer 500).
    with pytest.raises(ValidationError):
        await service.get_recommendations()
