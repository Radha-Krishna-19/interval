"""What every route asks for: the context, and WHO is calling."""

from typing import Annotated

from fastapi import Depends, Header, Request

from .core.context import Ctx
from .core.cookies import ACCESS
from .core.errors import AppError, forbidden
from .core.roles import KITCHEN, MANAGEMENT, Actor, Role
from .schemas import IDEMPOTENCY_KEY
from .services.sessions import identify


def get_ctx(request: Request) -> Ctx:
    return request.app.state.ctx


CtxDep = Annotated[Ctx, Depends(get_ctx)]


async def current_actor(request: Request, ctx: CtxDep) -> Actor:
    actor, _ = await identify(ctx, request.cookies.get(ACCESS))
    ctx.limiter.hit(f"user:{actor.id}", 300, 60)
    return actor


def require(*roles: Role):
    """Default is "no": a route lists exactly who may call it."""

    async def check(actor: Annotated[Actor, Depends(current_actor)]) -> Actor:
        if actor.role not in roles:
            raise forbidden()
        return actor

    return check


AnyActor = Annotated[Actor, Depends(current_actor)]
KitchenActor = Annotated[Actor, Depends(require(*KITCHEN))]
ManagerActor = Annotated[Actor, Depends(require(*MANAGEMENT))]
AdminActor = Annotated[Actor, Depends(require(Role.ADMIN))]
CustomerActor = Annotated[Actor, Depends(require(Role.CUSTOMER))]


def idempotency_key(key: Annotated[str, Header(alias="Idempotency-Key")] = "") -> str:
    if not IDEMPOTENCY_KEY.match(key):
        raise AppError(400, "KEY_REQUIRED", "Send an Idempotency-Key header (8-64 characters)")
    return key


KeyDep = Annotated[str, Depends(idempotency_key)]


def limit_by_ip(name: str, limit: int, window_s: int):
    async def check(request: Request, ctx: CtxDep) -> None:
        ip = request.client.host if request.client else "unknown"
        ctx.limiter.hit(f"{name}:{ip}", limit, window_s)

    return Depends(check)
