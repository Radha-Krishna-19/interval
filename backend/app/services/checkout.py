"""CHECKOUT: the most important code in the project.

One cart can hold food from several canteens, giving one order per canteen. In ONE
transaction: book each slot, take each dish's stock, write each order with prices
read from the database. If anything fails, all of it is undone.
"""

import hashlib
import json
from datetime import UTC
from uuid import uuid4

from pymongo.errors import DuplicateKeyError

from ..core import counters
from ..core.context import Ctx
from ..core.errors import AppError
from ..core.roles import Actor, Role
from . import deals
from .orders import sweep
from .prices import best_combos, price_of
from .sessions import unauthenticated
from .slots import local_date, upcoming
from .statuses import ACTIVE, PLACED

MAX_ACTIVE = 3
SHOWN = ("item_id", "name", "price", "full_price", "qty")


def _unavailable(message: str, items: list[str]) -> AppError:
    return AppError(409, "ITEMS_UNAVAILABLE", message, [{"item_id": i} for i in items])


def _customer_only(actor: Actor) -> None:
    if actor.role != Role.CUSTOMER:
        raise AppError(403, "FORBIDDEN", "Staff accounts don't place orders")


async def price(ctx: Ctx, part: dict, session=None) -> dict:
    """Check and price one canteen's part of the cart, from OUR data only."""
    c = await ctx.db.canteens.find_one({"_id": part["canteen_id"], "active": True}, session=session)
    if not c:
        raise AppError(404, "NOT_FOUND", "Canteen not found")
    if c["orders_paused"]:
        raise AppError(409, "CANTEEN_PAUSED", f"{c['name']} isn't taking orders right now")
    start = part["slot_start"].astimezone(UTC)
    if start not in upcoming(c, ctx.now(), ctx.settings.tz):
        raise AppError(409, "SLOT_UNAVAILABLE", "That pickup time is no longer available")

    wanted = {line["item_id"]: line["qty"] for line in part["items"]}
    query = {"_id": {"$in": list(wanted)}, "canteen_id": c["_id"], "archived": False}
    found = {i["_id"]: i async for i in ctx.db.menu_items.find(query, session=session)}
    missing = [i for i in wanted if i not in found or not found[i]["available"]]
    if missing:
        raise _unavailable("Some dishes in your cart are no longer available", missing)
    lines = [
        {
            "item_id": i,
            "name": found[i]["name"],
            # SNAPSHOT: a later price change can't alter this order
            "price": price_of(found[i], ctx.now()),
            "full_price": found[i]["price"],
            "qty": qty,
            "nutrition": found[i]["nutrition"],
        }
        for i, qty in wanted.items()
    ]
    combos = best_combos(lines, await deals.for_canteen(ctx, c["_id"], session))
    total = sum(x["price"] * x["qty"] for x in lines) - sum(x["saving"] for x in combos)
    return {
        "canteen": c,
        "slot_key": counters.slot_key(c["_id"], start),
        "slot_start": start,
        "lines": lines,
        "combos": combos,
        "total": total,
        "saved": sum(x["full_price"] * x["qty"] for x in lines) - total,
        "allergens": {i: found[i]["allergens"] for i in wanted},
        "limits": {i: found[i]["daily_stock"] for i in wanted},  # None = unlimited
    }


async def quote(ctx: Ctx, actor: Actor, parts: list[dict]) -> dict:
    """The real price, before the customer confirms. Changes nothing."""
    _customer_only(actor)
    user = await ctx.db.users.find_one({"_id": actor.id}, {"profile": 1})
    avoid = set(((user or {}).get("profile") or {}).get("avoid", []))
    today, out = local_date(ctx.now(), ctx.settings.tz), []
    for part in parts:
        p = await price(ctx, part)
        limited = [x for x in p["lines"] if p["limits"][x["item_id"]] is not None]
        keys = {x["item_id"]: counters.stock_key(x["item_id"], today) for x in limited}
        used = await counters.read_many(ctx.db, list(keys.values()))
        short = [
            x["item_id"]
            for x in limited
            if p["limits"][x["item_id"]] - used.get(keys[x["item_id"]], 0) < x["qty"]
        ]
        if short:
            raise _unavailable("Some dishes just sold out", short)
        out.append(
            {
                "canteen_id": p["canteen"]["_id"],
                "slot_start": p["slot_start"],
                "items": [{k: x[k] for k in SHOWN} for x in p["lines"]],
                "combos": p["combos"],
                "total": p["total"],
                "saved": p["saved"],
                "warnings": [
                    {"item_id": x["item_id"], "name": x["name"], "contains": sorted(bad)}
                    for x in p["lines"]
                    if (bad := avoid & set(p["allergens"][x["item_id"]]))
                ],
            }
        )
    return {
        "orders": out,
        "total": sum(o["total"] for o in out),
        "saved": sum(o["saved"] for o in out),
    }


