"""Canteens and their menus."""

from uuid import uuid4

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..core import counters
from ..core.context import Ctx
from ..core.errors import AppError, forbidden, not_found
from ..core.roles import Actor, Role, ensure_canteen
from .prices import price_of
from .slots import is_open, local_date, upcoming

HIDDEN = {"_id", "created_at", "archived", "rating_sum", "rating_count", "deal", "price"}
NULLABLE = {"image_url", "nutrition", "daily_stock"}


def _clean(change: dict) -> dict:
    """Only the fields the client really sent. Null is refused where it means nothing."""
    if not change:
        raise AppError(400, "VALIDATION", "Nothing to change")
    bad = [k for k, v in change.items() if v is None and k not in NULLABLE]
    if bad:
        raise AppError(400, "VALIDATION", f"{', '.join(bad)} can't be empty")
    return change


def storable(fields: dict) -> dict:
    """Times and dates become plain strings; everything else is stored as is."""
    out = dict(fields)
    if "hours" in out:
        out["hours"] = [
            {"day": h["day"], "open": f"{h['open']:%H:%M}", "close": f"{h['close']:%H:%M}"}
            for h in out["hours"]
        ]
    if "holidays" in out:
        out["holidays"] = sorted({d.isoformat() for d in out["holidays"]})
    if "allergens" in out:
        out["allergens"] = sorted({str(a) for a in out["allergens"]})
    return out


# ---- canteens ----
def canteen_view(ctx: Ctx, c: dict) -> dict:
    body = {k: v for k, v in c.items() if k not in ("_id", "created_at")}
    open_now = c["active"] and not c["orders_paused"] and is_open(c, ctx.now(), ctx.settings.tz)
    return {"id": c["_id"], **body, "open_now": open_now}


async def list_canteens(ctx: Ctx, include_inactive: bool = False) -> list[dict]:
    query = {} if include_inactive else {"active": True}
    return [canteen_view(ctx, c) async for c in ctx.db.canteens.find(query).sort("name", 1)]


async def get_canteen(ctx: Ctx, canteen_id: str) -> dict:
    c = await ctx.db.canteens.find_one({"_id": canteen_id, "active": True})
    if not c:
        raise not_found("Canteen")
    return c


async def create_canteen(ctx: Ctx, fields: dict) -> dict:
    doc = storable(fields)
    doc = {"_id": doc.pop("id"), **doc, "active": True, "created_at": ctx.now()}
    try:
        await ctx.db.canteens.insert_one(doc)
    except DuplicateKeyError:
        raise AppError(409, "ID_TAKEN", "That canteen id is already used") from None
    return canteen_view(ctx, doc)


async def update_canteen(ctx: Ctx, actor: Actor, canteen_id: str, change: dict) -> dict:
    ensure_canteen(actor, canteen_id)
    change = storable(_clean(change))
    if "active" in change and actor.role != Role.ADMIN:
        raise forbidden("Only an admin can open or close a canteen for good")
    c = await ctx.db.canteens.find_one_and_update(
        {"_id": canteen_id}, {"$set": change}, return_document=ReturnDocument.AFTER
    )
    if not c:
        raise not_found("Canteen")
    return canteen_view(ctx, c)


async def slots(ctx: Ctx, canteen_id: str) -> dict:
    c = await get_canteen(ctx, canteen_id)
    starts = upcoming(c, ctx.now(), ctx.settings.tz)
    keys = {s: counters.slot_key(canteen_id, s) for s in starts}
    used = await counters.read_many(ctx.db, list(keys.values()))
    out = []
    for start, key in keys.items():
        left = max(0, c["slot_capacity"] - used.get(key, 0))
        out.append({"start": start, "left": left, "available": left > 0 and not c["orders_paused"]})
    return {
        "orders_paused": c["orders_paused"],
        "capacity": c["slot_capacity"],
        "slots": out,
    }


# ---- menu ----
async def item_views(ctx: Ctx, items: list[dict]) -> list[dict]:
    today = local_date(ctx.now(), ctx.settings.tz)
    used = await counters.read_many(ctx.db, [counters.stock_key(i["_id"], today) for i in items])
    out = []
    for i in items:
        left = None
        if i["daily_stock"] is not None:
            left = max(0, i["daily_stock"] - used.get(counters.stock_key(i["_id"], today), 0))
        body = {k: v for k, v in i.items() if k not in HIDDEN}
        sold_out = not i["available"] or left == 0
        count = i.get("rating_count", 0)
        out.append(
            {
                "id": i["_id"],
                **body,
                # price = what it costs NOW; full_price = what the manager set
                "price": price_of(i, ctx.now()),
                "full_price": i["price"],
                "was": i["price"] if price_of(i, ctx.now()) < i["price"] else None,
                "deal_until": i["deal"]["until"] if price_of(i, ctx.now()) < i["price"] else None,
                "stock_left": left,
                "sold_out": sold_out,
                "rating": round(i["rating_sum"] / count, 1) if count else None,
                "rating_count": count,
            }
        )
    return out


async def menu(ctx: Ctx, canteen_id: str) -> list[dict]:
    await get_canteen(ctx, canteen_id)
    query = {"canteen_id": canteen_id, "archived": False}
    items = await ctx.db.menu_items.find(query).sort([("name", 1), ("_id", 1)]).to_list(500)
    return await item_views(ctx, items)


async def find_item(ctx: Ctx, actor: Actor, item_id: str) -> dict:
    item = await ctx.db.menu_items.find_one({"_id": item_id, "archived": False})
    if not item:
        raise not_found("Item")
    ensure_canteen(actor, item["canteen_id"], "Item")
    return item


async def create_item(ctx: Ctx, actor: Actor, canteen_id: str, fields: dict) -> dict:
    ensure_canteen(actor, canteen_id)
    await get_canteen(ctx, canteen_id)
    live = {"canteen_id": canteen_id, "archived": False}
    if await ctx.db.menu_items.count_documents(live) >= 300:
        raise AppError(409, "MENU_FULL", "A canteen can have at most 300 dishes")
    doc = {
        "_id": f"item_{uuid4().hex}",
        "canteen_id": canteen_id,
        **storable(fields),
        "archived": False,
        "created_at": ctx.now(),
    }
    await ctx.db.menu_items.insert_one(doc)
    return (await item_views(ctx, [doc]))[0]


async def update_item(ctx: Ctx, actor: Actor, item_id: str, change: dict) -> dict:
    item = await find_item(ctx, actor, item_id)
    change = storable(_clean(change))
    await ctx.db.menu_items.update_one({"_id": item["_id"]}, {"$set": change})
    return (await item_views(ctx, [{**item, **change}]))[0]


async def archive_item(ctx: Ctx, actor: Actor, item_id: str) -> None:
    """Hidden, not erased: old orders still point at it."""
    item = await find_item(ctx, actor, item_id)
    await ctx.db.menu_items.update_one({"_id": item["_id"]}, {"$set": {"archived": True}})


async def counter_sale(ctx: Ctx, actor: Actor, item_id: str, qty: int) -> dict:
    """Walk-in sales use the same stock, so the app never promises a dish already sold."""
    item = await find_item(ctx, actor, item_id)
    if item["daily_stock"] is None:
        raise AppError(409, "UNLIMITED", "This dish has no daily limit")
    key = counters.stock_key(item_id, local_date(ctx.now(), ctx.settings.tz))
    await counters.ensure(ctx.db, key, ctx.now())
    if not await counters.take(ctx.db, key, qty, item["daily_stock"]):
        raise AppError(409, "NOT_ENOUGH_STOCK", "There aren't that many left")
    return (await item_views(ctx, [item]))[0]
