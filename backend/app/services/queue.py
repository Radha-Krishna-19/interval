"""How long until my food is ready? Worked out from the REAL queue, not a booked time.

Booked pickup times failed in practice: everyone picks the bell time, and the kitchen
can't cook 80 orders in the same ten minutes. So instead:

    wait = (cooking still to do for everyone ahead of you) / (orders the kitchen cooks at once)
    ready_by = now + wait + your own cooking time

Each order's cooking time is its slowest dish (dishes in one order are cooked side by side).
"""

import math
from datetime import datetime, timedelta

from .statuses import PAYING, PLACED, PREPARING

# An order being paid for holds its place for a few minutes: it is about to arrive.
IN_KITCHEN = [PAYING, PLACED, PREPARING]


def cook_minutes(prep_minutes: list[int]) -> int:
    return max(prep_minutes or [1])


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
        {"status": 1, "cook_minutes": 1, "history": 1},
        session=session,
    )
    return await cursor.to_list(2000)


def wait_minutes(orders: list[dict], lanes: int, now: datetime) -> int:
    """How long a NEW order waits before the kitchen can start it."""
    work = sum(remaining(o, now) for o in orders)
    return math.ceil(work / max(1, lanes))


async def status(ctx, canteen: dict, session=None) -> dict:
    """What the menu page shows: '6 orders ahead, about 12 min'."""
    orders = await backlog(ctx, canteen["_id"], session)
    wait = wait_minutes(orders, canteen.get("kitchen_lanes", 3), ctx.now())
    limit = canteen.get("max_wait_minutes", 25)
    return {"ahead": len(orders), "wait_minutes": wait, "busy": wait >= limit}


def ready_by(now: datetime, wait: int, own: int) -> datetime:
    return now + timedelta(minutes=wait + own)
