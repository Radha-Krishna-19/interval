"""Two-step sign-in: password, then a code from an authenticator app.

Turning it on:  setup() makes a secret (shown as a QR code) -> enable() proves the phone
                has it by checking one code -> 8 one-time recovery codes for a lost phone.
Signing in:     the password alone gives a 5-minute TICKET, not a session; verify()
                trades ticket + code for the session.
Staff roles named in MFA_ROLES are asked to turn it on (the user's "mfa_required").
"""

import secrets

from ..core import totp
from ..core.context import Ctx
from ..core.errors import AppError
from ..core.roles import Actor
from ..core.security import sha256
from . import accounts

RECOVERY_CODES = 8
BAD_CODE = AppError(400, "BAD_CODE", "That code is not right. Check your app and try again.")


def required(ctx: Ctx, user: dict) -> bool:
    roles = {r.strip() for r in ctx.settings.mfa_roles.split(",") if r.strip()}
    return user["role"] in roles


async def setup(ctx: Ctx, actor: Actor) -> dict:
    user = await ctx.db.users.find_one({"_id": actor.id})
    if user.get("mfa"):
        raise AppError(409, "MFA_ON", "Two-step sign-in is already on")
    secret = totp.new_secret()
    # Pending until a correct code proves the phone saved it (a typo here would lock them out).
    await ctx.db.users.update_one({"_id": actor.id}, {"$set": {"mfa_pending": secret}})
    return {"secret": secret, "uri": totp.uri(secret, user["email"], ctx.settings.org_name)}


def _recovery_codes() -> list[str]:
    return [f"{secrets.token_hex(3)[:5]}-{secrets.token_hex(3)[:5]}" for _ in range(RECOVERY_CODES)]


async def enable(ctx: Ctx, actor: Actor, code: str) -> dict:
    ctx.limiter.hit(f"mfa:{actor.id}", 5, 300)
    user = await ctx.db.users.find_one({"_id": actor.id})
    secret = user.get("mfa_pending")
    step = totp.match(secret, code, ctx.now().timestamp()) if secret else None
    if step is None:
        raise BAD_CODE
    codes = _recovery_codes()
    await ctx.db.users.update_one(
        {"_id": actor.id, "mfa_pending": secret},
        {
            "$set": {
                "mfa": {
                    "secret": secret,
                    "last_step": step,
                    "recovery": [sha256(c) for c in codes],  # stored hashed, like passwords
                    "since": ctx.now(),
                }
            },
            "$unset": {"mfa_pending": ""},
        },
    )
    ctx.limiter.refund(f"mfa:{actor.id}")
    return {"recovery_codes": codes}  # shown once, never again


async def check(ctx: Ctx, user: dict, code: str) -> None:
    """Raise unless `code` is a fresh authenticator code or an unused recovery code."""
    key = f"mfa:{user['_id']}"
    ctx.limiter.hit(key, 5, 300)  # 1,000,000 codes; 5 tries per 5 minutes makes guessing hopeless
    mfa = user.get("mfa") or {}
    if "-" in code:
        # Recovery code: $pull removes it in the same step it's checked, so it works once.
        done = await ctx.db.users.update_one(
            {"_id": user["_id"], "mfa.recovery": sha256(code)},
            {"$pull": {"mfa.recovery": sha256(code)}},
        )
        ok = done.modified_count == 1
    else:
        step = totp.match(mfa.get("secret", ""), code, ctx.now().timestamp()) if mfa else None
        ok = False
        if step is not None:
            # Replay guard: a code (or an older one) can't be used twice, even by
            # someone who watched it being typed. Conditional update = no race.
            done = await ctx.db.users.update_one(
                {"_id": user["_id"], "mfa.last_step": {"$lt": step}},
                {"$set": {"mfa.last_step": step}},
            )
            ok = done.modified_count == 1
    if not ok:
        raise BAD_CODE
    ctx.limiter.refund(key)


async def start_login(ctx: Ctx, user: dict) -> str:
    """Password was right; hand out a short ticket instead of a session."""
    return await accounts.issue_token(ctx, "mfa", user["email"], {"user_id": user["_id"]})


async def finish_login(ctx: Ctx, ticket: str, code: str) -> dict:
    found = await ctx.db.email_tokens.find_one(
        {"_id": sha256(ticket), "purpose": "mfa", "expires_at": {"$gt": ctx.now()}}
    )
    if not found:
        raise AppError(400, "LINK_INVALID", "Sign-in took too long. Please start again.")
    user = await ctx.db.users.find_one({"_id": found["data"]["user_id"], "active": True})
    if not user:
        raise AppError(400, "LINK_INVALID", "Sign-in took too long. Please start again.")
    await check(ctx, user, code)
    await ctx.db.email_tokens.delete_one({"_id": found["_id"]})  # the ticket works once
    return user


async def disable(ctx: Ctx, actor: Actor, password: str, code: str) -> None:
    user = await accounts.confirm_password(ctx, actor, password)
    await check(ctx, user, code)  # both: a stolen session alone can't switch it off
    await ctx.db.users.update_one({"_id": actor.id}, {"$unset": {"mfa": "", "mfa_pending": ""}})
