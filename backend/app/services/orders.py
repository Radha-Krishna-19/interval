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
from . import payments
from .statuses import (
    CANCELLED,
    COLLECTED,
    EXPIRED,
    KITCHEN,
    PAYING,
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
    keys = ("canteen_id", "token", "items", "total", "ready_by", "note", "status", "paid")
    body = {
        "id": order["_id"],
        **{k: order[k] for k in keys},
        "combos": order.get("combos", []),
        "payment_id": order.get("payment_id"),
        "refund": order.get("refund"),
        "saved": order.get("saved", 0),
        "created_at": order["created_at"],
        # Promised time passed and it's still in the kitchen: shown to staff AND customer.
        "ready_low": order.get("ready_low", order["ready_by"]),
        "ready_high": order.get("ready_high", order["ready_by"]),
        # Past the END of the promised range and still in the kitchen: shown to both sides.
        "late": order["status"] in (PLACED, PREPARING)
        and ctx.now() > order.get("ready_high", order["ready_by"]),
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


async def publish_all(ctx: Ctx, orders: list[dict]) -> None:
    for order in orders:
        await ctx.realtime.order_changed(order)


async def _cancel(ctx: Ctx, order: dict, by, reason) -> dict:
    """Cancel AND put the reserved food back on sale, in one transaction."""

    async def work(session):
        done = await _move(ctx, order, CANCELLED, by, reason=reason, session=session)
        for x in order["items"]:
            if x["item_id"] in order["stock_taken"]:
                stock = counters.stock_key(x["item_id"], order["stock_date"])
                await counters.give_back(ctx.db, stock, x["qty"], session)
        return done

    async with ctx.client.start_session() as s:
        done = await s.with_transaction(work)
    if done.get("paid"):
        await payments.refund_order(ctx, done)
        done = await ctx.db.orders.find_one({"_id": done["_id"]})
    return done


async def cancel_unpaid(ctx: Ctx, order: dict, reason: str) -> None:
    try:
        await _cancel(ctx, order, None, reason)
    except AppError:
        pass  # paid or cancelled a moment ago


async def sweep(ctx: Ctx, which: dict) -> None:
    """Tidy up late orders whenever somebody looks (no background job needed)."""
    now = ctx.now()
    late = now - EXPIRE_AFTER
    # Measured from when the food was READY: the customer always gets the full 30 minutes.
    no_show = {"status": READY, "ready_at": {"$lt": late}}
    forgotten = {
        "status": {"$in": [PLACED, PREPARING]},
        "created_at": {"$lt": now - ABANDON_AFTER},
    }
    unpaid = {"status": PAYING, "created_at": {"$lt": now - payments.PAY_WITHIN}}
    for order in await ctx.db.orders.find({**which, **unpaid}).to_list(200):
        await cancel_unpaid(ctx, order, "payment was not finished in time")
    for order in await ctx.db.orders.find({**which, **no_show}).to_list(200):
        try:
            done = await _move(ctx, order, EXPIRED, None, reason="not collected in time")
        except AppError:
            continue  # somebody else changed it first
        await ctx.db.users.update_one({"_id": order["customer_id"]}, {"$inc": {"no_shows": 1}})
        await ctx.realtime.order_changed(done)
    for order in await ctx.db.orders.find({**which, **forgotten}).to_list(200):
        try:  # not the customer's fault: refunded in full
            done = await _cancel(ctx, order, None, "the kitchen did not finish this order")
        except AppError:
            continue
        await ctx.realtime.order_changed(done)
    await payments.retry_refunds(ctx, which)


async def mine(ctx: Ctx, actor: Actor, skip: int, limit: int) -> list[dict]:
    await sweep(ctx, {"customer_id": actor.id})
    cursor = ctx.db.orders.find({"customer_id": actor.id})
    cursor = cursor.sort([("created_at", -1), ("_id", 1)]).skip(skip).limit(limit)
    return [view(ctx, o, actor) async for o in cursor]


async def board(ctx: Ctx, actor: Actor, canteen_id: str) -> list[dict]:
    """The kitchen screen: everything still to cook or hand over."""
    ensure_canteen(actor, canteen_id)
    await sweep(ctx, {"canteen_id": canteen_id})
    cursor = ctx.db.orders.find({"canteen_id": canteen_id, "status": {"$in": KITCHEN}})
    # First come, first cooked.
    orders = await cursor.sort([("created_at", 1), ("token", 1)]).to_list(500)
    return [view(ctx, o, actor) for o in orders]


async def now_showing(ctx: Ctx, canteen_id: str) -> dict:
    """The screen on the canteen wall: token numbers only, nothing about people."""
    late = ctx.now() - EXPIRE_AFTER
    cursor = ctx.db.orders.find(
        {"canteen_id": canteen_id, "status": {"$in": [PREPARING, READY]}},
        {"token": 1, "status": 1, "ready_at": 1},
    ).sort([("created_at", 1), ("token", 1)])
    show: dict = {PREPARING: [], READY: []}
    for o in await cursor.to_list(500):
        if o["status"] == READY and o["ready_at"] < late:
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

    done = await _cancel(ctx, order, actor.id, reason)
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
    done = await _move(ctx, order, COLLECTED, actor.id)
    return await _publish(ctx, done, actor)


async def collect_without_code(ctx: Ctx, actor: Actor, order_id: str, reason: str) -> dict:
    """The customer's phone died. Managers only, and the reason stays in the history."""
    order = await find(ctx, actor, order_id)
    if not can_move("staff", order["status"], COLLECTED):
        raise _bad_move(order["status"], COLLECTED)
    why = f"without code: {reason}"
    done = await _move(ctx, order, COLLECTED, actor.id, reason=why)
    return await _publish(ctx, done, actor)
