"""Migration 002 (store catalogue v2): plan, idempotency and safety."""

import asyncio

from database.catalogue_v2_data import EXISTING_UPDATES, NEW_PRODUCTS
from database.migrations import store_catalogue_002 as m


class FakeCollection:
    def __init__(self, docs=None):
        self.docs = {d["_id"]: dict(d) for d in (docs or [])}

    def find(self, query):
        docs = list(self.docs.values())

        class Cursor:
            async def to_list(self, length):
                return [dict(d) for d in docs]

        return Cursor()

    async def find_one(self, query):
        d = self.docs.get(query["_id"])
        return dict(d) if d else None

    async def insert_one(self, doc):
        assert doc["_id"] not in self.docs
        self.docs[doc["_id"]] = dict(doc)

    async def update_one(self, query, update, upsert=False):
        pid = query["_id"]
        if "$setOnInsert" in update:
            if pid not in self.docs:
                self.docs[pid] = dict(update["$setOnInsert"])
            return
        self.docs[pid].update(update["$set"])

    async def count_documents(self, query):
        return len(self.docs)


def seed_docs():
    return [
        {"_id": pid, "name": f"Old {pid}", "brand": "Real Brand Co", "category": "Tops",
         "price": 50.0, "image": f"https://img.test/{pid}.jpg", "rating": 4.5, "reviews": 3}
        for pid in EXISTING_UPDATES
    ]


def run(db, apply):
    lines = []
    asyncio.run(m.run(db, apply, out=lines.append))
    return lines


def test_dry_run_writes_nothing():
    db = {"products": FakeCollection(seed_docs()), "products_backup_002": FakeCollection()}
    before = {k: dict(v) for k, v in db["products"].docs.items()}
    lines = run(db, apply=False)
    assert db["products"].docs == before
    assert db["products_backup_002"].docs == {}
    assert any("Dry run" in line for line in lines)


def test_apply_inserts_new_products_and_backs_up_changed_ones():
    db = {"products": FakeCollection(seed_docs()), "products_backup_002": FakeCollection()}
    run(db, apply=True)
    products = db["products"].docs
    assert len(products) == len({*EXISTING_UPDATES, *(p["_id"] for p in NEW_PRODUCTS)})
    # Every changed original was backed up first, unchanged.
    assert set(db["products_backup_002"].docs) == set(EXISTING_UPDATES)
    assert db["products_backup_002"].docs["p-001"]["brand"] == "Real Brand Co"
    for doc in products.values():
        assert doc["demo"] is True
        assert doc["sku"].startswith("CIQ-")
        assert doc["images"] and doc["gender"] in {"men", "women", "unisex"}
        assert doc["brand"] != "Real Brand Co"


def test_apply_is_idempotent():
    db = {"products": FakeCollection(seed_docs()), "products_backup_002": FakeCollection()}
    run(db, apply=True)
    after_first = {k: dict(v) for k, v in db["products"].docs.items()}
    inserts, updates = m.planned_changes(db["products"].docs)
    assert inserts == [] and updates == {}
    run(db, apply=True)
    assert db["products"].docs == after_first


def test_never_overwrites_an_existing_new_id():
    taken = {"_id": "p-101", "name": "Owner's own product", "price": 1.0, "image": "x", "category": "Tops"}
    db = {"products": FakeCollection([taken]), "products_backup_002": FakeCollection()}
    run(db, apply=True)
    assert db["products"].docs["p-101"]["name"] == "Owner's own product"


def test_new_products_are_honest_demo_data():
    for p in NEW_PRODUCTS:
        assert p["price"] > 0
        assert p.get("original_price") is None or p["original_price"] > p["price"]
        # No invented ratings or reviews on the new products.
        assert "rating" not in p and "reviews" not in p
        assert p["image"].startswith("https://") and p["images"][0] == p["image"]
        assert p["category"] in {"Outerwear", "Tops", "Dresses", "Trousers", "Footwear", "Bags", "Accessories"}


def test_refuses_production(monkeypatch, capsys):
    from config import settings

    monkeypatch.setattr(settings, "app_env", "production")
    assert m.main([]) == m.EXIT_REFUSED
    assert "Refused" in capsys.readouterr().out
