"""Joining, signing in, resetting a password, leaving.

Joining starts with an EMAIL LINK. An account only exists after its owner opened
that link, so nobody can sign up with someone else's address or roll number.
"""

from datetime import timedelta
from uuid import uuid4

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..core.context import Ctx
from ..core.errors import AppError
from ..core.roles import Actor, Role
from ..core.security import check_password, hash_password, new_token, sha256
from . import sessions
from .statuses import ACTIVE

TTL = {
    "register": timedelta(hours=1),
    "reset": timedelta(minutes=30),
    "invite": timedelta(days=3),
}


def public(user: dict) -> dict:
    keys = ("email", "name", "role", "group", "roll_number", "canteen_id", "active")
    return {
        "id": user["_id"],
        **{k: user.get(k) for k in keys},
        "no_shows": user.get("no_shows", 0),
        "breaks": user.get("breaks", []),
        "profile": user.get("profile"),
    }


PRIVATE = {"breaks", "profile"}  # only the person themself sees these


# ---- email links ----
async def issue_token(ctx: Ctx, purpose: str, email: str, data: dict | None = None) -> str:
    token = new_token()
    # Newest link only: asking again cancels the earlier one.
    await ctx.db.email_tokens.delete_many({"email": email, "purpose": purpose})
    await ctx.db.email_tokens.insert_one(
        {
            "_id": sha256(token),  # a database leak doesn't reveal usable links
            "purpose": purpose,
            "email": email,
            "data": data or {},
            "expires_at": ctx.now() + TTL[purpose],
        }
    )
    return token


async def use_token(ctx: Ctx, token: str, purposes: list[str]) -> dict:
    found = await ctx.db.email_tokens.find_one_and_delete(  # find + delete = works exactly once
        {"_id": sha256(token), "purpose": {"$in": purposes}, "expires_at": {"$gt": ctx.now()}}
    )
    if not found:
        raise AppError(400, "LINK_INVALID", "This link has expired or was already used")
    return found


def link(ctx: Ctx, page: str, token: str) -> str:
    # After '#': browsers never send that part to any server, so it can't reach logs.
    return f"{ctx.settings.origins[0]}/{page}#token={token}"


# ---- joining ----
async def start_registration(ctx: Ctx, email: str) -> None:
    ctx.limiter.hit(f"mail:{email}", 3, 3600)
    org = ctx.settings.org_name
    group = ctx.settings.domain_groups.get(email.split("@")[1])
    if not group:
        raise AppError(400, "EMAIL_DOMAIN", f"Please use your {org} email address")
    if await ctx.db.users.find_one({"email": email}, {"_id": 1}):
        # The API answers the same either way, so it can't reveal who has an account.
        text = "Sign in, or reset your password if you forgot it."
        await ctx.mailer.send(email, f"You already have an account at {org}", text)
        return
    token = await issue_token(ctx, "register", email, {"role": str(Role.CUSTOMER), "group": group})
    text = f"Open within 1 hour:\n{link(ctx, 'join', token)}"
    await ctx.mailer.send(email, f"Finish joining {org}", text)


async def complete(ctx: Ctx, token: str, name: str, password: str) -> dict:
    """Finish a registration or a staff invite."""
    found = await use_token(ctx, token, ["register", "invite"])
    data, email = found["data"], found["email"]
    canteen_id = data.get("canteen_id")
    if canteen_id and not await ctx.db.canteens.find_one({"_id": canteen_id, "active": True}):
        raise AppError(400, "LINK_INVALID", "That canteen is no longer active")
    user = {
        "_id": f"user_{uuid4().hex}",
        "email": email,
        "name": name,
        "role": data["role"],
        "group": data.get("group"),
        # College addresses start with the roll number, so the email PROVES it.
        "roll_number": email.split("@")[0].upper() if data.get("group") == "student" else None,
        "canteen_id": canteen_id,
        "password_hash": await hash_password(password),
        "active": True,
        "no_shows": 0,
        "checkouts": 0,
        "created_at": ctx.now(),
    }
    try:
        await ctx.db.users.insert_one(user)
    except DuplicateKeyError:
        raise AppError(
            409, "ACCOUNT_EXISTS", "You already have an account. Please sign in."
        ) from None
    await ctx.db.email_tokens.delete_many({"email": email})
    return user


