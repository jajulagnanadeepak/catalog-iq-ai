"""Read-only catalogue profile (WS-C C-1).

Usage (from backend/):  python -m scripts.profile_catalog

Prints, per catalogue collection: document count, field coverage and
duplicate names, plus the configured DATABASE_NAME. Writes nothing.
"""

import asyncio
import json

FIELDS = {
    "products": ["name", "price", "category", "image", "rating", "in_stock", "brand"],
    "catalog_products": ["name", "category", "product_type", "colour", "description", "price", "image"],
}


async def profile(db, database_name: str) -> dict:
    out = {"database": database_name, "collections": {}}
    for name, fields in FIELDS.items():
        col = db[name]
        total = await col.count_documents({})
        coverage = {}
        for f in fields:
            have = await col.count_documents({f: {"$exists": True, "$nin": [None, ""]}})
            coverage[f] = round(have / total, 4) if total else 0.0
        dup_rows = await col.aggregate([
            {"$group": {"_id": "$name", "n": {"$sum": 1}}},
            {"$match": {"n": {"$gt": 1}}},
            {"$count": "names"},
        ]).to_list(length=1)
        out["collections"][name] = {
            "count": total,
            "field_coverage": coverage,
            "duplicate_names": dup_rows[0]["names"] if dup_rows else 0,
        }
    return out


async def main() -> None:
    from config import settings
    from database.connection import close_db, connect_db, get_database

    await connect_db()
    try:
        print(json.dumps(await profile(get_database(), settings.database_name), indent=2))
    finally:
        await close_db()


if __name__ == "__main__":
    asyncio.run(main())