async def checkout(
    ctx: Ctx, actor: Actor, parts: list[dict], key: str, expected: int | None = None
) -> tuple[list[dict], bool]:
    """Returns (orders, replayed). Sending the same key again returns the SAME orders.

    `expected` is the total the customer SAW. It never sets the price; it can only stop an
    order whose price changed in between (a last-plates offer that just ended).
    """
    _customer_only(actor)
    plain = json.dumps(parts, sort_keys=True, default=str)
    fingerprint = hashlib.sha256(plain.encode()).hexdigest()

    async def already(session=None) -> list[dict]:
        mine = {"customer_id": actor.id, "idempotency_key": key}
        done = await ctx.db.orders.find(mine, session=session).to_list(None)
        if done and done[0]["fingerprint"] != fingerprint:
            raise AppError(422, "KEY_REUSED", "This checkout key belongs to a different cart")
        return done

    if done := await already():
        return done, True
    await sweep(ctx, {"customer_id": actor.id})

    now, today = ctx.now(), local_date(ctx.now(), ctx.settings.tz)
    tokens = {}
    for part in parts:  # a first look: fail early, and create the counters we need
        p = await price(ctx, part)
        cid = p["canteen"]["_id"]
        await counters.ensure(ctx.db, p["slot_key"], now)
        for item_id, limit in p["limits"].items():
            if limit is not None:
                await counters.ensure(ctx.db, counters.stock_key(item_id, today), now)
        # Outside the transaction: a skipped number is harmless, a queue for it isn't.
        tokens[cid] = await counters.next_number(ctx.db, f"token:{cid}:{today}", now)

    async def work(session):
        # Every checkout by this customer writes this one document. Two at once conflict,
        # one is retried, and the retry SEES the other's orders, so the limit holds.
        touched = await ctx.db.users.update_one(
            {"_id": actor.id, "active": True}, {"$inc": {"checkouts": 1}}, session=session
        )
        if touched.matched_count == 0:
            raise unauthenticated()
        if twin := await already(session):  # a double-tap that waited for its twin
            return twin, True
        active = await ctx.db.orders.count_documents(
            {"customer_id": actor.id, "status": {"$in": ACTIVE}}, session=session
        )
        if active + len(parts) > MAX_ACTIVE:
            raise AppError(
                409, "TOO_MANY_ORDERS", f"You can have at most {MAX_ACTIVE} orders at a time"
            )
        made = [await place(part, session) for part in parts]
        total = sum(o["total"] for o in made)
        if expected is not None and total != expected:
            raise AppError(
                409, "PRICE_CHANGED", f"The price is now ₹{total}. Please check and confirm."
            )
        return made, False

    async def place(part: dict, session) -> dict:
        p = await price(ctx, part, session)  # again: prices may have changed since
        c = p["canteen"]
        if not await counters.take(ctx.db, p["slot_key"], 1, c["slot_capacity"], session):
            raise AppError(
                409, "SLOT_FULL", "That pickup time just filled up. Please pick another."
            )
        stock_taken = []
        for x in p["lines"]:
            limit, stock = p["limits"][x["item_id"]], counters.stock_key(x["item_id"], today)
            if limit is None:
                continue
            if not await counters.take(ctx.db, stock, x["qty"], limit, session):
                raise _unavailable(f"{x['name']} just sold out", [x["item_id"]])
            stock_taken.append(x["item_id"])
        order = {
            "_id": f"order_{uuid4().hex}",
            "customer_id": actor.id,
            "canteen_id": c["_id"],
            "token": tokens[c["_id"]],
            "items": p["lines"],
            "stock_taken": stock_taken,  # so a cancel gives back exactly what was taken
            "stock_date": today,
            "combos": p["combos"],
            "total": p["total"],
            "saved": p["saved"],
            "slot_start": p["slot_start"],
            "note": part["note"],
            "status": PLACED,
            "history": [{"status": PLACED, "by": actor.id, "at": now}],
            "paid": False,
            "code_attempts": 0,
            "ready_at": None,
            "idempotency_key": key,
            "fingerprint": fingerprint,
            "created_at": now,
        }
        await ctx.db.orders.insert_one(order, session=session)
        return order

    try:
        async with ctx.client.start_session() as s:
            orders, replayed = await s.with_transaction(work)
    except DuplicateKeyError:
        return await already(), True
    if not replayed:
        for order in orders:
            await ctx.realtime.order_changed(order)  # only after the commit
    return orders, replayed
