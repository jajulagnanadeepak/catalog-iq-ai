"""WS-B4 B4-2: unique index on users.email (S-04).

Startup first looks for duplicate emails (read-only). If any exist it refuses
to start with a clear error instead of creating a half-built index; accounts
are never merged or deleted automatically. Run
``python -m scripts.check_user_duplicates`` to list them.
"""

import logging

logger = logging.getLogger("catalogiq.users")

EMAIL_INDEX_NAME = "email_unique"


class DuplicateEmailsError(RuntimeError):
    """Duplicate users.email values prevent the unique index."""


async def find_duplicate_emails(users) -> list[dict]:
    """Return [{"email": ..., "count": n}] for emails held by >1 user (read-only)."""
    pipeline = [
        {"$group": {"_id": "$email", "count": {"$sum": 1}}},
        {"$match": {"count": {"$gt": 1}}},
        {"$sort": {"count": -1}},
    ]
    rows = await users.aggregate(pipeline).to_list(length=None)
    return [{"email": r["_id"], "count": r["count"]} for r in rows]


async def _has_unique_email_index(users) -> bool:
    """True if any unique index on exactly ``{email: 1}`` already exists.

    Databases created before WS-B4 may already carry one under another name
    (for example ``unique_user_email``); creating ours would then fail with
    IndexOptionsConflict and stop startup. That index gives the same
    guarantee, so it is reused, never dropped or renamed.
    """
    info = await users.index_information()
    return any(
        spec.get("unique") and list(spec.get("key", [])) == [("email", 1)]
        for spec in info.values()
    )


async def ensure_user_indexes(db) -> None:
    users = db["users"]
    duplicates = await find_duplicate_emails(users)
    if duplicates:
        # Count only: emails are personal data and stay out of the logs.
        message = (
            f"{len(duplicates)} email address(es) belong to more than one user; "
            "the unique users.email index cannot be created. Resolve them manually "
            "(python -m scripts.check_user_duplicates lists them) and restart."
        )
        logger.critical(message)
        raise DuplicateEmailsError(message)
    if not await _has_unique_email_index(users):
        await users.create_index("email", unique=True, name=EMAIL_INDEX_NAME)
    # WS-M: order history lookups.
    await db["orders"].create_index([("user_id", 1), ("created_at", -1)], name="user_orders_idx")
    # WS-P3/P4: addresses, idempotent checkout, payment lookups.
    await db["addresses"].create_index([("user_id", 1), ("created_at", 1)], name="user_addresses_idx")
    await db["orders"].create_index(
        [("user_id", 1), ("idempotency_key", 1)], name="order_idempotency_idx", unique=True,
        partialFilterExpression={"idempotency_key": {"$type": "string"}},
    )
    await db["orders"].create_index("razorpay_order_id", name="razorpay_order_idx", sparse=True)
    await db["orders"].create_index([("status", 1), ("created_at", 1)], name="order_status_idx")