# ---- signing in ----
async def login(ctx: Ctx, email: str, password: str, ip: str) -> dict:
    account, address = f"login:{email}", f"login-ip:{ip}"
    # Count BEFORE checking, so 40 guesses sent together can't all be checked.
    ctx.limiter.hit(account, 10, 900)
    ctx.limiter.hit(address, 300, 900)  # generous: a whole campus can share one IP
    user = await ctx.db.users.find_one({"email": email})
    if not await check_password(password, user["password_hash"] if user else None):
        raise AppError(401, "BAD_LOGIN", "Wrong email or password")
    if not user["active"]:
        raise AppError(403, "ACCOUNT_DISABLED", "This account is disabled. Ask an administrator.")
    ctx.limiter.refund(account)
    ctx.limiter.refund(address)
    return user


async def start_reset(ctx: Ctx, email: str) -> None:
    ctx.limiter.hit(f"mail:{email}", 3, 3600)
    if await ctx.db.users.find_one({"email": email, "active": True}, {"_id": 1}):
        token = await issue_token(ctx, "reset", email)
        text = f"Open within 30 minutes:\n{link(ctx, 'reset', token)}"
        await ctx.mailer.send(email, "Reset your password", text)


async def finish_reset(ctx: Ctx, token: str, password: str) -> None:
    found = await use_token(ctx, token, ["reset"])
    hashed = await hash_password(password)
    user = await ctx.db.users.find_one_and_update(
        {"email": found["email"], "active": True}, {"$set": {"password_hash": hashed}}
    )
    if not user:
        raise AppError(400, "LINK_INVALID", "This link has expired or was already used")
    await sessions.end_all(ctx, user["_id"], "password-reset")  # sign every device out


async def _confirm(ctx: Ctx, actor: Actor, password: str) -> dict:
    ctx.limiter.hit(f"confirm:{actor.id}", 10, 900)
    user = await ctx.db.users.find_one({"_id": actor.id, "active": True})
    if not user or not await check_password(password, user["password_hash"]):
        raise AppError(400, "WRONG_PASSWORD", "That password is not right")
    ctx.limiter.refund(f"confirm:{actor.id}")
    return user


async def change_password(ctx: Ctx, actor: Actor, current: str, new: str) -> None:
    await _confirm(ctx, actor, current)
    hashed = await hash_password(new)
    await ctx.db.users.update_one({"_id": actor.id}, {"$set": {"password_hash": hashed}})
    await sessions.end_all(ctx, actor.id, "password-changed", keep=actor.session_id)


async def set_breaks(ctx: Ctx, actor: Actor, breaks: list[dict]) -> dict:
    """Free gaps between classes. The app uses them to suggest a pickup time."""
    plain = [
        {"day": b["day"], "start": f"{b['start']:%H:%M}", "end": f"{b['end']:%H:%M}"}
        for b in breaks
    ]
    user = await ctx.db.users.find_one_and_update(
        {"_id": actor.id, "active": True},
        {"$set": {"breaks": plain}},
        return_document=ReturnDocument.AFTER,
    )
    if not user:  # deleted while this was running
        raise sessions.unauthenticated()
    return public(user)


async def set_profile(ctx: Ctx, actor: Actor, profile: dict) -> dict:
    profile["avoid"] = sorted({str(a) for a in profile["avoid"]})
    user = await ctx.db.users.find_one_and_update(
        {"_id": actor.id, "active": True},
        {"$set": {"profile": profile}},
        return_document=ReturnDocument.AFTER,
    )
    if not user:
        raise sessions.unauthenticated()
    return public(user)


async def delete_me(ctx: Ctx, actor: Actor, password: str) -> None:
    """Remove personal data; keep the orders, which the canteen needs for its accounts."""
    if actor.role != Role.CUSTOMER:
        raise AppError(409, "STAFF_ACCOUNT", "Ask an administrator to remove a staff account")
    user = await _confirm(ctx, actor, password)

    async def work(session):
        # Writing the user here conflicts with a checkout in progress (it writes it too),
        # so an order can't slip in between this check and the deletion.
        await ctx.db.users.update_one(
            {"_id": actor.id},
            {
                "$set": {
                    "name": "Deleted user",
                    "active": False,
                    "password_hash": None,
                    "group": None,
                    "breaks": [],
                    "profile": None,
                },
                "$unset": {"email": "", "roll_number": ""},
            },
            session=session,
        )
        mine = {"customer_id": actor.id, "status": {"$in": ACTIVE}}
        if await ctx.db.orders.find_one(mine, {"_id": 1}, session=session):
            raise AppError(409, "ACTIVE_ORDERS", "Collect or cancel your orders first")

    async with ctx.client.start_session() as s:
        await s.with_transaction(work)
    await ctx.db.email_tokens.delete_many({"email": user["email"]})
    await sessions.end_all(ctx, actor.id, "deleted")
