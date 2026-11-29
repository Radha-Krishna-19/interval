"""Real sockets against a real server, not mocks."""

import asyncio
import socket
from contextlib import asynccontextmanager

import pytest_asyncio
import socketio
import uvicorn

from app.services.realtime import rooms_for

from .conftest import ORIGIN, code, make_world


@pytest_asyncio.fixture
async def live(mongo_url):
    async with make_world(mongo_url) as w:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        config = uvicorn.Config(w.asgi, port=port, log_level="error", lifespan="off")
        server = uvicorn.Server(config)
        task = asyncio.create_task(server.serve())
        while not server.started:  # noqa: ASYNC110
            await asyncio.sleep(0.02)
        w.url = f"http://127.0.0.1:{port}"
        yield w
        server.should_exit = True
        await task


@asynccontextmanager
async def listen(w, client=None, origin=ORIGIN, cookie=None):
    """A browser tab with a live connection. `.got` collects what it hears."""
    sio = socketio.AsyncClient(reconnection=False)
    sio.got = []
    sio.on("order_changed", sio.got.append)
    headers = {"Origin": origin} if origin else {}
    if client:
        headers["Cookie"] = f"iv_access={client.cookies['iv_access']}"
    if cookie:
        headers["Cookie"] = cookie
    try:
        await sio.connect(
            w.url, headers=headers, transports=["websocket"], socketio_path="/api/socket.io"
        )
        sio.ok = True
    except socketio.exceptions.ConnectionError:
        sio.ok = False
    await asyncio.sleep(0.1)
    yield sio
    await sio.disconnect()


async def settle():
    await asyncio.sleep(0.3)


class TestConnecting:
    async def test_needs_a_login(self, live):
        for cookie in (None, "iv_access=forged", "other=1; ;;=="):
            async with listen(live, cookie=cookie) as s:
                assert not s.ok

    async def test_other_websites_are_refused(self, live):
        c = await live.as_()
        for origin in ("https://evil.com", "null", f"{ORIGIN}.evil.com", None):
            async with listen(live, c, origin=origin) as s:
                assert not s.ok

    async def test_at_most_five_per_person(self, live):
        c = await live.as_()
        async with listen(live, c), listen(live, c), listen(live, c), listen(live, c):
            async with listen(live, c) as fifth, listen(live, c) as sixth:
                assert (fifth.ok, sixth.ok) == (True, False)
        await settle()
        async with listen(live, c) as again:  # closed ones are not counted
            assert again.ok


class TestHearing:
    async def test_the_right_people_hear_and_nobody_else(self, live):
        w = live
        owner, other = await w.as_(), await w.as_()
        north, south = await w.as_("crew", "north"), await w.as_("crew", "south")
        admin = await w.as_("admin")
        item = await w.item()
        async with (
            listen(w, owner) as a,
            listen(w, other) as b,
            listen(w, north) as n,
            listen(w, south) as s,
            listen(w, admin) as d,
        ):
            order = await w.order(owner, item)
            await north.post(f"/orders/{order['id']}/advance", json={"to": "PREPARING"})
            await settle()
            for hears in (a, n, d):
                assert [m["status"] for m in hears.got] == ["PLACED", "PREPARING"]
            assert b.got == s.got == []
            assert set(a.got[0]) == {"order_id", "canteen_id", "status"}  # no contents

    async def test_a_failed_checkout_announces_nothing(self, live):
        c, north = await live.as_(), await live.as_("crew", "north")
        item = await live.item(daily_stock=1)
        async with listen(live, north) as n:
            r = await live.checkout(c, live.cart(item, qty=2))
            assert code(r) == "ITEMS_UNAVAILABLE"
            await settle()
            assert n.got == []

    async def test_clients_cannot_join_rooms_themselves(self, live):
        c, spy, item = await live.as_(), await live.as_(), await live.item()
        async with listen(live, spy) as s:
            for event in ("join_room", "join", "enter_room"):
                await s.emit(event, {"room": "canteen:north"})
            await live.order(c, item)
            await settle()
            assert s.got == []

    async def test_order_is_saved_even_if_announcing_fails(self, live, monkeypatch):
        async def boom(*_, **__):
            raise RuntimeError("socket server down")

        monkeypatch.setattr(live.ctx.realtime.sio, "emit", boom)
        c, item = await live.as_(), await live.item()
        assert (await live.checkout(c, live.cart(item))).status_code == 201


class TestLosingAccess:
    async def test_signing_out_closes_the_socket(self, live):
        c = await live.as_()
        async with listen(live, c) as s:
            await live.ctx.realtime.recheck()
            await settle()
            assert s.connected  # nothing changed, so it stays
            await c.post("/auth/logout")
            await live.ctx.realtime.recheck()
            await settle()
            assert not s.connected

    async def test_moving_canteen_closes_the_socket(self, live):
        crew = await live.as_("crew", "north")
        async with listen(live, crew) as s:
            change = {"$set": {"canteen_id": "south"}}
            await live.db.users.update_one({"_id": crew.user["_id"]}, change)
            await live.ctx.realtime.recheck()
            await settle()
            assert not s.connected

    async def test_expired_token_closes_the_socket(self, live):
        c = await live.as_()
        async with listen(live, c) as s:
            live.after(minutes=16)
            await live.ctx.realtime.recheck()
            await settle()
            assert not s.connected


def test_rooms_are_decided_by_role():
    from app.core.roles import Actor, Role

    assert rooms_for(Actor("u", Role.CUSTOMER, None, "s")) == {"user:u"}
    assert rooms_for(Actor("u", Role.CREW, "north", "s")) == {"user:u", "canteen:north"}
    assert rooms_for(Actor("u", Role.ADMIN, None, "s")) == {"user:u", "admins"}
