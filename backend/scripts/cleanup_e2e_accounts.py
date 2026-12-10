"""Delete browser-E2E test accounts (pw-e2e-*@example.com) and what they own.

Never matches any other address. Used by the Playwright global teardown.
"""

import asyncio
import re

from database.connection import close_db, connect_db, get_database

PATTERN = re.compile(r"^pw-e2e-[a-z0-9]+@example\.com$")


async def main() -> None:
    await connect_db()
    db = get_database()
    users = await db["users"].find({"email": {"$regex": r"^pw-e2e-[a-z0-9]+@example\.com$"}}, {"email": 1}).to_list(1000)
    users = [u for u in users if PATTERN.match(u["email"])]
    ids = [str(u["_id"]) for u in users]
    counts = {}
    if ids:
        counts["orders"] = (await db["orders"].delete_many({"user_id": {"$in": ids}})).deleted_count
        counts["carts"] = (await db["carts"].delete_many({"$or": [{"_id": {"$in": ids}}, {"user_id": {"$in": ids}}]})).deleted_count
        counts["addresses"] = (await db["addresses"].delete_many({"user_id": {"$in": ids}})).deleted_count
        counts["events"] = (await db["session_events"].delete_many({"user_id": {"$in": ids}})).deleted_count
        counts["users"] = (await db["users"].delete_many({"_id": {"$in": [u["_id"] for u in users]}})).deleted_count
    print(f"[e2e] cleaned up {len(ids)} test account(s): {counts}")
    await close_db()


if __name__ == "__main__":
    asyncio.run(main())
