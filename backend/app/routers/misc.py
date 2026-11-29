"""Staff management, reports, meal suggestions and the health check."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query

from .. import schemas as s
from ..deps import AnyActor, CtxDep, CustomerActor, ManagerActor
from ..services import ai, assistant, catalog, insights, reports, staff

router = APIRouter()


@router.get("/health", tags=["health"])
async def health(ctx: CtxDep):
    await ctx.db.command("ping")
    return {"ok": True}


@router.get("/config", tags=["health"])
async def config(ctx: CtxDep):
    """What the sign-up page needs to say. Nothing here is secret."""
    st = ctx.settings
    return {
        "org_name": st.org_name,
        "timezone": st.timezone,
        "email_domains": sorted(st.domain_groups),
        "ai": ai.enabled(ctx),
    }


@router.post("/users/invite", status_code=202, tags=["staff"])
async def invite(body: s.InviteIn, ctx: CtxDep, actor: ManagerActor):
    return {"invite": await staff.invite(ctx, actor, body.email, body.role, body.canteen_id)}


@router.get("/users", tags=["staff"])
async def users(
    ctx: CtxDep,
    actor: ManagerActor,
    search: Annotated[str, Query(max_length=60)] = "",
    skip: Annotated[int, Query(ge=0, le=100_000)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    return await staff.list_users(ctx, actor, search, skip, limit)


@router.patch("/users/{user_id}", tags=["staff"])
async def update_user(user_id: s.Id, body: s.UserUpdate, ctx: CtxDep, actor: ManagerActor):
    change = body.model_dump(exclude_unset=True)
    return {"user": await staff.update_user(ctx, actor, user_id, change)}


@router.get("/reports/sales", tags=["reports"])
async def sales(
    start: date, end: date, ctx: CtxDep, actor: ManagerActor, canteen_id: s.Slug | None = None
):
    return await reports.sales(ctx, actor, start, end, canteen_id)


@router.get("/reports/spending", tags=["reports"])
async def spending(ctx: CtxDep, actor: CustomerActor):
    return await reports.spending(ctx, actor)


@router.get("/reports/wellbeing", tags=["reports"])
async def wellbeing(ctx: CtxDep, actor: CustomerActor):
    return await insights.wellbeing(ctx, await ctx.db.users.find_one({"_id": actor.id}))


@router.get("/reports/insights", tags=["reports"])
async def manager_insights(ctx: CtxDep, actor: ManagerActor, canteen_id: s.Slug | None = None):
    return await insights.for_manager(ctx, actor, canteen_id)


@router.post("/suggest/plate", tags=["assistant"])
async def plate(body: s.PlateIn, ctx: CtxDep, actor: CustomerActor):
    user = await ctx.db.users.find_one({"_id": actor.id})
    return await insights.for_plate(ctx, user, body.canteen_id, body.item_ids)


async def _orderable(ctx, canteen_id: str | None) -> list[dict]:
    ids = [canteen_id] if canteen_id else [c["id"] for c in await catalog.list_canteens(ctx)]
    return [i for cid in ids for i in await catalog.menu(ctx, cid) if not i["sold_out"]]


@router.post("/assistant/mood", tags=["assistant"])
async def mood(body: s.MoodIn, ctx: CtxDep, actor: AnyActor):
    """The optional model if it's set up, else plain rules. `by` says which one answered."""
    items = await _orderable(ctx, body.canteen_id)
    user = await ctx.db.users.find_one({"_id": actor.id}, {"profile": 1})
    profile = (user or {}).get("profile") or {}
    items = [i for i in items if insights.suits(i, profile)]  # allergens go first
    if found := await ai.pick(ctx, actor.id, body.text, items):
        return {**assistant.present(found["items"], found["tip"]), "by": "ai"}
    return {**assistant.suggest(body.text, items), "by": "rules"}


@router.post("/assistant/week", tags=["assistant"])
async def week(body: s.DietPlanIn, ctx: CtxDep, actor: AnyActor):
    items = await _orderable(ctx, None)
    user = await ctx.db.users.find_one({"_id": actor.id}, {"profile": 1})
    items = [i for i in items if insights.suits(i, (user or {}).get("profile") or {})]
    return assistant.week_plan(items, body.protein_goal, body.carbs_goal, body.calories_goal)
