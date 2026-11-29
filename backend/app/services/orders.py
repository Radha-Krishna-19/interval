"""After checkout: cooking, cancelling, pickup, no-shows.

Every change says "only if it is STILL in the status I saw", so two cooks tapping the
same ticket can't both win.
"""

from datetime import timedelta

from pymongo import ReturnDocument

from ..core import counters
from ..core.context import Ctx
from ..core.errors import AppError, not_found
from ..core.roles import Actor, Role, ensure_canteen
from ..core.security import codes_match, pickup_code
from .statuses import (
    ACTIVE,
    CANCELLED,
    COLLECTED,
    EXPIRED,
    PLACED,
    PREPARING,
    READY,
    UNDO,
    can_move,
)

UNDO_WINDOW = timedelta(seconds=10)
EXPIRE_AFTER = timedelta(minutes=30)
ABANDON_AFTER = timedelta(hours=2)
MAX_CODE_ATTEMPTS = 5


def _bad_move(current: str, to: str) -> AppError:
    return AppError(409, "INVALID_TRANSITION", f"An order that is {current} can't become {to}")


def view(ctx: Ctx, order: dict, actor: Actor) -> dict:
    keys = ("canteen_id", "token", "items", "total", "slot_start", "note", "status", "paid")
    body = {
        "id": order["_id"],
        **{k: order[k] for k in keys},
        "combos": order.get("combos", []),
        "saved": order.get("saved", 0),
        "created_at": order["created_at"],
        "history": [
            {"status": h["status"], "at": h["at"], "reason": h.get("reason")}
            for h in order["history"]
        ],
    }
    if order["customer_id"] == actor.id and order["status"] == READY:
        # Only the customer, only when ready. Staff must be TOLD it at the counter.
        body["pickup_code"] = pickup_code(ctx.settings.secret_key, order["_id"])
    if order["customer_id"] == actor.id:
        body["rated"] = order.get("rated", False)
    if actor.is_staff:
        body["code_locked"] = order["code_attempts"] >= MAX_CODE_ATTEMPTS
    return body


def scope(actor: Actor) -> dict:
    """Which orders may this person touch? Added to EVERY query for one order."""
    if actor.role == Role.ADMIN:
        return {}
    if actor.is_staff:
        return {"canteen_id": actor.canteen_id}
    return {"customer_id": actor.id}


async def find(ctx: Ctx, actor: Actor, order_id: str) -> dict:
    await sweep(ctx, {"_id": order_id, **scope(actor)})
    order = await ctx.db.orders.find_one({"_id": order_id, **scope(actor)})
    if not order:
        raise not_found("Order")
    return order


async def _move(ctx, order, to, by, *, reason=None, undo=False, extra=None, session=None) -> dict:
    step = {"status": to, "by": by, "at": ctx.now(), "reason": reason, "undo": undo}
    updated = await ctx.db.orders.find_one_and_update(
        {"_id": order["_id"], "status": order["status"]},
        {"$set": {"status": to, **(extra or {})}, "$push": {"history": step}},
        return_document=ReturnDocument.AFTER,
        session=session,
    )
    if not updated:
        raise AppError(409, "ORDER_CHANGED", "This order was just updated by someone else")
    return updated


async def _publish(ctx: Ctx, order: dict, actor: Actor) -> dict:
    await ctx.realtime.order_changed(order)
    return view(ctx, order, actor)


async def sweep(ctx: Ctx, which: dict) -> None:
    """Tidy up late orders whenever somebody looks (no background job needed)."""
    now = ctx.now()
    late = now - EXPIRE_AFTER
    # Late measured from the slot AND from when it was ready: food finished after its
    # slot still waits 30 minutes for the customer.
    no_show = {"status": READY, "slot_start": {"$lt": late}, "ready_at": {"$lt": late}}
    forgotten = {
        "status": {"$in": [PLACED, PREPARING]},
        "slot_start": {"$lt": now - ABANDON_AFTER},
    }
    for query, to, reason in (
        (no_show, EXPIRED, "not collected in time"),
        (forgotten, CANCELLED, "the kitchen did not finish this order"),
    ):
        for order in await ctx.db.orders.find({**which, **query}).to_list(200):
            try:
                done = await _move(ctx, order, to, None, reason=reason)
            except AppError:
                continue  # somebody else changed it first
            if to == EXPIRED:
                await ctx.db.users.update_one(
                    {"_id": order["customer_id"]}, {"$inc": {"no_shows": 1}}
                )
            await ctx.realtime.order_changed(done)


async def mine(ctx: Ctx, actor: Actor, skip: int, limit: int) -> list[dict]:
    await sweep(ctx, {"customer_id": actor.id})
    cursor = ctx.db.orders.find({"customer_id": actor.id})
    cursor = cursor.sort([("created_at", -1), ("_id", 1)]).skip(skip).limit(limit)
    return [view(ctx, o, actor) async for o in cursor]


async def board(ctx: Ctx, actor: Actor, canteen_id: str) -> list[dict]:
    """The kitchen screen: everything still to cook or hand over."""
    ensure_canteen(actor, canteen_id)
    await sweep(ctx, {"canteen_id": canteen_id})
    cursor = ctx.db.orders.find({"canteen_id": canteen_id, "status": {"$in": ACTIVE}})
    orders = await cursor.sort([("slot_start", 1), ("token", 1)]).to_list(500)
    return [view(ctx, o, actor) for o in orders]


