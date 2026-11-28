"""WS-E3.28: direct tests for utils.product_response.shape_product_document.

The helper replaced four identical lines in the stylist, seasonal and budget
optimizer routes. These tests pin those exact rules, including explicit None
values. Pure in-memory checks: no I/O.
"""

import pytest

from utils.product_response import shape_product_document


def doc(**fields):
    base = {"_id": "p-1", "name": "Item", "price": 10.0}
    base.update(fields)
    return base


@pytest.mark.parametrize("currency", [None, "INR"])
def test_explicit_currency_is_preserved(currency):
    # Only a missing key gets the USD default; an explicit None is kept.
    assert shape_product_document(doc(currency=currency))["currency"] == currency


@pytest.mark.parametrize("in_stock", [False, None])
def test_explicit_in_stock_is_mirrored(in_stock):
    shaped = shape_product_document(doc(in_stock=in_stock))
    assert shaped["inStock"] is in_stock
    assert shaped["in_stock"] is in_stock  # snake_case field is kept


@pytest.mark.parametrize("original_price", [79.99, None])
def test_original_price_is_copied(original_price):
    shaped = shape_product_document(doc(original_price=original_price))
    assert shaped["originalPrice"] == original_price
    assert shaped["original_price"] == original_price


def test_integer_id_becomes_string_and_id_is_removed():
    shaped = shape_product_document(doc(_id=42))
    assert shaped["id"] == "42"
    assert "_id" not in shaped


def test_missing_fields_get_defaults_in_place():
    original = doc()
    shaped = shape_product_document(original)

    assert shaped is original  # the document is shaped in place and returned
    assert shaped == {
        "id": "p-1",
        "name": "Item",
        "price": 10.0,
        "currency": "USD",
        "inStock": True,
        "originalPrice": None,
    }
