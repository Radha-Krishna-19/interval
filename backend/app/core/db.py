"""MongoDB connection, indexes and the transaction helper."""

from pymongo import ASCENDING, DESCENDING, AsyncMongoClient


def connect(url: str) -> AsyncMongoClient:
    # tz_aware: every datetime comes back as UTC, never "naive".
    return AsyncMongoClient(url, tz_aware=True, serverSelectionTimeoutMS=5000)


async def ensure_indexes(db) -> None:
    await db.users.create_index(
        "email", unique=True, partialFilterExpression={"email": {"$type": "string"}}
    )
    await db.users.create_index([("role", ASCENDING), ("canteen_id", ASCENDING)])
    await db.sessions.create_index("user_id")
    await db.sessions.create_index("expires_at", expireAfterSeconds=0)  # MongoDB deletes old ones
    await db.email_tokens.create_index([("email", ASCENDING), ("purpose", ASCENDING)])
    await db.email_tokens.create_index("expires_at", expireAfterSeconds=0)
    await db.menu_items.create_index([("canteen_id", ASCENDING), ("archived", ASCENDING)])
    await db.orders.create_index([("customer_id", ASCENDING), ("created_at", DESCENDING)])
    await db.orders.create_index(
        [("canteen_id", ASCENDING), ("status", ASCENDING), ("created_at", ASCENDING)]
    )
    await db.orders.create_index([("status", ASCENDING), ("created_at", ASCENDING)])
    # One order per customer + key + canteen: the last line of defence against doubles.
    await db.orders.create_index(
        [("customer_id", ASCENDING), ("idempotency_key", ASCENDING), ("canteen_id", ASCENDING)],
        unique=True,
    )
    await db.payments.create_index(
        [("customer_id", ASCENDING), ("idempotency_key", ASCENDING)], unique=True
    )
    await db.payments.create_index(
        "gateway_order_id",
        unique=True,
        partialFilterExpression={"gateway_order_id": {"$type": "string"}},
    )
    await db.orders.create_index("refund.status", sparse=True)
    await db.combos.create_index("canteen_id")
    await db.counters.create_index("expires_at", expireAfterSeconds=0)


async def in_transaction(client, work):
    """All of `work` happens, or none of it. The driver retries on a write conflict."""
    async with client.start_session() as session:
        return await session.with_transaction(work)
