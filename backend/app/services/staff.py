"""Inviting and managing people. Nobody can give out more access than they have."""

import re

from ..core.context import Ctx
from ..core.errors import AppError, forbidden, not_found
from ..core.roles import Actor, Role
from . import sessions
from .accounts import PRIVATE, issue_token, link, public


def _staff_view(user: dict) -> dict:
    """Staff never see a person's allergies, budget or timetable."""
    return {k: v for k, v in public(user).items() if k not in PRIVATE}


async def invite(ctx: Ctx, actor: Actor, email: str, role: Role, canteen_id: str | None) -> dict:
    if actor.role == Role.MANAGER and (role != Role.CREW or canteen_id != actor.canteen_id):
        raise forbidden("Managers invite crew for their own canteen")
    if canteen_id and not await ctx.db.canteens.find_one({"_id": canteen_id, "active": True}):
        raise not_found("Canteen")
    if await ctx.db.users.find_one({"email": email}, {"_id": 1}):
        raise AppError(409, "ACCOUNT_EXISTS", "That person already has an account")
    data = {"role": str(role), "canteen_id": canteen_id, "invited_by": actor.id}
    token = await issue_token(ctx, "invite", email, data)
    text = f"Open within 3 days:\n{link(ctx, 'join', token)}"
    await ctx.mailer.send(email, f"You're invited to {ctx.settings.org_name}", text)
    return {"email": email, "role": role, "canteen_id": canteen_id}


async def list_users(ctx: Ctx, actor: Actor, search: str, skip: int, limit: int) -> dict:
    query: dict = {"email": {"$type": "string"}}
    if actor.role == Role.MANAGER:
        query["canteen_id"] = actor.canteen_id
    if search:
        # escape: the search box must not accept a regular expression (slow-regex attack)
        match = {"$regex": re.escape(search), "$options": "i"}
        query["$or"] = [{f: match} for f in ("name", "email", "roll_number")]
    cursor = ctx.db.users.find(query).sort([("name", 1), ("_id", 1)]).skip(skip).limit(limit)
    users = [_staff_view(u) async for u in cursor]
    return {"users": users, "total": await ctx.db.users.count_documents(query)}


async def update_user(ctx: Ctx, actor: Actor, user_id: str, change: dict) -> dict:
    target = await ctx.db.users.find_one({"_id": user_id, "email": {"$type": "string"}})
    if not target:
        raise not_found("User")
    if actor.role == Role.MANAGER:
        if target["role"] != Role.CREW or target.get("canteen_id") != actor.canteen_id:
            raise not_found("User")
        if set(change) - {"active"}:
            raise forbidden("Managers can only turn crew accounts on or off")
    if target["_id"] == actor.id:
        raise AppError(409, "OWN_ACCOUNT", "You can't change your own access")
    if not change or any(change.get(k, "") is None for k in ("active", "role")):
        raise AppError(400, "VALIDATION", "Nothing valid to change")

    role = Role(change.get("role", target["role"]))
    canteen = change.get("canteen_id", target.get("canteen_id"))
    if role in (Role.CREW, Role.MANAGER):
        if not canteen or not await ctx.db.canteens.find_one({"_id": canteen}, {"_id": 1}):
            raise AppError(400, "CANTEEN_REQUIRED", "Crew and managers need a canteen")
    else:
        canteen = None
    new = {
        "role": str(role),
        "canteen_id": canteen,
        "active": change.get("active", target["active"]),
    }

    async def work(session):
        # Two admins removing each other both write this document, so one waits for the
        # other and then fails the check below.
        await ctx.db.locks.update_one(
            {"_id": "admins"}, {"$inc": {"n": 1}}, upsert=True, session=session
        )
        me = {"_id": actor.id, "active": True, "role": str(actor.role)}
        if not await ctx.db.users.find_one(me, {"_id": 1}, session=session):
            raise sessions.unauthenticated()  # I was removed while this was running
        await ctx.db.users.update_one({"_id": user_id}, {"$set": new}, session=session)

    async with ctx.client.start_session() as s:
        await s.with_transaction(work)
    if any(new[k] != target.get(k) for k in new):
        await sessions.end_all(ctx, user_id, "access-changed")
        await ctx.db.email_tokens.delete_many({"data.invited_by": user_id})
    return _staff_view({**target, **new})
