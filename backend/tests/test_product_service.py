"""WS-E3.21a: unit tests for ProductService.list_products (current behaviour).

A local recording fake replaces the MongoDB collection: get_database is
monkeypatched, so nothing connects to MongoDB. All documents are built here.
"""

import pytest
from pydantic import ValidationError

import services.product_service as product_service_mod
from services.product_service import ProductService


class RecordingCursor:
    def __init__(self, docs):
        self._docs = docs
        self.sort_args = None
        self.skip_value = None
        self.limit_value = None
        self.to_list_length = None

    def sort(self, field, direction):
        self.sort_args = (field, direction)
        return self

    def skip(self, value):
        self.skip_value = value
        return self

    def limit(self, value):
        self.limit_value = value
        return self

    async def to_list(self, length=None):
        self.to_list_length = length
        return [dict(d) for d in self._docs][:length]


class RecordingCollection:
    def __init__(self, docs, total=None):
        self.docs = docs
        self.total = len(docs) if total is None else total
        self.count_queries = []
        self.find_queries = []
        self.cursor = None

    async def count_documents(self, query):
        self.count_queries.append(query)
        return self.total

    def find(self, query):
        self.find_queries.append(query)
        self.cursor = RecordingCursor(self.docs)
        return self.cursor


def make_doc(i=1, **overrides):
    doc = {
        "_id": f"p-{i:03d}",
        "name": f"Product {i}",
        "brand": "Brand",
        "category": "Shirts",
        "price": 10.0 * i,
        "rating": 4.0,
        "reviews": 10,
        "image": "https://example.test/img.jpg",
        "description": "A product.",
    }
    doc.update(overrides)
    return doc


@pytest.fixture
def use_collection(monkeypatch):
    def install(docs, total=None):
        collection = RecordingCollection(docs, total)
        monkeypatch.setattr(
            product_service_mod, "get_database", lambda: {"products": collection}
        )
        return collection

    return install


async def test_defaults_query_sort_and_pagination(use_collection):
    collection = use_collection([make_doc(1)])

    result = await ProductService().list_products()

    assert collection.count_queries == [{}]
    assert collection.find_queries == [{}]
    cursor = collection.cursor
    assert cursor.sort_args == ("name", 1)
    assert (cursor.skip_value, cursor.limit_value, cursor.to_list_length) == (0, 8, 8)
    assert (result["page"], result["page_size"], result["total"]) == (1, 8, 1)


async def test_max_price_filter(use_collection):
    collection = use_collection([])

    await ProductService().list_products(max_price=200)

    assert collection.count_queries == [{"price": {"$lte": 200}}]
    assert collection.find_queries == [{"price": {"$lte": 200}}]


async def test_min_and_max_price_are_combined(use_collection):
    collection = use_collection([])

    await ProductService().list_products(min_price=10, max_price=200)

    assert collection.find_queries == [{"price": {"$gte": 10, "$lte": 200}}]


async def test_category_filter_and_all_adds_no_filter(use_collection):
    collection = use_collection([])
    service = ProductService()

    await service.list_products(category="Outerwear")
    await service.list_products(category="All")
    await service.list_products(category="all")

    assert collection.find_queries == [{"category": "Outerwear"}, {}, {}]


async def test_min_rating_filter(use_collection):
    collection = use_collection([])

    await ProductService().list_products(min_rating=4)

    assert collection.find_queries == [{"rating": {"$gte": 4}}]


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("price-asc", ("price", 1)),
        ("price-desc", ("price", -1)),
        ("rating", ("rating", -1)),
        # Unknown values (e.g. "relevance") fall back to name ascending.
        ("relevance", ("name", 1)),
    ],
)
async def test_sort_options(use_collection, sort, expected):
    collection = use_collection([])

    await ProductService().list_products(sort=sort)

    assert collection.cursor.sort_args == expected


async def test_pagination_skip_and_limit(use_collection):
    collection = use_collection([])

    result = await ProductService().list_products(page=3, page_size=5)

    cursor = collection.cursor
    assert (cursor.skip_value, cursor.limit_value, cursor.to_list_length) == (10, 5, 5)
    assert (result["page"], result["page_size"]) == (3, 5)
    # page < 1 / page_size < 1 are rejected by the API (ge=1) and not tested here.


async def test_total_comes_from_count_documents(use_collection):
    use_collection([make_doc(1), make_doc(2)], total=42)

    result = await ProductService().list_products(page_size=2)

    assert result["total"] == 42
    assert len(result["items"]) == 2


async def test_empty_results(use_collection):
    use_collection([])

    result = await ProductService().list_products(max_price=1)

    assert result["items"] == []
    assert result["total"] == 0


async def test_document_mapping(use_collection):
    use_collection([make_doc(1)])

    result = await ProductService().list_products()

    item = result["items"][0]
    assert item["id"] == "p-001"
    assert "_id" not in item
    assert item["currency"] == "USD"  # Product model default
    assert item["in_stock"] is True
    assert (item["colors"], item["sizes"], item["tags"]) == ([], [], [])
    assert item["price"] == 10.0


async def test_missing_required_product_field_raises(use_collection):
    doc = make_doc(1)
    del doc["price"]
    use_collection([doc])

    # Current behaviour: not handled here (the API would answer 500).
    with pytest.raises(ValidationError):
        await ProductService().list_products()
