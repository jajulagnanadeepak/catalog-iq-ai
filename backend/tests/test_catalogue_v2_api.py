"""Catalogue v2: product filters, facets/suggestions and cart variants."""

import pytest
from mongomock_motor import AsyncMongoMockClient

from services.commerce_service import CommerceError, CommerceService, _normalise_lines
from services.product_service import build_query, sort_spec


def test_build_query_escapes_text_and_ignores_unknown_gender():
    q = build_query(q="a.*b $where", gender="robots")
    patterns = [c["$or"][0]["name"]["$regex"] for c in q["$and"]]
    assert patterns == [r"a\.\*b", r"\$where"]  # regex metacharacters escaped
    assert "gender" not in str(q)


def test_build_query_gender_includes_unisex_and_combines_filters():
    q = build_query(gender="women", brands=["Kiln", "Marlow"], size="M", in_stock=True,
                    on_sale=True, department="clothing", min_price=10)
    clauses = q["$and"]
    assert {"category": {"$in": ["Outerwear", "Tops", "Dresses", "Trousers"]}} in clauses
    assert {"gender": {"$in": ["women", "unisex"]}} in clauses
    assert {"sizes": "M"} in clauses
    assert {"in_stock": {"$ne": False}} in clauses
    assert {"price": {"$gte": 10}} in clauses
    assert any("$expr" in c for c in clauses)


def test_build_query_bounds_brand_list_and_words():
    q = build_query(brands=[f"b{i}" for i in range(50)], q=" ".join(["w"] * 30))
    brand_clause = next(c for c in q["$and"] if "$or" in c and "brand" in c["$or"][0])
    assert len(brand_clause["$or"]) == 20
    assert sum(1 for c in q["$and"] if "$or" in c and "name" in c["$or"][0]) == 8


def test_sorts():
    assert sort_spec("newest")[0] == ("created_at", -1)
    assert sort_spec("popular")[0] == ("reviews", -1)
    assert sort_spec(None)[0] == ("name", 1)


def test_normalise_lines_keeps_variants_apart_and_caps_per_product():
    lines = _normalise_lines([
        {"product_id": "p-1", "quantity": 1, "size": "M"},
        {"product_id": "p-1", "quantity": 2, "size": "M"},
        {"product_id": "p-1", "quantity": 1, "size": "L"},
    ])
    assert sorted((l.get("size"), l["quantity"]) for l in lines) == [("L", 1), ("M", 3)]
    with pytest.raises(CommerceError):
        _normalise_lines([{"product_id": "p-1", "quantity": 15, "size": "M"},
                          {"product_id": "p-1", "quantity": 15, "size": "L"}])


@pytest.fixture
def db():
    database = AsyncMongoMockClient()["test"]
    return database


async def _seed(db):
    await db["products"].insert_one({
        "_id": "p-1", "name": "Shirt", "brand": "Northline", "category": "Tops", "price": 50.0,
        "image": "https://img.test/1.jpg", "sizes": ["S", "M"], "colors": ["Blue"], "in_stock": True,
        "sku": "CIQ-1",
    })


async def test_cart_requires_a_valid_size_when_there_is_a_choice(db):
    await _seed(db)
    svc = CommerceService(db)
    with pytest.raises(CommerceError, match="Choose a size"):
        await svc.replace_cart("u1", [{"product_id": "p-1", "quantity": 1}])
    with pytest.raises(CommerceError, match="not available in size XL"):
        await svc.replace_cart("u1", [{"product_id": "p-1", "quantity": 1, "size": "XL"}])
    # A single colour needs no choice.
    cart = await svc.replace_cart("u1", [{"product_id": "p-1", "quantity": 1, "size": "M"}])
    assert cart["items"][0]["size"] == "M"


async def test_order_lines_record_variant_and_sku(db):
    await _seed(db)
    order = await CommerceService(db).place_order(
        "u1", "a@example.com", [{"product_id": "p-1", "quantity": 2, "size": "S", "color": "Blue"}]
    )
    line = order["items"][0]
    assert (line["size"], line["color"], line["sku"], line["line_total"]) == ("S", "Blue", "CIQ-1", 100.0)