async def now_showing(ctx: Ctx, canteen_id: str) -> dict:
    """The screen on the canteen wall: token numbers only, nothing about people."""
    late = ctx.now() - EXPIRE_AFTER
    cursor = ctx.db.orders.find(
        {"canteen_id": canteen_id, "status": {"$in": [PREPARING, READY]}},
        {"token": 1, "status": 1, "slot_start": 1, "ready_at": 1},
    ).sort([("slot_start", 1), ("token", 1)])
    show: dict = {PREPARING: [], READY: []}
    for o in await cursor.to_list(500):
        if o["status"] == READY and o["slot_start"] < late and o["ready_at"] < late:
            continue  # expired; the next person to look will tidy it up
        show[o["status"]].append(o["token"])
    return {"preparing": show[PREPARING], "ready": show[READY]}


async def rate(ctx: Ctx, actor: Actor, order_id: str, ratings: list[dict]) -> dict:
    """Only food you really collected, once. The order is claimed in the same transaction
    that adds the stars, so a double-tap can't count twice."""
    order = await find(ctx, actor, order_id)
    if order["status"] != COLLECTED:
        raise AppError(409, "NOT_COLLECTED", "You can rate an order after collecting it")
    bought = {x["item_id"] for x in order["items"]}
    if any(r["item_id"] not in bought for r in ratings):
        raise AppError(400, "VALIDATION", "You can only rate dishes from this order")

    async def work(session):
        claimed = await ctx.db.orders.find_one_and_update(
            {"_id": order_id, "customer_id": actor.id, "rated": {"$ne": True}},
            {"$set": {"rated": True}},
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if not claimed:
            raise AppError(409, "ALREADY_RATED", "You already rated this order")
        for r in ratings:
            stars = {"rating_sum": r["stars"], "rating_count": 1}
            await ctx.db.menu_items.update_one(
                {"_id": r["item_id"]}, {"$inc": stars}, session=session
            )
        return claimed

    async with ctx.client.start_session() as s:
        return view(ctx, await s.with_transaction(work), actor)


async def advance(ctx: Ctx, actor: Actor, order_id: str, to: str) -> dict:
    order = await find(ctx, actor, order_id)
    if not can_move("staff", order["status"], to):
        raise _bad_move(order["status"], to)
    extra = {"ready_at": ctx.now()} if to == READY else None
    return await _publish(ctx, await _move(ctx, order, to, actor.id, extra=extra), actor)


async def undo(ctx: Ctx, actor: Actor, order_id: str) -> dict:
    """A mis-tap: same person, last step only, within 10 seconds."""
    order = await find(ctx, actor, order_id)
    last, back = order["history"][-1], UNDO.get(order["status"])
    recent = ctx.now() - last["at"] <= UNDO_WINDOW
    if not back or not recent or last["by"] != actor.id or last.get("undo"):
        raise AppError(409, "CANNOT_UNDO", "Nothing to undo")
    done = await _move(ctx, order, back, actor.id, undo=True, extra={"ready_at": None})
    return await _publish(ctx, done, actor)


async def cancel(ctx: Ctx, actor: Actor, order_id: str, reason: str | None) -> dict:
    order = await find(ctx, actor, order_id)
    who = "staff" if actor.is_staff else "customer"
    if not can_move(who, order["status"], CANCELLED):
        raise _bad_move(order["status"], CANCELLED)
    if who == "staff" and not reason:
        raise AppError(400, "REASON_REQUIRED", "Please give the customer a reason")

    async def work(session):
        done = await _move(ctx, order, CANCELLED, actor.id, reason=reason, session=session)
        slot = counters.slot_key(order["canteen_id"], order["slot_start"])
        await counters.give_back(ctx.db, slot, 1, session)
        for x in order["items"]:
            if x["item_id"] in order["stock_taken"]:
                stock = counters.stock_key(x["item_id"], order["stock_date"])
                await counters.give_back(ctx.db, stock, x["qty"], session)
        return done

    async with ctx.client.start_session() as s:
        done = await s.with_transaction(work)
    return await _publish(ctx, done, actor)


async def collect(ctx: Ctx, actor: Actor, order_id: str, code: str) -> dict:
    order = await find(ctx, actor, order_id)
    if not can_move("staff", order["status"], COLLECTED):
        raise _bad_move(order["status"], COLLECTED)
    # Use up one attempt BEFORE comparing: 40 guesses sent together get 5 checks, not 40.
    claimed = await ctx.db.orders.find_one_and_update(
        {"_id": order_id, "status": READY, "code_attempts": {"$lt": MAX_CODE_ATTEMPTS}},
        {"$inc": {"code_attempts": 1}},
    )
    if not claimed:
        raise AppError(423, "CODE_LOCKED", "Too many wrong codes. A manager can hand it over.")
    if not codes_match(code, pickup_code(ctx.settings.secret_key, order_id)):
        raise AppError(400, "WRONG_CODE", "That code is not right")
    done = await _move(ctx, order, COLLECTED, actor.id, extra={"paid": True})
    return await _publish(ctx, done, actor)


async def collect_without_code(ctx: Ctx, actor: Actor, order_id: str, reason: str) -> dict:
    """The customer's phone died. Managers only, and the reason stays in the history."""
    order = await find(ctx, actor, order_id)
    if not can_move("staff", order["status"], COLLECTED):
        raise _bad_move(order["status"], COLLECTED)
    why = f"without code: {reason}"
    done = await _move(ctx, order, COLLECTED, actor.id, reason=why, extra={"paid": True})
    return await _publish(ctx, done, actor)
