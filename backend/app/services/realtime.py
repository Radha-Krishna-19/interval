"""Live order updates.

The message only says WHICH order changed. The app then fetches it over HTTP, where
all the permission rules already live, so a socket can never leak an order's contents.
"""

import asyncio
import contextlib
import logging
from http.cookies import CookieError, SimpleCookie

import socketio
from socketio.exceptions import ConnectionRefusedError as Refused

from ..core.context import Ctx
from ..core.cookies import ACCESS
from ..core.errors import AppError
from ..core.roles import Actor, Role
from .sessions import identify

log = logging.getLogger("interval.realtime")
MAX_PER_USER = 5
RECHECK_SECONDS = 30


def rooms_for(actor: Actor) -> set[str]:
    """The SERVER decides the rooms. A client that could choose could listen to others."""
    rooms = {f"user:{actor.id}"}
    if actor.role == Role.ADMIN:
        rooms.add("admins")
    elif actor.is_staff:
        rooms.add(f"canteen:{actor.canteen_id}")
    return rooms


def _read_cookie(header: str, name: str) -> str | None:
    try:
        found = SimpleCookie(header).get(name)
    except CookieError:
        return None
    return found.value if found else None


class Realtime:
    def __init__(self, ctx: Ctx):
        self.ctx = ctx
        self.live: dict[str, dict] = {}  # socket id -> {token, rooms, user}
        self._task: asyncio.Task | None = None
        self.sio = socketio.AsyncServer(
            async_mode="asgi",
            cors_allowed_origins=ctx.settings.origins,
            transports=["websocket"],
            max_http_buffer_size=10_000,
        )
        self.sio.on("connect", self._connect)
        self.sio.on("disconnect", self._disconnect)

    def wrap(self, app):
        return socketio.ASGIApp(self.sio, app, socketio_path="/api/socket.io")

    async def _connect(self, sid, environ, auth=None):
        # CORS doesn't cover WebSockets, so the Origin is checked here as well.
        if environ.get("HTTP_ORIGIN") not in self.ctx.settings.origins:
            raise Refused("BAD_ORIGIN")
        token = _read_cookie(environ.get("HTTP_COOKIE", ""), ACCESS)
        try:
            actor, _ = await identify(self.ctx, token)
        except AppError:
            raise Refused("UNAUTHENTICATED") from None
        if sum(1 for v in self.live.values() if v["user"] == actor.id) >= MAX_PER_USER:
            raise Refused("TOO_MANY_CONNECTIONS")
        rooms = rooms_for(actor)
        self.live[sid] = {"token": token, "rooms": rooms, "user": actor.id}
        for room in rooms:
            await self.sio.enter_room(sid, room)

    async def _disconnect(self, sid, *_):
        self.live.pop(sid, None)

    async def recheck(self) -> None:
        """A socket stays open, so one check at the door isn't enough."""
        for sid, info in list(self.live.items()):
            try:
                actor, _ = await identify(self.ctx, info["token"])
                still_allowed = rooms_for(actor) == info["rooms"]
            except AppError:
                still_allowed = False  # signed out, disabled, or the token ran out
            if not still_allowed:
                self.live.pop(sid, None)
                await self.sio.disconnect(sid)

    async def _loop(self):
        while True:
            await asyncio.sleep(RECHECK_SECONDS)
            try:
                await self.recheck()
            except Exception:  # the database blinked: try again next time
                log.exception("socket recheck failed")

    def start(self) -> None:
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task

    async def order_changed(self, order: dict) -> None:
        payload = {
            "order_id": order["_id"],
            "canteen_id": order["canteen_id"],
            "status": order["status"],
        }
        rooms = [f"user:{order['customer_id']}", f"canteen:{order['canteen_id']}", "admins"]
        try:
            await self.sio.emit("order_changed", payload, room=rooms)
        except Exception:  # a failed announcement must never fail a saved order
            log.exception("could not announce an order change")
