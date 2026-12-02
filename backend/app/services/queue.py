"""How long until my food is ready? Worked out from the REAL queue, not a booked time.

Booked pickup times failed in practice: everyone picks the bell time, and the kitchen
can't cook 80 orders in the same ten minutes. So instead:

    wait = (cooking still to do for everyone ahead of you) / (orders the kitchen cooks at once)
    ready_by = now + wait + your own cooking time

Each order's cooking time is its slowest dish (dishes in one order are cooked side by side).

The estimate LEARNS from the kitchen (nobody can type a perfect cooking time):
- a dish's time is the median of how long it really took (cooking started -> ready) in its
  recent orders; the manager's number is only used until there are enough of them;
- the promise is a RANGE, "ready in 8-12 min", whose width comes from how wrong recent
  promises were at this canteen (15th to 85th percentile of the error);
- how often food was ready inside its range is measured, so the estimate reports its own
  accuracy.
"""

import math
from datetime import datetime, timedelta
from statistics import median

from .statuses import COLLECTED, EXPIRED, PAYING, PLACED, PREPARING, READY

# An order being paid for holds its place for a few minutes: it is about to arrive.
IN_KITCHEN = [PAYING, PLACED, PREPARING]


LEARN_FROM = timedelta(days=14)
PER_DISH = 30  # newest cooks of one dish to learn from
MIN_SAMPLES = 5  # fewer than this and the manager's number is still better
ERRORS_FROM = 60  # newest promises to judge the range by
MIN_ERRORS = 10
CACHE_FOR = timedelta(minutes=5)
DONE = [READY, COLLECTED, EXPIRED]


def cook_minutes(prep_minutes: list[int]) -> int:
    return max(prep_minutes or [1])


def _started(order: dict):
    return next((h["at"] for h in reversed(order["history"]) if h["status"] == PREPARING), None)


def percentile(values: list[float], share: float) -> float:
    """Nearest-rank percentile: plain and predictable for small samples."""
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, max(0, math.ceil(share * len(ordered)) - 1))]


async def learned(ctx, canteen_id: str) -> dict:
    """What the kitchen really did lately: per-dish cooking minutes and the promise errors.
    Kept for five minutes: it is read on every quote."""
    key = f"learned:{canteen_id}"
    kept = ctx.cache.get(key)
    if kept and kept[0] > ctx.now():
        return kept[1]
    since = ctx.now() - LEARN_FROM
    cursor = ctx.db.orders.find(
        {"canteen_id": canteen_id, "status": {"$in": DONE}, "ready_at": {"$gte": since}},
        {"history": 1, "ready_at": 1, "key_item": 1, "ready_by": 1},
    ).sort("ready_at", -1)
    cooked: dict[str, list[float]] = {}
    errors: list[float] = []
    for o in await cursor.to_list(2000):
        start = _started(o)
        if start and o.get("key_item"):
            took = (o["ready_at"] - start).total_seconds() / 60
            if 0 < took < 120:  # a cook who forgot to tap "ready" is not data
                cooked.setdefault(o["key_item"], [])
                if len(cooked[o["key_item"]]) < PER_DISH:
                    cooked[o["key_item"]].append(took)
        if o.get("ready_by") and len(errors) < ERRORS_FROM:
            errors.append((o["ready_at"] - o["ready_by"]).total_seconds() / 60)
    found = {
        "minutes": {i: median(v) for i, v in cooked.items() if len(v) >= MIN_SAMPLES},
        "early": percentile(errors, 0.15) if len(errors) >= MIN_ERRORS else None,
        "late": percentile(errors, 0.85) if len(errors) >= MIN_ERRORS else None,
    }
    ctx.cache[key] = (ctx.now() + CACHE_FOR, found)
    return found


def dish_minutes(items: list[dict], learnt: dict) -> tuple[int, str | None]:
    """(cooking minutes for this order, the dish that decides it). Learned times first."""
    best, key = 1, None
    for i in items:
        m = learnt["minutes"].get(i["_id"], i["prep_minutes"])
        if m > best or key is None:
            best, key = m, i["_id"]
    return math.ceil(best), key


