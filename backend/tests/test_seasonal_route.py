"""WS-E3.26d: route tests for GET /api/seasonal (routes/seasonal.py).

A small app holds only this router; get_db is overridden with a local fake, so
nothing connects to MongoDB. Ranking tests assert relative order, not scores.
"""

import copy

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from dependencies import get_db
from routes import seasonal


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


def product(pid, name, category, description="", rating=4.0):
    return {
        "_id": pid, "name": name, "category": category, "description": description,
        "price": 50.0, "rating": rating, "tags": [], "colors": [],
    }


@pytest.fixture
def api():
    def build(docs=()):
        collection = FakeCollection(list(docs))
        app = FastAPI()
        app.include_router(seasonal.router, prefix="/api")
        app.dependency_overrides[get_db] = lambda: {"products": collection}
        return TestClient(app), collection

    return build


def ids(body):
    return [p["id"] for p in body["items"]]


def test_missing_season_returns_422(api):
    client, _ = api()
    assert client.get("/api/seasonal").status_code == 422


@pytest.mark.parametrize("limit", [0, 51])
def test_limit_out_of_range_returns_422(api, limit):
    client, _ = api()
    assert client.get("/api/seasonal", params={"season": "winter", "limit": limit}).status_code == 422


def test_unknown_season_returns_200_without_db_call(api):
    # Quirk: 200 with a message rather than a 4xx.
    client, collection = api()

    response = client.get("/api/seasonal", params={"season": "monsoon"})

    assert response.status_code == 200
    assert response.json() == {
        "season": "monsoon",
        "headline": "Unsupported season. Choose Spring, Summer, Autumn, or Winter.",
        "items": [],
    }
    assert collection.queries == []


def test_season_is_normalized(api):
    client, _ = api()

    body = client.get("/api/seasonal", params={"season": " WINTER "}).json()

    assert body["season"] == "Winter"
    assert body["headline"] == seasonal.SEASON_RULES["winter"]["headline"]


def test_query_filters_in_stock_and_positive_price(api):
    client, collection = api()

    client.get("/api/seasonal", params={"season": "summer"})

    assert collection.queries == [{"in_stock": {"$ne": False}, "price": {"$gt": 0}}]


def test_seasonal_ranking(api):
    client, _ = api([
        product("swim", "Swim Shorts", "Swimwear", "Quick-dry swimwear"),
        product("coat", "Wool Overcoat", "Outerwear", "Warm winter overcoat"),
        product("jumper", "Wool Jumper", "Knitwear", "Chunky wool"),
        product("linen", "Linen Shirt", "Tops", "Lightweight breathable linen"),
    ])

    winter = ids(client.get("/api/seasonal", params={"season": "winter"}).json())
    summer = ids(client.get("/api/seasonal", params={"season": "summer"}).json())

    assert winter.index("coat") < winter.index("swim")
    assert summer.index("linen") < summer.index("jumper")


def test_limit_and_item_shape(api):
    client, _ = api([
        product("a", "Linen Shirt", "Tops"),
        product("b", "Cotton Tee", "Tops"),
        product("c", "Canvas Bag", "Bags"),
    ])

    items = client.get("/api/seasonal", params={"season": "spring", "limit": 2}).json()["items"]

    assert len(items) == 2
    for item in items:
        assert "_id" not in item
        assert item["id"] in {"a", "b", "c"}
        assert (item["currency"], item["inStock"], item["originalPrice"]) == ("USD", True, None)


# Regression (2026-12-11 live audit): a short-sleeve summer resort shirt
# ranked in the winter top 5 because winter only penalised swimwear.
def test_winter_ranks_summer_items_below_winter_items():
    from routes.seasonal import seasonal_score

    resort = {"name": "Hibiscus Print Camp Shirt", "category": "Tops", "rating": 4.9,
              "tags": ["shirt", "short sleeve", "summer", "resort"], "description": "Camp collar shirt."}
    flannel = {"name": "Plaid Flannel Shirt", "category": "Tops", "rating": 4.0,
               "tags": ["flannel", "autumn", "winter"], "description": "Brushed cotton flannel."}
    plain_tee = {"name": "Plain Tee", "category": "Tops", "rating": 4.0, "tags": [], "description": "Cotton tee."}
    assert seasonal_score(resort, "winter") < seasonal_score(plain_tee, "winter") < seasonal_score(flannel, "winter")


def test_down_is_matched_as_a_word_not_inside_button_down():
    from routes.seasonal import seasonal_score

    oxford = {"name": "Button-Down Oxford", "category": "Tops", "tags": [], "description": "Oxford shirt."}
    puffer = {"name": "Down Jacket", "category": "Outerwear", "tags": [], "description": "Insulated."}
    plain = {"name": "Oxford", "category": "Tops", "tags": [], "description": "Oxford shirt."}
    assert seasonal_score(oxford, "winter") == seasonal_score(plain, "winter")
    assert seasonal_score(puffer, "winter") > seasonal_score(plain, "winter")


def test_swim_still_matches_swimwear_in_summer():
    from routes.seasonal import seasonal_score

    trunks = {"name": "Swimwear Trunks", "category": "Shorts", "tags": [], "description": "Quick-dry."}
    plain = {"name": "Trunks", "category": "Shorts", "tags": [], "description": "Quick-dry."}
    assert seasonal_score(trunks, "summer") > seasonal_score(plain, "summer")
