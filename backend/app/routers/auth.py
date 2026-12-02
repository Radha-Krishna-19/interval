from fastapi import APIRouter, Request, Response

from .. import schemas as s
from ..core.cookies import REFRESH, clear_auth, set_auth
from ..core.errors import AppError
from ..deps import AnyActor, CtxDep, CustomerActor, limit_by_ip
from ..services import accounts, mfa, sessions

router = APIRouter(prefix="/auth", tags=["auth"], dependencies=[limit_by_ip("auth", 5000, 60)])

SENT = {"message": "If that address can be used, we've sent an email."}


def _view(ctx, user: dict) -> dict:
    return {**accounts.public(user), "mfa_required": mfa.required(ctx, user)}


async def _sign_in(ctx, res: Response, user: dict) -> dict:
    access, refresh = await sessions.start(ctx, user["_id"])
    set_auth(res, access, refresh, ctx.settings.is_production)
    return {"user": _view(ctx, user)}


@router.post("/register", status_code=202)
async def register(body: s.EmailIn, ctx: CtxDep):
    await accounts.start_registration(ctx, body.email)
    return SENT


@router.post("/complete", status_code=201)
async def complete(body: s.CompleteIn, res: Response, ctx: CtxDep):
    return await _sign_in(
        ctx, res, await accounts.complete(ctx, body.token, body.name, body.password)
    )


@router.post("/login")
async def login(body: s.LoginIn, request: Request, res: Response, ctx: CtxDep):
    ip = request.client.host if request.client else "unknown"
    user = await accounts.login(ctx, body.email, body.password, ip)
    if user.get("mfa"):
        # Right password, but no session yet: the code comes next.
        return {"mfa_required": True, "ticket": await mfa.start_login(ctx, user)}
    return await _sign_in(ctx, res, user)


@router.post("/mfa/verify")
async def mfa_verify(body: s.MfaVerifyIn, res: Response, ctx: CtxDep):
    return await _sign_in(ctx, res, await mfa.finish_login(ctx, body.ticket, body.code))


@router.post("/mfa/setup")
async def mfa_setup(ctx: CtxDep, actor: AnyActor):
    return await mfa.setup(ctx, actor)


@router.post("/mfa/enable")
async def mfa_enable(body: s.MfaCodeIn, ctx: CtxDep, actor: AnyActor):
    return await mfa.enable(ctx, actor, body.code)


@router.post("/mfa/disable", status_code=204)
async def mfa_disable(body: s.MfaOffIn, ctx: CtxDep, actor: AnyActor):
    await mfa.disable(ctx, actor, body.password, body.code)


@router.post("/refresh", status_code=204)
async def refresh(request: Request, res: Response, ctx: CtxDep):
    access, token = await sessions.refresh(ctx, request.cookies.get(REFRESH))
    set_auth(res, access, token, ctx.settings.is_production)


@router.post("/logout", status_code=204)
async def logout(request: Request, res: Response, ctx: CtxDep):
    """Works with either cookie, so an expired access token still logs out properly."""
    clear_auth(res, ctx.settings.is_production)
    sid, _, secret = request.cookies.get(REFRESH, "").partition(".")
    if sid and secret:
        await sessions.end(ctx, {"_id": sid, "hash": sessions.sha256(secret)}, "logout")
    try:
        actor, _ = await sessions.identify(ctx, request.cookies.get("iv_access"))
    except AppError:
        return
    await sessions.end(ctx, {"_id": actor.session_id}, "logout")


@router.post("/logout-all", status_code=204)
async def logout_all(res: Response, ctx: CtxDep, actor: AnyActor):
    await sessions.end_all(ctx, actor.id, "logout-all")
    clear_auth(res, ctx.settings.is_production)


@router.post("/forgot-password", status_code=202)
async def forgot(body: s.EmailIn, ctx: CtxDep):
    await accounts.start_reset(ctx, body.email)
    return SENT


@router.post("/reset-password", status_code=204)
async def reset(body: s.ResetIn, ctx: CtxDep):
    await accounts.finish_reset(ctx, body.token, body.password)


@router.post("/change-password", status_code=204)
async def change_password(body: s.ChangePasswordIn, ctx: CtxDep, actor: AnyActor):
    await accounts.change_password(ctx, actor, body.current_password, body.new_password)


@router.get("/me")
async def me(ctx: CtxDep, actor: AnyActor):
    return {"user": _view(ctx, await ctx.db.users.find_one({"_id": actor.id}))}


@router.put("/me/profile")
async def profile(body: s.ProfileIn, ctx: CtxDep, actor: CustomerActor):
    return {"user": await accounts.set_profile(ctx, actor, body.model_dump())}


@router.post("/delete-account", status_code=204)
async def delete_account(body: s.ConfirmPasswordIn, res: Response, ctx: CtxDep, actor: AnyActor):
    await accounts.delete_me(ctx, actor, body.password)
    clear_auth(res, ctx.settings.is_production)