def window(mid: int, learnt: dict) -> tuple[int, int]:
    """The range around the middle estimate, in minutes from now."""
    if learnt["early"] is None:  # no history yet: a modest, honest band
        low, high = mid - max(1, round(mid * 0.2)), mid + max(2, round(mid * 0.3))
    else:
        low, high = mid + math.floor(learnt["early"]), mid + math.ceil(learnt["late"])
    low = max(1, min(low, mid))
    return low, max(high, mid, low + 1)


def remaining(order: dict, now: datetime) -> float:
    """Minutes of cooking left. A started order has already used some of its time."""
    total = order.get("cook_minutes", 8)
    if order["status"] != PREPARING:
        return total
    started = next((h["at"] for h in reversed(order["history"]) if h["status"] == PREPARING), now)
    done = (now - started).total_seconds() / 60
    return max(1.0, total - done)  # a late order still needs the counter for a minute


async def backlog(ctx, canteen_id: str, session=None) -> list[dict]:
    cursor = ctx.db.orders.find(
        {"canteen_id": canteen_id, "status": {"$in": IN_KITCHEN}},
        {"status": 1, "cook_minutes": 1, "history": 1, "created_at": 1},
        session=session,
    )
    return await cursor.to_list(2000)


def wait_minutes(orders: list[dict], lanes: int, now: datetime) -> int:
    """How long a NEW order waits before the kitchen can start it."""
    work = sum(remaining(o, now) for o in orders)
    return math.ceil(work / max(1, lanes))


def plan(now: datetime, wait: int, cook: int, learnt: dict) -> dict:
    """Everything an order stores about its promise."""
    mid = wait + cook
    low, high = window(mid, learnt)
    return {
        "ready_by": now + timedelta(minutes=mid),
        "ready_low": now + timedelta(minutes=low),
        "ready_high": now + timedelta(minutes=high),
    }


async def status(ctx, canteen: dict, session=None) -> dict:
    """What the menu page shows: '6 orders ahead, about 12 min'."""
    orders = await backlog(ctx, canteen["_id"], session)
    wait = wait_minutes(orders, canteen.get("kitchen_lanes", 3), ctx.now())
    limit = canteen.get("max_wait_minutes", 25)
    return {"ahead": len(orders), "wait_minutes": wait, "busy": wait >= limit}


async def running_late_by(ctx, order: dict) -> int:
    """Re-estimate one waiting order from the queue as it is NOW. Minutes past the end of
    its promised range (0 = still on time), so the student is warned before walking over."""
    if order["status"] not in (PLACED, PREPARING) or "ready_high" not in order:
        return 0
    canteen = await ctx.db.canteens.find_one({"_id": order["canteen_id"]})
    now = ctx.now()
    ahead = [
        o
        for o in await backlog(ctx, order["canteen_id"])
        if o["status"] != PAYING
        and o["_id"] != order["_id"]
        and o.get("created_at", now) < order["created_at"]
    ]
    finish = now + timedelta(
        minutes=wait_minutes(ahead, canteen["kitchen_lanes"], now) + remaining(order, now)
    )
    over = (finish - order["ready_high"]).total_seconds() / 60
    return math.ceil(over) if over >= 1 else 0


async def accuracy(ctx, canteen_id: str, days: int = 7) -> dict:
    """How often food was ready inside its promised range: the estimate's own report card."""
    since = ctx.now() - timedelta(days=days)
    cursor = ctx.db.orders.find(
        {
            "canteen_id": canteen_id,
            "status": {"$in": DONE},
            "ready_at": {"$gte": since},
            "ready_high": {"$exists": True},
        },
        {"ready_at": 1, "ready_high": 1},
    )
    done = await cursor.to_list(5000)
    within = sum(o["ready_at"] <= o["ready_high"] for o in done)
    return {
        "orders": len(done),
        "on_time": within,
        "share": round(within / len(done), 2) if done else None,
    }


def ready_by(now: datetime, wait: int, own: int) -> datetime:
    return now + timedelta(minutes=wait + own)
