"""WS-E3.26a: route tests for POST /api/budget (api/v1/budget_optimizer.py).

A small app holds only this router; get_db is overridden with a local fake, so
nothing connects to MongoDB. The fake cannot evaluate the regex query, so it
returns every document; the route re-filters by category and price itself.
"""

import copy
import re

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.v1 import budget_optimizer
from dependencies import get_db


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    async def to_list(self, length=None):
        return copy.deepcopy(self._docs)


class FakeCollection:
    def __init__(self, docs):
        self.docs = docs
        self.queries = []

    def find(self, query, *args):
        self.queries.append(query)
        return FakeCursor(self.docs)


def product(pid, category, price, rating=4.0):
    return {"_id": pid, "name": pid, "category": category, "price": price, "rating": rating}


@pytest.fixture
def api():
    def build(docs=()):
        collection = FakeCollection(list(docs))
        app = FastAPI()
        app.include_router(budget_optimizer.router, prefix="/api")
        app.dependency_overrides[get_db] = lambda: {"products": collection}
        return TestClient(app), collection

    return build


def allocated_ids(body):
    return [a["product"]["id"] for a in body["allocations"]]


def test_non_positive_budget_is_rejected(api):
    client, collection = api()

    response = client.post("/api/budget", json={"budget": 0})

    assert response.status_code == 422
    assert collection.queries == []


def test_invalid_priority_is_rejected_before_db(api):
    client, collection = api()

    response = client.post("/api/budget", json={"budget": 100, "priority": "cheapest"})

    assert response.status_code == 400
    assert response.json() == {"detail": "Priority must be value, quality, or balanced."}
    assert collection.queries == []


def test_default_categories_and_query_filters(api):
    client, collection = api()

    assert client.post("/api/budget", json={"budget": 100}).status_code == 200
    assert client.post("/api/budget", json={"budget": 100, "categories": ["T-Shirts (Men)"]}).status_code == 200

    default_query, escaped_query = collection.queries
    patterns = default_query["category"]["$in"]
    assert [p.pattern for p in patterns] == ["^Tops$", "^Footwear$", "^Bags$"]
    assert all(p.flags & re.IGNORECASE for p in patterns)
    assert default_query["in_stock"] == {"$ne": False}

    (escaped,) = escaped_query["category"]["$in"]
    assert escaped.pattern == "^" + re.escape("T-Shirts (Men)") + "$"
    assert escaped.match("t-shirts (men)")
    assert not escaped.match("Long T-Shirts (Men)")


def test_categories_are_stripped_deduplicated_and_blanks_dropped(api):
    client, collection = api()

    client.post("/api/budget", json={"budget": 100, "categories": [" Tops ", "Tops", "", "  ", "Bags"]})

    assert [p.pattern for p in collection.queries[0]["category"]["$in"]] == ["^Tops$", "^Bags$"]


def test_pass_one_allocates_one_product_per_category_in_request_order(api):
    client, _ = api([product("t1", "Tops", 20), product("b1", "Bags", 30)])

    body = client.post(
        "/api/budget", json={"budget": 50, "categories": ["Bags", "Tops"], "priority": "value"}
    ).json()

    assert [a["category"] for a in body["allocations"]] == ["Bags", "Tops"]
    assert allocated_ids(body) == ["b1", "t1"]


def test_pass_two_spends_remaining_budget_without_exceeding_it(api):
    client, _ = api([product("t20", "Tops", 20), product("t30", "Tops", 30), product("t60", "Tops", 60)])

    body = client.post(
        "/api/budget", json={"budget": 100, "categories": ["Tops"], "priority": "value"}
    ).json()

    # Pass 1 takes t20; pass 2 adds t30; t60 would exceed the budget.
    assert allocated_ids(body) == ["t20", "t30"]
    assert body["spent"] == 50.0
    assert body["spent"] <= body["budget"]


def test_zero_priced_and_over_budget_products_are_excluded(api):
    client, _ = api([
        product("free", "Tops", 0, rating=5),
        product("pricey", "Tops", 80, rating=5),
        product("ok", "Tops", 40),
    ])

    body = client.post("/api/budget", json={"budget": 50, "categories": ["Tops"]}).json()

    assert allocated_ids(body) == ["ok"]


CANDIDATES = [
    product("mid", "Tops", 30, rating=3),
    product("best", "Tops", 35, rating=5),
    product("cheap", "Tops", 10, rating=1),
]


def test_value_priority_selects_cheapest(api):
    client, _ = api(CANDIDATES)

    body = client.post(
        "/api/budget", json={"budget": 35, "categories": ["Tops"], "priority": "value"}
    ).json()

    assert allocated_ids(body)[0] == "cheap"


def test_quality_priority_selects_highest_rated(api):
    client, _ = api(CANDIDATES)

    body = client.post(
        "/api/budget", json={"budget": 35, "categories": ["Tops"], "priority": "quality"}
    ).json()

    assert allocated_ids(body) == ["best"]


def test_balanced_priority_rounding_and_response_shape(api):
    client, _ = api([
        product("ratio", "Tops", 20.25, rating=4),    # 0.198 rating per unit price
        product("cheaper", "Tops", 15, rating=2),     # 0.133
        product("higher", "Tops", 30, rating=4.5),    # 0.150
        product("bag", "Bags", 10.10, rating=3),
    ])

    body = client.post(
        "/api/budget", json={"budget": 35, "categories": ["Tops", "Bags"], "priority": "balanced"}
    ).json()

    assert allocated_ids(body) == ["ratio", "bag"]
    assert set(body) == {"budget", "spent", "saved", "allocations"}
    assert body["budget"] == 35
    assert body["spent"] == pytest.approx(30.35)
    assert body["saved"] == pytest.approx(4.65)
    allocation = body["allocations"][0]
    assert set(allocation) == {"category", "amount", "product"}
    assert allocation["amount"] == 20.25
    item = allocation["product"]
    assert "_id" not in item
    assert (item["id"], item["currency"], item["inStock"], item["originalPrice"]) == ("ratio", "USD", True, None)
