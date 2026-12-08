"""Migration 001: build the canonical ``catalog_items`` collection (WS-C C-2).

Additive only (PHASE1_PLAN.md conditions 1–4, 8–9):

* reads ``products`` and ``catalog_products``; **never writes to them**;
* writes only to the new ``catalog_items`` collection, with idempotent
  upserts keyed by ``_id`` (re-running changes nothing);
* ``--dry-run`` is the default: it maps every document, validates it and
  prints a report with a hash; nothing is written;
* ``--apply --confirm <hash>`` only runs if a fresh dry run of the *current*
  data produces that same hash (the data the owner reviewed);
* no prices, stock, images or ratings are invented: reference articles keep
  ``price: null`` and ``purchasable: false``;
* source counts are checked again after the write; a change aborts loudly.

Rollback: ``catalog_items`` is new and nothing reads it by default, so
``db.catalog_items.drop()`` restores the previous state exactly.

Usage (from backend/):
    python -m database.migrations.canonical_catalog_001            # dry run
    python -m database.migrations.canonical_catalog_001 --apply --confirm <hash>
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import sys
from dataclasses import asdict, dataclass, field

from services.catalog import (
    REFERENCE_COLLECTION,
    STORE_COLLECTION,
    CatalogDataError,
    from_reference,
    from_store,
)

TARGET_COLLECTION = "catalog_items"
BATCH_SIZE = 1000


@dataclass
class Report:
    database: str
    source_counts: dict = field(default_factory=dict)
    mapped: dict = field(default_factory=dict)
    invalid: dict = field(default_factory=dict)
    invalid_examples: list = field(default_factory=list)
    id_collisions: int = 0
    id_checksum: str = ""

    def digest(self) -> str:
        return hashlib.sha256(json.dumps(asdict(self), sort_keys=True).encode()).hexdigest()[:16]


async def plan(db, database_name: str):
    """Map every source document. Returns (report, items by id). Read-only."""
    report = Report(database=database_name)
    items: dict[str, dict] = {}
    ids = hashlib.sha256()

    for collection, mapper in ((STORE_COLLECTION, from_store), (REFERENCE_COLLECTION, from_reference)):
        report.source_counts[collection] = await db[collection].count_documents({})
        mapped = invalid = 0
        async for doc in db[collection].find({}):
            try:
                item = mapper(doc).model_dump()
            except (CatalogDataError, ValueError) as exc:
                invalid += 1
                if len(report.invalid_examples) < 10:
                    report.invalid_examples.append(f"{collection}:{doc.get('_id')}: {exc}")
                continue
            if item["id"] in items:
                # Store products win over reference articles with the same id.
                report.id_collisions += 1
                continue
            items[item["id"]] = item
            mapped += 1
        report.mapped[collection] = mapped
        report.invalid[collection] = invalid

    for item_id in sorted(items):
        ids.update(item_id.encode())
    report.id_checksum = ids.hexdigest()[:16]
    return report, items


async def apply(db, items: dict[str, dict], source_counts: dict) -> int:
    from pymongo import UpdateOne

    target = db[TARGET_COLLECTION]
    ops = [UpdateOne({"_id": i}, {"$set": {k: v for k, v in doc.items() if k != "id"}}, upsert=True)
           for i, doc in items.items()]
    written = 0
    for start in range(0, len(ops), BATCH_SIZE):
        result = await target.bulk_write(ops[start:start + BATCH_SIZE], ordered=False)
        written += result.upserted_count + result.modified_count
    await target.create_index("source", name="source_idx")
    await target.create_index("category", name="category_idx")
    await target.create_index("purchasable", name="purchasable_idx")

    for collection, before in source_counts.items():
        after = await db[collection].count_documents({})
        if after != before:
            raise RuntimeError(f"{collection} changed during the migration ({before} -> {after})")
    return written


async def run(db, database_name: str, do_apply: bool, confirm: str | None, out=print) -> int:
    report, items = await plan(db, database_name)
    digest = report.digest()
    out(json.dumps(asdict(report), indent=2))
    out(f"report hash: {digest}")

    if not do_apply:
        out("Dry run: nothing was written. Re-run with --apply --confirm "
            f"{digest} after reviewing the report.")
        return 0
    if confirm != digest:
        out("Refusing to apply: --confirm does not match this dry-run report "
            "(the data changed or the hash is wrong). Nothing was written.")
        return 2
    written = await apply(db, items, report.source_counts)
    out(f"Applied: {written} catalog_items documents inserted or updated; sources unchanged.")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--apply", action="store_true", help="write catalog_items (default: dry run)")
    parser.add_argument("--confirm", help="report hash from the reviewed dry run")
    args = parser.parse_args(argv)

    from config import settings
    from database.connection import close_db, connect_db, get_database

    async def go():
        await connect_db()
        try:
            return await run(get_database(), settings.database_name, args.apply, args.confirm)
        finally:
            await close_db()

    return asyncio.run(go())


if __name__ == "__main__":
    sys.exit(main())
