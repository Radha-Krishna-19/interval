from fastapi import APIRouter

from .. import schemas as s
from ..deps import AdminActor, CtxDep, KitchenActor, ManagerActor, limit_by_ip
from ..services import catalog, deals, orders

# Menus are public: anyone may look, only members may order. The limit is high because a
# whole campus can share one IP, and every open menu asks again about once a minute.
router = APIRouter(tags=["canteens"], dependencies=[limit_by_ip("catalog", 20_000, 60)])


def sent(body) -> dict:
    """Only the fields that were really in the request."""
    return body.model_dump(exclude_unset=True)


@router.get("/canteens")
async def canteens(ctx: CtxDep):
    return {"canteens": await catalog.list_canteens(ctx)}


@router.get("/admin/canteens")
async def all_canteens(ctx: CtxDep, actor: AdminActor):
    return {"canteens": await catalog.list_canteens(ctx, include_inactive=True)}


@router.post("/canteens", status_code=201)
async def create_canteen(body: s.CanteenIn, ctx: CtxDep, actor: AdminActor):
    return {"canteen": await catalog.create_canteen(ctx, body.model_dump())}


@router.patch("/canteens/{canteen_id}")
async def update_canteen(
    canteen_id: s.Slug, body: s.CanteenUpdate, ctx: CtxDep, actor: ManagerActor
):
    return {"canteen": await catalog.update_canteen(ctx, actor, canteen_id, sent(body))}


@router.post("/canteens/{canteen_id}/pause")
async def pause(canteen_id: s.Slug, body: s.PauseIn, ctx: CtxDep, actor: KitchenActor):
    change = {"orders_paused": body.paused}  # the busy crew can stop new orders
    return {"canteen": await catalog.update_canteen(ctx, actor, canteen_id, change)}


@router.get("/canteens/{canteen_id}/kitchen")
async def kitchen(canteen_id: s.Slug, ctx: CtxDep):
    return await catalog.kitchen(ctx, canteen_id)


@router.get("/canteens/{canteen_id}/now")
async def now_showing(canteen_id: s.Slug, ctx: CtxDep):
    await catalog.get_canteen(ctx, canteen_id)
    return await orders.now_showing(ctx, canteen_id)


@router.get("/canteens/{canteen_id}/menu")
async def menu(canteen_id: s.Slug, ctx: CtxDep):
    return {"items": await catalog.menu(ctx, canteen_id)}


@router.post("/canteens/{canteen_id}/menu", status_code=201)
async def create_item(canteen_id: s.Slug, body: s.MenuItemIn, ctx: CtxDep, actor: ManagerActor):
    return {"item": await catalog.create_item(ctx, actor, canteen_id, body.model_dump())}


@router.patch("/menu/{item_id}")
async def update_item(item_id: s.Id, body: s.MenuItemUpdate, ctx: CtxDep, actor: ManagerActor):
    return {"item": await catalog.update_item(ctx, actor, item_id, sent(body))}


@router.post("/menu/{item_id}/availability")
async def availability(item_id: s.Id, body: s.AvailabilityIn, ctx: CtxDep, actor: KitchenActor):
    return {"item": await catalog.update_item(ctx, actor, item_id, {"available": body.available})}


@router.post("/menu/{item_id}/counter-sale")
async def counter_sale(item_id: s.Id, body: s.CounterSaleIn, ctx: CtxDep, actor: KitchenActor):
    return {"item": await catalog.counter_sale(ctx, actor, item_id, body.qty)}


@router.post("/menu/{item_id}/deal")
async def set_deal(item_id: s.Id, body: s.DealIn, ctx: CtxDep, actor: ManagerActor):
    return {"item": await deals.set_deal(ctx, actor, item_id, body.price, body.minutes)}


@router.delete("/menu/{item_id}/deal")
async def end_deal(item_id: s.Id, ctx: CtxDep, actor: ManagerActor):
    return {"item": await deals.end_deal(ctx, actor, item_id)}


@router.get("/canteens/{canteen_id}/combos")
async def combos(canteen_id: s.Slug, ctx: CtxDep):
    return {"combos": await deals.list_combos(ctx, canteen_id)}


@router.get("/canteens/{canteen_id}/combos/all")
async def all_combos(canteen_id: s.Slug, ctx: CtxDep, actor: ManagerActor):
    return {"combos": await deals.all_combos(ctx, actor, canteen_id)}


@router.post("/canteens/{canteen_id}/combos", status_code=201)
async def create_combo(canteen_id: s.Slug, body: s.ComboIn, ctx: CtxDep, actor: ManagerActor):
    return {"combo": await deals.create_combo(ctx, actor, canteen_id, body.model_dump())}


@router.delete("/combos/{combo_id}", status_code=204)
async def delete_combo(combo_id: s.Id, ctx: CtxDep, actor: ManagerActor):
    await deals.delete_combo(ctx, actor, combo_id)


@router.delete("/menu/{item_id}", status_code=204)
async def archive_item(item_id: s.Id, ctx: CtxDep, actor: ManagerActor):
    await catalog.archive_item(ctx, actor, item_id)
