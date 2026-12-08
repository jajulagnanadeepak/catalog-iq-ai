"""WS-E3.26c: route tests for POST /api/stylist (routes/stylist.py).

A small app holds only this router; get_db is overridden with a local fake with
a few deterministic products, so nothing connects to MongoDB. Assertions check
outfit constraints rather than internal scoring constants.
"""

import copy

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from dependencies import get_db
from routes import stylist

PLACEHOLDER_SUMMARY = (
    "No additional distinct complete outfit fits your budget using the available products."
)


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


def item(pid, category, price, rating=4.0, colors=()):
    return {
        "_id": pid, "name": pid, "category": category, "price": price,
        "rating": rating, "colors": list(colors), "tags": [], "description": "",
    }


@pytest.fixture
def api():
    def build(docs=()):
        collection = FakeCollection(list(docs))
        app = FastAPI()
        app.include_router(stylist.router, prefix="/api")
        app.dependency_overrides[get_db] = lambda: {"products": collection}
        return TestClient(app), collection

    return build


def look_ids(look):
    return {p["id"] for p in look["items"]}


def test_non_positive_budget_is_rejected(api):
    client, collection = api()

    assert client.post("/api/stylist", json={"budget": 0}).status_code == 422
    assert collection.queries == []


def test_query_filters_in_stock_and_budget(api):
    client, collection = api()

    client.post("/api/stylist", json={"budget": 300})

    assert collection.queries == [{"in_stock": {"$ne": False}, "price": {"$gt": 0, "$lte": 300}}]


def test_empty_catalogue_returns_single_no_match_look(api):
    client, _ = api([])

    looks = client.post("/api/stylist", json={"budget": 300}).json()

    assert looks == [{
        "id": "look-1",
        "title": "No matching products",
        "summary": "No in-stock products fit this budget. Try increasing it.",
        "items": [],
        "total": 0,
    }]


def test_complete_outfits_are_within_budget_with_response_shape(api):
    client, _ = api([
        item("t1", "Tops", 40), item("t2", "Tops", 45),
        item("r1", "Trousers", 60), item("f1", "Footwear", 70),
    ])

    looks = client.post("/api/stylist", json={"budget": 200}).json()

    assert len(looks) == 2
    for look in looks:
        assert sorted(p["category"] for p in look["items"]) == ["Footwear", "Tops", "Trousers"]
        assert look["total"] == pytest.approx(sum(p["price"] for p in look["items"]))
        assert look["total"] <= 200
        for p in look["items"]:
            assert "_id" not in p
            assert (p["currency"], p["inStock"], p["originalPrice"]) == ("USD", True, None)


def test_over_budget_combinations_are_excluded(api):
    client, _ = api([
        item("t_lux", "Tops", 150, rating=5),   # fits alone, but not with the others
        item("t_ok", "Tops", 40),
        item("r1", "Trousers", 60), item("f1", "Footwear", 70),
    ])

    looks = client.post("/api/stylist", json={"budget": 200}).json()

    assert all("t_lux" not in look_ids(look) for look in looks)
    assert look_ids(looks[0]) == {"t_ok", "r1", "f1"}


def test_two_distinct_outfits_with_titles(api):
    client, _ = api([
        item("t1", "Tops", 40), item("t2", "Tops", 45),
        item("r1", "Trousers", 60), item("f1", "Footwear", 70),
    ])

    looks = client.post(
        "/api/stylist", json={"budget": 300, "occasion": "Office", "style": "Classic"}
    ).json()

    assert [look["id"] for look in looks] == ["look-1", "look-2"]
    assert looks[0]["title"] == "Refined Office look"
    assert looks[1]["title"] == "Alternative Classic look"
    assert look_ids(looks[0]) != look_ids(looks[1])
    assert all(look["items"] for look in looks)


def test_single_combination_yields_placeholder_second_look(api):
    client, _ = api([item("t1", "Tops", 40), item("r1", "Trousers", 60), item("f1", "Footwear", 70)])

    looks = client.post("/api/stylist", json={"budget": 300}).json()

    assert look_ids(looks[0]) == {"t1", "r1", "f1"}
    assert looks[0]["total"] == 170
    assert looks[1]["items"] == []
    assert looks[1]["total"] == 0
    assert looks[1]["summary"] == PLACEHOLDER_SUMMARY


def test_missing_required_category_yields_two_placeholders(api):
    # Quirk: not the single "No matching products" look, because products exist.
    client, _ = api([item("t1", "Tops", 40), item("r1", "Trousers", 60)])

    looks = client.post("/api/stylist", json={"budget": 300}).json()

    assert len(looks) == 2
    assert all(look["items"] == [] for look in looks)
    # The first look says why (here: no footwear); the second keeps the placeholder.
    assert "footwear" in looks[0]["summary"]
    assert looks[1]["summary"] == PLACEHOLDER_SUMMARY


def test_avoid_bright_colours_excludes_red_top(api):
    catalogue = [
        item("t_red", "Tops", 40, rating=5, colors=["Red"]),
        item("t_navy", "Tops", 40, rating=3, colors=["Navy"]),
        item("r1", "Trousers", 60), item("f1", "Footwear", 70),
    ]
    client, _ = api(catalogue)

    without_notes = client.post("/api/stylist", json={"budget": 300}).json()
    with_notes = client.post(
        "/api/stylist", json={"budget": 300, "notes": "Please avoid bright colours"}
    ).json()

    assert "t_red" in look_ids(without_notes[0])  # control: it is chosen otherwise
    assert all("t_red" not in look_ids(look) for look in with_notes)
    assert "t_navy" in look_ids(with_notes[0])
