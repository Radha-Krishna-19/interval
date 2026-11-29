"""The one race-safe building block: "take N places, only if that many are left".

Pickup slots, daily stock and token numbers are all counters, one document each:
    slot:sopanam:2026-12-01T07:00:00+00:00   n = 12
    stock:item_ab12:2026-12-01               n = 40
    token:sopanam:2026-12-01                 n = 57

A new day or slot is simply a new counter, so nothing ever needs resetting.
"""

from datetime import datetime, timedelta

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError


async def ensure(db, key: str, now: datetime) -> None:
    """Create the counter at 0. Done BEFORE a transaction, so `take` only updates."""
    try:
        await db.counters.update_one(
            {"_id": key},
            {"$setOnInsert": {"n": 0, "expires_at": now + timedelta(days=90)}},
            upsert=True,
        )
    except DuplicateKeyError:
        pass  # somebody else created it at the same moment: fine


async def take(db, key: str, qty: int, limit: int, session=None) -> bool:
    """Check and add in ONE step. Two requests can't both get the last place."""
    result = await db.counters.update_one(
        {"_id": key, "n": {"$lte": limit - qty}}, {"$inc": {"n": qty}}, session=session
    )
    return result.modified_count == 1


async def give_back(db, key: str, qty: int, session=None) -> None:
    await db.counters.update_one(
        {"_id": key, "n": {"$gte": qty}}, {"$inc": {"n": -qty}}, session=session
    )


async def next_number(db, key: str, now: datetime) -> int:
    await ensure(db, key, now)
    doc = await db.counters.find_one_and_update(
        {"_id": key}, {"$inc": {"n": 1}}, return_document=ReturnDocument.AFTER
    )
    return doc["n"]


async def read_many(db, keys: list[str]) -> dict[str, int]:
    return {d["_id"]: d["n"] async for d in db.counters.find({"_id": {"$in": keys}})}


def slot_key(canteen_id: str, start: datetime) -> str:
    return f"slot:{canteen_id}:{start.isoformat()}"


def stock_key(item_id: str, date: str) -> str:
    return f"stock:{item_id}:{date}"
