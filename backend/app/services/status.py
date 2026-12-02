"""A manager's "is everything alright right now?" page, in plain words.

Same numbers Prometheus charts, but for a person in the canteen, with no tools to learn.
"""

from ..core.context import Ctx
from ..core.roles import Actor, Role
from . import queue
from .statuses import PAYING, PLACED, PREPARING, READY

STAGES = (PAYING, PLACED, PREPARING, READY)
BACKLOG = 10  # orders waiting for a cook before we call it a backlog
UNCOLLECTED = 8  # ready orders nobody has picked up
LOW_ACCURACY = 0.6


def attention(canteen: dict) -> list[str]:
    """What needs a human, in plain words. Empty list = nothing to do."""
    out, stages = [], canteen["stages"]
    if stages[PLACED] >= BACKLOG:
        out.append(
            f"{stages[PLACED]} paid orders are waiting for a cook. Add a cook or pause orders."
        )
    if stages[READY] >= UNCOLLECTED:
        out.append(f"{stages[READY]} orders are ready and not collected. Call out the tokens.")
    share = canteen["on_time_share"]
    if share is not None and share < LOW_ACCURACY:
        out.append(
            f"Only {round(share * 100)}% of orders were ready in their promised range this week. "
            "Check that the cooking times on the menu are right."
        )
    return out


async def snapshot(ctx: Ctx, actor: Actor) -> dict:
    query = {"active": True}
    if actor.role != Role.ADMIN:
        query["_id"] = actor.canteen_id  # managers see their own canteen only
    canteens = []
    async for c in ctx.db.canteens.find(query, {"name": 1}).sort("name", 1):
        counts = dict.fromkeys(STAGES, 0)
        rows = ctx.db.orders.aggregate(
            [
                {"$match": {"canteen_id": c["_id"], "status": {"$in": list(STAGES)}}},
                {"$group": {"_id": "$status", "n": {"$sum": 1}}},
            ]
        )
        async for row in await rows:
            counts[row["_id"]] = row["n"]
        item = {
            "id": c["_id"],
            "name": c["name"],
            "stages": counts,
            "on_time_share": (await queue.accuracy(ctx, c["_id"]))["share"],
        }
        item["attention"] = attention(item)
        canteens.append(item)
    refund_query = {"refund.status": "pending"}
    if actor.role != Role.ADMIN:
        refund_query["canteen_id"] = actor.canteen_id
    return {
        "at": ctx.now(),
        "canteens": canteens,
        "refunds_pending": await ctx.db.orders.count_documents(refund_query),
    }
