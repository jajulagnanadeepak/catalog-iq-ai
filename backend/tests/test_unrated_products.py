"""Regression: catalogue v2 products may have rating/reviews = None.

Before the fix, the copilot's budget path crashed with
"'>' not supported between NoneType and NoneType" (HTTP 500) and the
stylist/seasonal scorers raised on float(None).
"""

from routes.seasonal import seasonal_score
from routes.stylist import StylistPayload, product_score, score_product
from services.budget_service import BudgetService

UNRATED = {"_id": "p-101", "name": "Gingham Oxford Shirt", "category": "Tops", "price": 68.0,
           "rating": None, "reviews": None, "tags": ["shirt", "summer"], "description": "Cotton shirt"}
RATED = {**UNRATED, "_id": "p-002", "rating": 4.5, "reviews": 120}


def test_budget_ranking_handles_unrated_products():
    ranked = BudgetService().rank_products([UNRATED, dict(UNRATED, _id="p-102")], ["shirt"], 200.0)
    assert len(ranked) == 2


def test_budget_ranking_prefers_rated_product_without_crashing():
    ranked = BudgetService().rank_products([UNRATED, RATED], ["shirt"], 200.0)
    assert ranked[0]["_id"] == "p-002"


def test_stylist_and_seasonal_scoring_handle_unrated_products():
    payload = StylistPayload()
    assert isinstance(score_product(UNRATED, payload), int)
    assert product_score(UNRATED, payload)
    assert seasonal_score(UNRATED, "summer") >= 0


def test_recommendation_tokenizer_ignores_generic_shopping_words():
    from services.recommendation_service import RecommendationService

    tokens = RecommendationService._tokenize("minimal office wear clothes outfit")
    assert tokens == {"minimal", "office"}
