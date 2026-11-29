"""Login sessions: ONE document per signed-in device.

The refresh token is "<session id>.<secret>" and the secret changes on every use
(rotation). Only its hash is stored. If an OLD secret shows up again, somebody is
replaying a copy, so the whole session is ended.
"""

from datetime import timedelta

from ..core.context import Ctx
from ..core.errors import AppError
from ..core.roles import Actor, Role
from ..core.security import make_access_token, new_token, read_access_token, sha256

SESSION_TTL = timedelta(days=14)
RACE_GRACE = timedelta(seconds=10)


def unauthenticated() -> AppError:
    return AppError(401, "UNAUTHENTICATED", "Please sign in")


async def start(ctx: Ctx, user_id: str) -> tuple[str, str]:
    sid, secret, now = new_token(), new_token(), ctx.now()
    await ctx.db.sessions.insert_one(
        {
            "_id": sid,
            "user_id": user_id,
            "hash": sha256(secret),
            "prev_hash": None,
            "rotated_at": now,
            "expires_at": now + SESSION_TTL,
            "ended_at": None,
        }
    )
    return make_access_token(ctx.settings.secret_key, user_id, sid, now), f"{sid}.{secret}"


async def refresh(ctx: Ctx, token: str | None) -> tuple[str, str]:
    sid, _, secret = (token or "").partition(".")
    now, fresh, used = ctx.now(), new_token(), sha256(secret)
    # Check + replace in ONE step: of two requests with the same secret, one wins.
    session = await ctx.db.sessions.find_one_and_update(
        {"_id": sid, "hash": used, "ended_at": None, "expires_at": {"$gt": now}},
        {"$set": {"hash": sha256(fresh), "prev_hash": used, "rotated_at": now}},
    )
    if session is None:
        await _refuse(ctx, sid, used, now)
    user = await ctx.db.users.find_one({"_id": session["user_id"], "active": True}, {"_id": 1})
    if user is None:
        await end(ctx, {"_id": sid}, "disabled")
        raise unauthenticated()
    access = make_access_token(ctx.settings.secret_key, user["_id"], sid, now)
    return access, f"{sid}.{fresh}"


async def _refuse(ctx: Ctx, sid: str, used: str, now):
    old = await ctx.db.sessions.find_one({"_id": sid, "prev_hash": used, "ended_at": None})
    if old and now - old["rotated_at"] <= RACE_GRACE:
        # Two tabs refreshed together. The browser already holds the new cookie.
        raise AppError(409, "REFRESH_RACE", "Already refreshed, try again")
    if old:
        await end(ctx, {"_id": sid}, "reuse")
    raise unauthenticated()


async def end(ctx: Ctx, which: dict, reason: str) -> None:
    await ctx.db.sessions.update_many(
        {**which, "ended_at": None}, {"$set": {"ended_at": ctx.now(), "ended_reason": reason}}
    )


async def end_all(ctx: Ctx, user_id: str, reason: str, keep: str | None = None) -> None:
    which = {"user_id": user_id}
    if keep:
        which["_id"] = {"$ne": keep}
    await end(ctx, which, reason)


async def identify(ctx: Ctx, access_token: str | None) -> tuple[Actor, dict]:
    """Who is this? Used by BOTH HTTP routes and live sockets, so they can't disagree."""
    claims = read_access_token(ctx.settings.secret_key, access_token or "", ctx.now())
    if not claims:
        raise unauthenticated()
    session = await ctx.db.sessions.find_one(
        {"_id": claims["sid"], "user_id": claims["sub"], "ended_at": None}
    )
    user = await ctx.db.users.find_one({"_id": claims["sub"], "active": True})
    if not session or not user or session["expires_at"] <= ctx.now():
        raise unauthenticated()
    actor = Actor(user["_id"], Role(user["role"]), user.get("canteen_id"), session["_id"])
    return actor, claims
