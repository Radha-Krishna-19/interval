"""Puts the parts together.  Run:  uvicorn app.main:create --factory --reload"""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI

from .core.config import Settings
from .core.context import Ctx
from .core.db import connect, ensure_indexes
from .core.errors import install_error_handlers
from .core.mailer import ConsoleMailer, SmtpMailer
from .core.middleware import Guard
from .routers import auth, catalog, misc, orders
from .services.realtime import Realtime
from .website import mount_website


def build(ctx: Ctx):
    """ctx -> (FastAPI app, full ASGI app including live sockets)"""
    ctx.realtime = Realtime(ctx)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        await ensure_indexes(ctx.db)
        ctx.realtime.start()
        yield
        await ctx.realtime.stop()
        await ctx.client.close()

    hidden = ctx.settings.is_production  # no public API docs in production
    app = FastAPI(
        title=ctx.settings.org_name,
        lifespan=lifespan,
        docs_url=None if hidden else "/api/docs",
        redoc_url=None,
        openapi_url=None if hidden else "/api/openapi.json",
    )
    app.state.ctx = ctx
    install_error_handlers(app)
    for r in (auth.router, catalog.router, orders.router, misc.router):
        app.include_router(r, prefix="/api")
    if ctx.settings.web_dir:
        mount_website(app, Path(ctx.settings.web_dir))
    guarded = Guard(app, ctx.settings.origins, ctx.settings.is_production)
    return app, ctx.realtime.wrap(guarded)


def create():
    settings = Settings()
    client = connect(settings.mongo_url)
    mailer = SmtpMailer(settings) if settings.is_production else ConsoleMailer()
    return build(Ctx(settings, client[settings.db_name], client, mailer))[1]
