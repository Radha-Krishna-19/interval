"""Savings: combos (two dishes cheaper together) and last plates (less waste today).

Both are worked out HERE, from our data, every time a cart is priced.
"""

from datetime import timedelta
from uuid import uuid4

from ..core.context import Ctx
from ..core.errors import AppError, not_found
from ..core.roles import Actor, ensure_canteen
from . import catalog


async def for_canteen(ctx: Ctx, canteen_id: str, session=None) -> list[dict]:
    return await ctx.db.combos.find({"canteen_id": canteen_id}, session=session).to_list(100)


async def list_combos(ctx: Ctx, canteen_id: str) -> list[dict]:
    """Only combos that can be bought right now, with what they save."""
    dishes = {i["id"]: i for i in await catalog.menu(ctx, canteen_id)}
    out = []
    for c in await for_canteen(ctx, canteen_id):
        items = [dishes.get(i) for i in c["item_ids"]]
        if any(i is None or i["sold_out"] for i in items):
            continue
        separately = sum(i["price"] for i in items)
        if separately > c["price"]:
            out.append(
                {
                    "id": c["_id"],
                    "name": c["name"],
                    "item_ids": c["item_ids"],
                    "price": c["price"],
                    "saves": separately - c["price"],
                }
            )
    return sorted(out, key=lambda c: -c["saves"])


async def all_combos(ctx: Ctx, actor: Actor, canteen_id: str) -> list[dict]:
    ensure_canteen(actor, canteen_id)
    return [
        {"id": c["_id"], **{k: c[k] for k in ("name", "item_ids", "price")}}
        for c in await for_canteen(ctx, canteen_id)
    ]


async def create_combo(ctx: Ctx, actor: Actor, canteen_id: str, body: dict) -> dict:
    ensure_canteen(actor, canteen_id)
    ids = body["item_ids"]
    query = {"_id": {"$in": ids}, "canteen_id": canteen_id, "archived": False}
    found = await ctx.db.menu_items.find(query).to_list(10)
    if len(found) != len(ids):
        raise not_found("Dish")
    if body["price"] >= sum(i["price"] for i in found):
        raise AppError(400, "NO_SAVING", "A combo must cost less than its dishes do separately")
    if await ctx.db.combos.count_documents({"canteen_id": canteen_id}) >= 30:
        raise AppError(409, "TOO_MANY", "A canteen can have at most 30 combos")
    doc = {"_id": f"combo_{uuid4().hex}", "canteen_id": canteen_id, **body}
    await ctx.db.combos.insert_one(doc)
    return {"id": doc["_id"], **body}


async def delete_combo(ctx: Ctx, actor: Actor, combo_id: str) -> None:
    combo = await ctx.db.combos.find_one({"_id": combo_id})
    if not combo:
        raise not_found("Combo")
    ensure_canteen(actor, combo["canteen_id"], "Combo")
    await ctx.db.combos.delete_one({"_id": combo_id})


async def set_deal(ctx: Ctx, actor: Actor, item_id: str, price: int, minutes: int) -> dict:
    item = await catalog.find_item(ctx, actor, item_id)
    if price >= item["price"]:
        raise AppError(400, "NO_SAVING", "The last-plates price must be lower than the normal one")
    deal = {"price": price, "until": ctx.now() + timedelta(minutes=minutes)}
    await ctx.db.menu_items.update_one({"_id": item_id}, {"$set": {"deal": deal}})
    return (await catalog.item_views(ctx, [{**item, "deal": deal}]))[0]


async def end_deal(ctx: Ctx, actor: Actor, item_id: str) -> dict:
    item = await catalog.find_item(ctx, actor, item_id)
    await ctx.db.menu_items.update_one({"_id": item_id}, {"$unset": {"deal": ""}})
    return (await catalog.item_views(ctx, [{**item, "deal": None}]))[0]
