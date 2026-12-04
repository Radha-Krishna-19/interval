"""Staff management, reports, plate suggestions and the health check."""

import hmac
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Header, Query, Response

from .. import schemas as s
from ..core.errors import AppError
from ..core.metrics import CONTENT_TYPE
from ..deps import CtxDep, CustomerActor, ManagerActor
from ..services import insights, reports, staff, status

router = APIRouter()


@router.get("/health", tags=["health"])
async def health(ctx: CtxDep):
    await ctx.db.command("ping")
    return {"ok": True}


@router.get("/metrics", include_in_schema=False)
async def metrics(ctx: CtxDep, authorization: Annotated[str, Header()] = ""):
    """For Prometheus only. A bearer token, never a login: Prometheus is a program, not a person."""
    want = ctx.settings.metrics_token
    given = authorization.removeprefix("Bearer ").strip()
    # No token configured = nobody gets in (an empty secret must never match an empty header).
    if not want or not hmac.compare_digest(given.encode(), want.encode()):
        raise AppError(401, "UNAUTHENTICATED", "Not signed in")
    return Response(await ctx.metrics.render(ctx), media_type=CONTENT_TYPE)


@router.get("/status", tags=["staff"])
async def live_status(ctx: CtxDep, actor: ManagerActor):
    """Orders at each stage, estimate accuracy and refunds waiting: the manager's live check-up."""
    return await status.snapshot(ctx, actor)


@router.get("/config", tags=["health"])
async def config(ctx: CtxDep):
    """What the sign-up page needs to say. Nothing here is secret."""
    st = ctx.settings
    return {
        "org_name": st.org_name,
        "timezone": st.timezone,
        "email_domains": sorted(st.domain_groups),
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


@router.get("/reports/insights", tags=["reports"])
async def manager_insights(ctx: CtxDep, actor: ManagerActor, canteen_id: s.Slug | None = None):
    return await insights.for_manager(ctx, actor, canteen_id)


@router.post("/suggest/plate", tags=["assistant"])
async def plate(body: s.PlateIn, ctx: CtxDep, actor: CustomerActor):
    user = await ctx.db.users.find_one({"_id": actor.id})
    return await insights.for_plate(ctx, user, body.canteen_id, body.item_ids)
