"""WS-E3.21a / WS-E3.23: unit tests for ProductService (current behaviour).

A local recording fake replaces the MongoDB collection: get_database is
monkeypatched, so nothing connects to MongoDB. All documents are built here.
Route tests call the app over ASGI without running its lifespan.
"""

import httpx
import pytest
from pydantic import ValidationError

import main
import services.catalog as catalog_mod
import services.product_service as product_service_mod
from models.product import Product
from services.product_service import visible, ProductService


class RecordingCursor:
    def __init__(self, docs):
        self._docs = docs
        self.sort_args = None
        self.skip_value = None
        self.limit_value = None
        self.to_list_length = None

    def sort(self, field, direction=None):
        # The service passes a compound sort list; the primary key is what
        # these tests pin.
        self.sort_args = tuple(field[0]) if isinstance(field, list) else (field, direction)
        self.sort_list = field if isinstance(field, list) else [(field, direction)]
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
        self.find_one_queries = []
        self.cursor = None

    async def find_one(self, query):
        self.find_one_queries.append(query)
        for doc in self.docs:
            if doc["_id"] == query.get("_id"):
                return dict(doc)
        return None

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
        db = {"products": collection, "catalog_products": RecordingCollection([], 0)}
        monkeypatch.setattr(product_service_mod, "get_database", lambda: db)
        # WS-C: the detail route reads through the unified CatalogService.
        monkeypatch.setattr(catalog_mod, "get_database", lambda: db)
        return collection

    return install


async def test_defaults_query_sort_and_pagination(use_collection):
    collection = use_collection([make_doc(1)])

    result = await ProductService().list_products()

    assert collection.count_queries == [visible({})]
    assert collection.find_queries == [visible({})]
    cursor = collection.cursor
    assert cursor.sort_args == ("name", 1)
    assert (cursor.skip_value, cursor.limit_value, cursor.to_list_length) == (0, 8, 8)
    assert (result["page"], result["page_size"], result["total"]) == (1, 8, 1)


async def test_max_price_filter(use_collection):
    collection = use_collection([])

    await ProductService().list_products(max_price=200)

    assert collection.count_queries == [visible({"price": {"$lte": 200}})]
    assert collection.find_queries == [visible({"price": {"$lte": 200}})]


async def test_min_and_max_price_are_combined(use_collection):
    collection = use_collection([])

    await ProductService().list_products(min_price=10, max_price=200)

    assert collection.find_queries == [visible({"price": {"$gte": 10, "$lte": 200}})]


async def test_category_filter_and_all_adds_no_filter(use_collection):
    collection = use_collection([])
    service = ProductService()

    await service.list_products(category="Outerwear")
    await service.list_products(category="All")
    await service.list_products(category="all")

    assert collection.find_queries == [visible({"category": "Outerwear"}), visible({}), visible({})]


async def test_min_rating_filter(use_collection):
    collection = use_collection([])

    await ProductService().list_products(min_rating=4)

    assert collection.find_queries == [visible({"rating": {"$gte": 4}})]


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


# ---------------------------------------------------------------------------
# get_product (WS-E3.23)
# ---------------------------------------------------------------------------

@pytest.fixture
def client():
    transport = httpx.ASGITransport(app=main.app)  # lifespan is not run
    return httpx.AsyncClient(transport=transport, base_url="http://test")


async def test_get_product_found(use_collection):
    collection = use_collection([make_doc(1), make_doc(2)])

    product = await ProductService().get_product("p-002")

    assert isinstance(product, Product)
    assert product.id == "p-002"
    # The string ID is used as-is (no ObjectId conversion).
    assert collection.find_one_queries == [{"_id": "p-002"}]


async def test_get_product_not_found(use_collection):
    use_collection([make_doc(1)])

    assert await ProductService().get_product("p-999") is None


async def test_get_product_route_returns_product(use_collection, client):
    use_collection([make_doc(1)])

    async with client:
        response = await client.get("/api/products/p-001")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == "p-001"
    assert body["name"] == "Product 1"


async def test_get_product_route_returns_404(use_collection, client):
    use_collection([])

    async with client:
        response = await client.get("/api/products/p-999")

    assert response.status_code == 404
    assert response.json() == {"detail": "Product not found"}
