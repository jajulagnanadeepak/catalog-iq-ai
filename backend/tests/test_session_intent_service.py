"""WS-E3.24: unit tests for SessionIntentService (current behaviour).

A local fake database replaces MongoDB: get_database is monkeypatched, so
nothing connects. Aggregation results are fixed test data.
"""

from datetime import timezone

import pytest

import services.session_intent_service as sis_mod
from services.session_intent_service import SessionIntentService


class FakeCursor:
    def __init__(self, results):
        self._results = results

    async def to_list(self, length=None):
        return list(self._results)


class FakeCollection:
    def __init__(self, aggregate_results=()):
        self.aggregate_results = list(aggregate_results)
        self.inserted = []
        self.pipelines = []
        self.indexes = []

    async def insert_one(self, doc):
        self.inserted.append(doc)

    def aggregate(self, pipeline):
        self.pipelines.append(pipeline)
        return FakeCursor(self.aggregate_results)

    async def create_index(self, keys, **kwargs):
        self.indexes.append((keys, kwargs))


@pytest.fixture
def use_collection(monkeypatch):
    def install(aggregate_results=()):
        collection = FakeCollection(aggregate_results)
        monkeypatch.setattr(sis_mod, "get_database", lambda: {"session_events": collection})
        return collection

    return install


async def test_unsupported_event_is_rejected_without_insert(use_collection):
    collection = use_collection()

    with pytest.raises(ValueError, match="Unsupported event type"):
        await SessionIntentService().record_event("s1", "share")

    assert collection.inserted == []


async def test_record_event_normalizes_and_records(use_collection):
    collection = use_collection([{"_id": "outerwear", "score": 8, "event_count": 1}])
    service = SessionIntentService()

    result = await service.record_event("s1", " CART ", category=" Outerwear ", product_id="p-001")

    assert len(collection.inserted) == 1
    event = collection.inserted[0]
    assert {k: event[k] for k in ("session_id", "event_type", "score", "category", "product_id")} == {
        "session_id": "s1",
        "event_type": "cart",
        "score": 8,
        "category": "outerwear",
        "product_id": "p-001",
    }
    assert event["created_at"].tzinfo == timezone.utc
    # It returns the refreshed session intent.
    assert result["primary_category"] == "outerwear"
    assert result["event_count"] == 1


async def test_aggregation_pipeline(use_collection):
    collection = use_collection()

    await SessionIntentService().get_session_intent("s1")

    assert collection.pipelines == [[
        {"$match": {"session_id": "s1"}},
        {"$group": {
            "_id": "$category",
            "score": {"$sum": "$score"},
            "event_count": {"$sum": 1},
        }},
    ]]


async def test_aggregation_scores_and_confidence(use_collection):
    use_collection([
        {"_id": "outerwear", "score": 16, "event_count": 2},
        {"_id": "tops", "score": 5, "event_count": 1},
        # Events without a category count towards the total only.
        {"_id": None, "score": 4, "event_count": 2},
    ])

    result = await SessionIntentService().get_session_intent("s1")

    assert result == {
        "session_id": "s1",
        "total_intent_score": 25.0,
        "primary_category": "outerwear",
        "primary_category_score": 16.0,
        "confidence": 0.64,
        "category_scores": {"outerwear": 16.0, "tops": 5.0},
        "event_count": 5,
    }


async def test_single_category_confidence_is_capped(use_collection):
    use_collection([{"_id": "tops", "score": 10, "event_count": 1}])

    result = await SessionIntentService().get_session_intent("s1")

    assert result["confidence"] == 0.99  # 10/10 would be 1.0


async def test_empty_session(use_collection):
    use_collection([])

    result = await SessionIntentService().get_session_intent("s1")

    assert result == {
        "session_id": "s1",
        "total_intent_score": 0.0,
        "primary_category": None,
        "primary_category_score": 0.0,
        "confidence": 0.0,
        "category_scores": {},
        "event_count": 0,
    }


async def test_ensure_indexes_includes_30_day_ttl(use_collection):
    collection = use_collection()

    await SessionIntentService()._ensure_indexes()

    assert collection.indexes == [
        ("session_id", {"name": "session_id_idx"}),
        ([("session_id", 1), ("created_at", -1)], {"name": "session_created_at_idx"}),
        ("created_at", {"expireAfterSeconds": 30 * 24 * 60 * 60, "name": "session_events_ttl_30_days"}),
    ]
