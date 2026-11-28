"""WS-E3.24: unit tests for IntentService (the /api/intent classifier).

Pins current behaviour, including its substring-matching quirks. Pure
in-memory checks: no I/O. (Separate from ai.intent_detector.IntentDetector.)
"""

from models.schemas import IntentPayload
from services.intent_service import IntentService


def classify(query):
    return IntentService().classify(IntentPayload(query=query))


def entities(result):
    return [(e.label, e.value) for e in result.entities]


def test_no_keyword_is_general_browse():
    result = classify("hello")
    assert (result.intent, result.confidence) == ("general_browse", 0.55)


def test_single_keyword_match():
    result = classify("compare")
    assert (result.intent, result.confidence) == ("comparison", 0.67)
    # Quirk: keywords match as substrings ("top" inside "laptop").
    result = classify("laptop")
    assert (result.intent, result.confidence) == ("category_browse", 0.67)


def test_tie_goes_to_rule_order():
    # "find" (product_discovery) and "jacket" (category_browse) score 1 each.
    result = classify("find a jacket")
    assert (result.intent, result.confidence) == ("product_discovery", 0.67)


def test_confidence_is_capped():
    result = classify("find show search need want")  # 5 hits: 0.55 + 0.60
    assert (result.intent, result.confidence) == ("product_discovery", 0.96)


def test_query_entity_is_first_and_lowercased():
    result = classify("Find A Jacket")
    assert entities(result)[0] == ("query", "find a jacket")


def test_category_entity_quirks():
    # Only the category words count, title-cased; "jacket" is not one of them.
    assert ("category", "Outerwear") in entities(classify("outerwear jacket"))
    assert not any(label == "category" for label, _ in entities(classify("find a jacket")))
    # First match in list order only.
    cats = [v for label, v in entities(classify("tops and trousers")) if label == "category"]
    assert cats == ["Tops"]


def test_budget_entity_quirks():
    # Quirk: the currency is ignored, and any number counts as a budget.
    assert ("budget", "under $2000") in entities(classify("shirts under ₹2000"))
    assert ("budget", "under $10") in entities(classify("size 10 shoes"))
