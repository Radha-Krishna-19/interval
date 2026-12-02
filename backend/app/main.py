"""Puts the parts together.  Run:  uvicorn app.main:create --factory --reload"""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI

from .core.config import Settings
from .core.context import Ctx
from .core.db import connect, ensure_indexes
from .core.errors import install_error_handlers
from .core.logs import setup as setup_logs
from .core.mailer import ConsoleMailer, SmtpMailer
from .core.middleware import Guard
from .core.observe import Observe
from .routers import auth, catalog, misc, orders, payments
from .services.gateway import gateway_for
from .services.realtime import Realtime
from .website import mount_website


def build(ctx: Ctx):
    """ctx -> (FastAPI app, full ASGI app including live sockets)"""
    ctx.realtime = Realtime(ctx)
    ctx.gateway = ctx.gateway or gateway_for(ctx.settings)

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
    for r in (auth.router, catalog.router, orders.router, payments.router, misc.router):
        app.include_router(r, prefix="/api")
    if ctx.settings.web_dir:
        mount_website(app, Path(ctx.settings.web_dir))
    st = ctx.settings
    guarded = Guard(app, st.origins, st.is_production, razorpay=st.payments == "razorpay")
    return app, ctx.realtime.wrap(Observe(guarded, ctx.metrics))


def create():
    setup_logs()
    settings = Settings()
    client = connect(settings.mongo_url)
    mailer = SmtpMailer(settings) if settings.is_production else ConsoleMailer()
    return build(Ctx(settings, client[settings.db_name], client, mailer))[1]
