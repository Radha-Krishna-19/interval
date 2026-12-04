"""Copy finished orders from MongoDB into the SQL operations database.

Safe to run again and again: an order that is copied twice just replaces itself.
"""

import hashlib
from datetime import UTC, datetime, timedelta, tzinfo

from sqlalchemy import delete, insert, update
from sqlalchemy.engine import Engine

from .schema import canteens, meta, order_items, orders, status_events

DONE = ["COLLECTED", "EXPIRED"]  # nothing changes after these, so they are safe to copy
BATCH = 500


def fingerprint(user_id: str) -> str:
    return hashlib.sha256(user_id.encode()).hexdigest()[:16]


def _naive_utc(moment: datetime) -> datetime:
    if moment.tzinfo is None:
        return moment
    return moment.astimezone(UTC).replace(tzinfo=None)


def _seconds(later: datetime | None, earlier: datetime | None) -> int | None:
    if later is None or earlier is None:
        return None
    return round((_naive_utc(later) - _naive_utc(earlier)).total_seconds())


def flatten(order: dict, tz: tzinfo) -> dict:
    """One Mongo order -> rows for the three order tables (no database needed)."""
    when: dict[str, datetime] = {}
    for step in order.get("history", []):
        when[step["status"]] = step["at"]  # the last time it reached each status
    created = _naive_utc(order["created_at"])
    local = created.replace(tzinfo=UTC).astimezone(tz)
    return {
        "order": {
            "id": order["_id"],
            "canteen_id": order["canteen_id"],
            "customer_key": fingerprint(order["customer_id"]),
            "status": order["status"],
            "total": order["total"],
            "paid": bool(order.get("paid")),
            "created_at": created,
            "order_date": local.date(),
            "order_hour": local.hour,
            "prep_seconds": _seconds(when.get("READY"), when.get("PREPARING")),
            "wait_seconds": _seconds(when.get("COLLECTED"), when.get("READY")),
            "late_seconds": _seconds(order.get("ready_at"), order.get("ready_by")),
        },
        "items": [
            {
                "order_id": order["_id"],
                "item_id": line["item_id"],
                "item_name": line["name"],
                "qty": line["qty"],
                "price": line["price"],
            }
            for line in order.get("items", [])
        ],
        "events": [
            {"order_id": order["_id"], "status": s, "at": _naive_utc(at)} for s, at in when.items()
        ],
    }


def create_tables(engine: Engine) -> None:
    meta.create_all(engine)


def _write(engine: Engine, canteen_rows: list[dict], flat: list[dict]) -> None:
    ids = [f["order"]["id"] for f in flat]
    with engine.begin() as conn:  # all or nothing
        for row in canteen_rows:  # update if known, otherwise add (orders point at canteens)
            done = conn.execute(
                update(canteens).where(canteens.c.id == row["id"]).values(name=row["name"])
            )
            if done.rowcount == 0:
                conn.execute(insert(canteens), row)
        if not flat:
            return
        conn.execute(delete(status_events).where(status_events.c.order_id.in_(ids)))
        conn.execute(delete(order_items).where(order_items.c.order_id.in_(ids)))
        conn.execute(delete(orders).where(orders.c.id.in_(ids)))
        conn.execute(insert(orders), [f["order"] for f in flat])
        conn.execute(insert(order_items), [i for f in flat for i in f["items"]])
        conn.execute(insert(status_events), [e for f in flat for e in f["events"]])


async def copy_from_mongo(db, engine: Engine, tz: tzinfo, days: int = 90) -> int:
    """Copy finished orders of the last `days` days. Returns how many orders were copied."""
    since = datetime.now(UTC) - timedelta(days=days)
    canteen_rows = [{"id": c["_id"], "name": c["name"]} async for c in db.canteens.find({})]
    found = db.orders.find({"status": {"$in": DONE}, "created_at": {"$gte": since}})
    batch: list[dict] = []
    copied = 0
    first = True
    async for order in found.sort("created_at", 1):
        batch.append(flatten(order, tz))
        if len(batch) >= BATCH:
            _write(engine, canteen_rows if first else [], batch)
            copied, batch, first = copied + len(batch), [], False
    if batch or first:
        _write(engine, canteen_rows if first else [], batch)
        copied += len(batch)
    return copied
