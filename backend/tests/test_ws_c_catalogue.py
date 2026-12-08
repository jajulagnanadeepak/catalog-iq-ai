"""WS-C: canonical catalogue mapping, unified product lookup, migration 001."""

import copy

import httpx
import pytest

import main
import services.catalog as catalog_mod
from database.migrations import canonical_catalog_001 as mig
from services.catalog import CatalogDataError, CatalogService, from_reference, from_store

STORE = [
    {"_id": "p-001", "name": "Wool Coat", "brand": "Arket", "category": "Outerwear", "price": 289.0,
     "rating": 4.8, "reviews": 214, "image": "https://img/x.jpg", "colors": ["Camel"], "in_stock": True,
     "description": "Coat"},
    {"_id": "p-002", "name": "No Price Tee", "category": "Tops", "price": 0, "description": "x"},
]
REFERENCE = [
    {"_id": "0108775015", "article_id": "0108775015", "name": "Strap top", "product_type": "Vest top",
     "category": "Garment Upper body", "department": "Jersey Basic", "section": "Womens Everyday Basics",
     "colour": "Black", "description": "Jersey top with narrow shoulder straps."},
    {"_id": "0000000001", "name": "", "category": "x"},  # invalid: no name
]


class Cursor:
    def __init__(self, docs):
        self.docs = docs

    def __aiter__(self):
        self._it = iter(copy.deepcopy(self.docs))
        return self

    async def __anext__(self):
        try:
            return next(self._it)
        except StopIteration:
            raise StopAsyncIteration


class FakeCollection:
    def __init__(self, docs=()):
        self.docs = [copy.deepcopy(d) for d in docs]
        self.writes = 0
        self.indexes = []

    async def find_one(self, query):
        return next((copy.deepcopy(d) for d in self.docs if d["_id"] == query["_id"]), None)

    def find(self, query):
        return Cursor(self.docs)

    async def count_documents(self, query):
        return len(self.docs)

    async def bulk_write(self, ops, ordered=False):
        upserted = modified = 0
        for op in ops:
            self.writes += 1
            _id, doc = op._filter["_id"], op._doc["$set"]
            existing = next((d for d in self.docs if d["_id"] == _id), None)
            if existing is None:
                self.docs.append({"_id": _id, **doc})
                upserted += 1
            elif any(existing.get(k) != v for k, v in doc.items()):
                existing.update(doc)
                modified += 1
        return type("R", (), {"upserted_count": upserted, "modified_count": modified})()

    async def create_index(self, key, name=None):
        self.indexes.append(name)


def fake_db():
    return {"products": FakeCollection(STORE), "catalog_products": FakeCollection(REFERENCE),
            "catalog_items": FakeCollection()}


# ---- mapping ----------------------------------------------------------------

def test_store_product_maps_with_real_values():
    item = from_store(STORE[0])
    assert (item.id, item.source, item.purchasable, item.price, item.currency) == ("p-001", "store", True, 289.0, "USD")


def test_store_product_without_price_is_not_purchasable():
    item = from_store(STORE[1])
    assert item.price is None and item.currency is None and item.purchasable is False


def test_reference_article_invents_nothing():
    item = from_reference(REFERENCE[0])
    assert item.source == "hm_reference" and item.purchasable is False
    assert (item.price, item.rating, item.reviews, item.image, item.in_stock, item.brand) == (None,) * 6
    assert item.colors == ["Black"] and item.product_type == "Vest top"


def test_invalid_documents_raise():
    with pytest.raises(CatalogDataError):
        from_reference(REFERENCE[1])
    with pytest.raises(CatalogDataError):
        from_store({"_id": "p-9"})


# ---- unified lookup + route ---------------------------------------------------

async def test_lookup_store_then_reference_then_none():
    service = CatalogService(fake_db())
    assert (await service.get_item("p-001")).source == "store"
    assert (await service.get_item("0108775015")).source == "hm_reference"
    assert await service.get_item("nope") is None


@pytest.fixture
def client(monkeypatch):
    db = fake_db()
    monkeypatch.setattr(catalog_mod, "get_database", lambda: db)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app), base_url="http://t")


async def test_search_results_can_be_opened(client):
    """F-01 root cause: an H&M article id from search now has a detail page."""
    async with client:
        r = await client.get("/api/products/0108775015")
    assert r.status_code == 200
    body = r.json()
    assert body["name"] == "Strap top" and body["purchasable"] is False and body["price"] is None


async def test_unknown_id_is_404_and_overlong_id_is_422(client):
    async with client:
        assert (await client.get("/api/products/zzz")).status_code == 404
        assert (await client.get("/api/products/" + "x" * 200)).status_code == 422


# ---- migration 001 ------------------------------------------------------------

async def run(db, apply=False, confirm=None):
    lines = []
    code = await mig.run(db, "testdb", apply, confirm, out=lines.append)
    digest = next(line.split(": ")[1] for line in lines if line.startswith("report hash"))
    return code, digest, lines


async def test_dry_run_writes_nothing_and_reports():
    db = fake_db()
    code, digest, lines = await run(db)
    assert code == 0 and db["catalog_items"].docs == [] and db["catalog_items"].writes == 0
    report = lines[0]
    assert '"products": 2' in report and '"invalid"' in report and "0000000001" in report


async def test_apply_requires_matching_hash():
    db = fake_db()
    code, _, lines = await run(db, apply=True, confirm="wrong")
    assert code == 2 and db["catalog_items"].docs == []


async def test_apply_is_additive_and_idempotent():
    db = fake_db()
    _, digest, _ = await run(db)
    sources_before = copy.deepcopy((db["products"].docs, db["catalog_products"].docs))

    code, _, _ = await run(db, apply=True, confirm=digest)
    assert code == 0
    assert {d["_id"] for d in db["catalog_items"].docs} == {"p-001", "p-002", "0108775015"}
    assert (db["products"].docs, db["catalog_products"].docs) == sources_before
    assert {"source_idx", "category_idx", "purchasable_idx"} <= set(db["catalog_items"].indexes)

    snapshot = copy.deepcopy(db["catalog_items"].docs)
    _, digest2, _ = await run(db)
    assert digest2 == digest  # same data, same report
    await run(db, apply=True, confirm=digest)
    assert db["catalog_items"].docs == snapshot


async def test_hash_changes_when_source_data_changes():
    db = fake_db()
    _, before, _ = await run(db)
    db["catalog_products"].docs.append({"_id": "0999", "name": "New", "category": "x"})
    _, after, _ = await run(db)
    assert before != after
