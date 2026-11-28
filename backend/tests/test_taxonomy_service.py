"""WS-E3.27a: direct unit tests for services.taxonomy_service (current behaviour).

Pure in-memory checks: no I/O. Substring-matching quirks are pinned, not fixed.
"""

import pytest

from services.taxonomy_service import TaxonomyService, taxonomy_service


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (" Outer Wear ", "outerwear"),
        ("outwear", "outerwear"),
        ("pants", "trousers"),
        ("shoe", "footwear"),
        ("knit", "knitwear"),
    ],
)
def test_normalize_category_aliases(raw, expected):
    assert TaxonomyService.normalize_category(raw) == expected


@pytest.mark.parametrize("raw", [None, ""])
def test_normalize_category_empty_returns_none(raw):
    assert TaxonomyService.normalize_category(raw) is None


def test_normalize_category_unknown_passes_through_lowercased():
    assert TaxonomyService.normalize_category(" Dresses ") == "dresses"


def test_product_matches_category():
    assert taxonomy_service.product_matches_category({"product_type": "Trousers"}, "pants") is True
    assert taxonomy_service.product_matches_category({"name": "Canvas Tote"}, "footwear") is False


def test_product_matches_category_unknown_or_missing_category():
    product = {"name": "Summer Dress"}
    assert taxonomy_service.product_matches_category(product, "dresses") is False
    assert taxonomy_service.product_matches_category(product, None) is False


def test_substring_and_overlap_quirks():
    # Keywords match as substrings: "top" inside "laptop".
    assert taxonomy_service.product_matches_category({"name": "Laptop Sleeve"}, "tops") is True
    # "cardigan" is a keyword of both outerwear and knitwear.
    cardigan = {"name": "Wool Cardigan"}
    assert taxonomy_service.product_matches_category(cardigan, "outerwear") is True
    assert taxonomy_service.product_matches_category(cardigan, "knitwear") is True


def test_category_match_score_field_weights():
    assert taxonomy_service.category_match_score({"name": "Denim Jacket"}, "outerwear") == 0.4
    assert taxonomy_service.category_match_score(
        {"name": "Denim Jacket", "product_type": "Jacket"}, "outerwear"
    ) == 0.7
    every_field = {
        "name": "Jacket", "product_type": "Jacket", "category": "Jacket",
        "department": "Coats", "section": "Coats", "garment_group": "Jackets",
        "description": "A warm coat",
    }
    assert taxonomy_service.category_match_score(every_field, "outerwear") == 1.0


def test_category_match_score_unknown_or_missing_category_is_zero():
    product = {"name": "Denim Jacket"}
    assert taxonomy_service.category_match_score(product, "dresses") == 0.0
    assert taxonomy_service.category_match_score(product, None) == 0.0
