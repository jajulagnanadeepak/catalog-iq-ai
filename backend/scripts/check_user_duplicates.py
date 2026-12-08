"""Read-only report of duplicate users.email values (WS-B4 B4-2).

Usage (from backend/):  python -m scripts.check_user_duplicates
Prints each duplicated email with its account count and _ids. Changes nothing.
"""

import asyncio

from database.connection import close_db, connect_db, get_database
from services.user_indexes import find_duplicate_emails


async def main() -> int:
    await connect_db()
    try:
        users = get_database()["users"]
        duplicates = await find_duplicate_emails(users)
        if not duplicates:
            print("No duplicate emails found.")
            return 0
        for dup in duplicates:
            ids = [str(d["_id"]) async for d in users.find({"email": dup["email"]}, {"_id": 1})]
            print(f"{dup['email']}: {dup['count']} accounts -> {', '.join(ids)}")
        return 1
    finally:
        await close_db()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
