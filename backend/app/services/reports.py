"""Sales for managers, spending for customers. MongoDB does the adding up."""

from datetime import date, timedelta

from ..core.context import Ctx
from ..core.errors import AppError
from ..core.roles import Actor, Role, ensure_canteen
from .slots import midnight
from .statuses import COLLECTED


def _named(rows: list[dict], name: str) -> list[dict]:
    return [{name: x["_id"], **{k: v for k, v in x.items() if k != "_id"}} for x in rows]


async def sales(ctx: Ctx, actor: Actor, start: date, end: date, canteen_id: str | None) -> dict:
    if not 0 <= (end - start).days <= 366 or start.year < 2000 or end.year > 2100:
        raise AppError(400, "VALIDATION", "Pick a range of up to a year")
    if actor.role != Role.ADMIN:
        canteen_id = canteen_id or actor.canteen_id  # managers: their own canteen only
        ensure_canteen(actor, canteen_id)
    until = midnight(ctx, end + timedelta(days=1))
    # Only COLLECTED counts: money that really changed hands.
    match = {"status": COLLECTED, "slot_start": {"$gte": midnight(ctx, start), "$lt": until}}
    if canteen_id:
        match["canteen_id"] = canteen_id
    totals = {"orders": {"$sum": 1}, "revenue": {"$sum": "$total"}}
    hour = {"$hour": {"date": "$slot_start", "timezone": ctx.settings.timezone}}
    per_item = {
        "_id": "$items.item_id",
        "name": {"$last": "$items.name"},
        "qty": {"$sum": "$items.qty"},
        "revenue": {"$sum": {"$multiply": ["$items.qty", "$items.price"]}},
    }
    pipeline = [
        {"$match": match},
        {
            "$facet": {
                "total": [{"$group": {"_id": None, **totals}}],
                "by_canteen": [
                    {"$group": {"_id": "$canteen_id", **totals}},
                    {"$sort": {"revenue": -1}},
                ],
                "by_hour": [{"$group": {"_id": hour, **totals}}, {"$sort": {"_id": 1}}],
                "top_items": [
                    {"$unwind": "$items"},
                    {"$group": per_item},
                    {"$sort": {"revenue": -1, "_id": 1}},
                    {"$limit": 10},
                ],
            }
        },
    ]
    [r] = await (await ctx.db.orders.aggregate(pipeline)).to_list(1)
    total = r["total"][0] if r["total"] else {"orders": 0, "revenue": 0}
    average = round(total["revenue"] / total["orders"], 2) if total["orders"] else 0
    return {
        "orders": total["orders"],
        "revenue": total["revenue"],
        "average": average,
        "by_canteen": _named(r["by_canteen"], "canteen_id"),
        "by_hour": _named(r["by_hour"], "hour"),
        "top_items": _named(r["top_items"], "item_id"),
    }


async def spending(ctx: Ctx, actor: Actor) -> dict:
    """Worked out from real orders, so "today" really starts again each day."""
    today = ctx.now().astimezone(ctx.settings.tz).date()
    starts = {
        "today": today,
        "week": today - timedelta(days=today.weekday()),
        "month": today.replace(day=1),
    }
    group: dict = {"_id": None}
    for name, day in starts.items():
        since = {"$gte": ["$slot_start", midnight(ctx, day)]}
        group[name] = {"$sum": {"$cond": [since, "$total", 0]}}
    match = {
        "customer_id": actor.id,
        "status": COLLECTED,
        "slot_start": {"$gte": midnight(ctx, min(starts.values()))},
    }
    rows = await (await ctx.db.orders.aggregate([{"$match": match}, {"$group": group}])).to_list(1)
    return {k: rows[0][k] if rows else 0 for k in starts}
