"""Grant or revoke the admin role (WS-M / B4-5). CLI only, by design.

Usage (from backend/):
    python -m scripts.grant_admin user@example.com            # grant
    python -m scripts.grant_admin user@example.com --revoke   # back to customer

Bumps token_version so the user's existing tokens stop working and the new
role applies from their next login.
"""

import argparse
import asyncio
import sys

from database.connection import close_db, connect_db, get_database


async def set_role(db, email: str, role: str) -> bool:
    result = await db["users"].update_one(
        {"email": email.strip().lower()},
        {"$set": {"role": role}, "$inc": {"token_version": 1}},
    )
    return result.matched_count == 1


async def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Grant or revoke admin")
    parser.add_argument("email")
    parser.add_argument("--revoke", action="store_true")
    args = parser.parse_args(argv)
    role = "customer" if args.revoke else "admin"
    await connect_db()
    try:
        if not await set_role(get_database(), args.email, role):
            print("No user with that email.")
            return 1
        print(f"Role set to {role}. The user must log in again.")
        return 0
    finally:
        await close_db()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
