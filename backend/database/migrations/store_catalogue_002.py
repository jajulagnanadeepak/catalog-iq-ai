"""Migration 002: expand and correct the demo store catalogue (WS-P2).

What it does to the ``products`` collection (demo store data only):

* inserts the new demo products in ``catalogue_v2_data.NEW_PRODUCTS`` whose
  ``_id`` is not present yet (existing documents are never overwritten by an
  insert);
* corrects the original 12 seed products (``EXISTING_UPDATES``): real-world
  brand names are replaced by fictional house brands and photos that showed a
  different item (for example a T-shirt on the overcoat) are fixed. Ids are
  kept, so carts and orders that reference them stay valid;
* adds the catalogue v2 fields to every store product that lacks them:
  ``sku``, ``images``, ``gender``, ``demo`` and ``created_at``.

Safety:

* dry run by default; ``--apply`` is required to write;
* refuses ``APP_ENV=production`` before connecting;
* before a document is changed for the first time, its current state is
  copied to ``products_backup_002``. Rollback: restore those documents with
  ``replace_one`` (see backend/README.md);
* idempotent: running ``--apply`` twice changes nothing the second time;
* never deletes documents and never touches users, carts, orders or the
  reference catalogue.

Usage (from backend/):
    python -m database.migrations.store_catalogue_002           # dry run
    python -m database.migrations.store_catalogue_002 --apply
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from datetime import datetime, timezone

from database.catalogue_v2_data import EXISTING_UPDATES, NEW_PRODUCTS

COLLECTION = "products"
BACKUP_COLLECTION = "products_backup_002"
EXIT_OK, EXIT_ERROR, EXIT_REFUSED = 0, 1, 2


def sku_for(product_id: str) -> str:
    return "CIQ-" + product_id.upper().replace("P-", "")


def planned_changes(existing: dict[str, dict]) -> tuple[list[dict], dict[str, dict]]:
    """Return (documents to insert, {id: fields to $set}) for the current data.

    Pure function so it can be tested without a database.
    """
    now = datetime.now(timezone.utc)
    new_by_id = {p["_id"]: p for p in NEW_PRODUCTS}
    inserts: list[dict] = []
    updates: dict[str, dict] = {}

    for pid, product in new_by_id.items():
        if pid in existing:
            continue
        inserts.append({**product, "sku": sku_for(pid), "demo": True, "created_at": now})

    for pid, doc in existing.items():
        fields: dict = {}
        if pid in EXISTING_UPDATES:
            change = EXISTING_UPDATES[pid]
            if change is None:
                change = {k: v for k, v in new_by_id[pid].items() if k != "_id"}
            fields.update(change)
        merged = {**doc, **fields}
        if not merged.get("sku"):
            fields["sku"] = sku_for(pid)
        if not merged.get("images") and merged.get("image"):
            fields["images"] = [merged["image"]]
        if not merged.get("gender"):
            fields["gender"] = "unisex"
        if merged.get("demo") is not True:
            fields["demo"] = True
        if not merged.get("created_at"):
            fields["created_at"] = now
        # Keep only real changes, so a second run is a no-op.
        fields = {k: v for k, v in fields.items() if doc.get(k) != v or k not in doc}
        if fields.get("created_at") and doc.get("created_at"):
            fields.pop("created_at")
        if fields:
            updates[pid] = fields
    return inserts, updates


async def run(db, do_apply: bool, out=print) -> int:
    coll = db[COLLECTION]
    docs = await coll.find({}).to_list(length=10_000)
    existing = {str(d["_id"]): d for d in docs}
    inserts, updates = planned_changes(existing)

    out(f"Store products now: {len(existing)}")
    out(f"Insert {len(inserts)} new demo products: {', '.join(p['_id'] for p in inserts) or '-'}")
    out(f"Update {len(updates)} existing products:")
    for pid, fields in sorted(updates.items()):
        out(f"  {pid}: {', '.join(sorted(fields))}")
    if not do_apply:
        out("Dry run: nothing written. Re-run with --apply to write.")
        return EXIT_OK

    backup = db[BACKUP_COLLECTION]
    for pid in updates:
        if await backup.find_one({"_id": pid}) is None:
            await backup.insert_one(existing[pid])
    for pid, fields in updates.items():
        await coll.update_one({"_id": pid}, {"$set": fields})
    for product in inserts:
        # Conditional insert: never overwrites a document created meanwhile.
        await coll.update_one({"_id": product["_id"]}, {"$setOnInsert": product}, upsert=True)
    total = await coll.count_documents({})
    out(f"Applied. Store products now: {total}. Backups in {BACKUP_COLLECTION}.")
    return EXIT_OK


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--apply", action="store_true", help="write the changes")
    args = parser.parse_args(argv)

    from config import settings

    if settings.app_env.strip().lower() == "production":
        print("Refused: APP_ENV=production. This migration writes demo data.")
        return EXIT_REFUSED

    async def go() -> int:
        from database.connection import close_db, connect_db, get_database

        await connect_db()
        try:
            return await run(get_database(), args.apply)
        finally:
            await close_db()

    try:
        return asyncio.run(go())
    except Exception as exc:  # noqa: BLE001 - report without leaking the URL
        print(f"Failed: {type(exc).__name__}")
        return EXIT_ERROR


if __name__ == "__main__":
    sys.exit(main())
