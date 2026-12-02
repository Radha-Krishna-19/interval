"""A REAL MongoDB for tests: races and transactions can't be tested against a fake."""

import os
import shutil
import socket
import tempfile
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
import pytest_asyncio

from app.core.config import Settings
from app.core.context import Ctx
from app.core.db import connect, ensure_indexes
from app.core.mailer import MemoryMailer
from app.core.security import hash_password
from app.main import build
from scripts.local_db import start

ORIGIN = "http://localhost:3000"
PASSWORD = "correct-horse-battery"
ALL_WEEK = [{"day": d, "open": "08:00", "close": "22:00"} for d in range(7)]


@pytest.fixture(scope="session")
def mongo_url():
    if url := os.environ.get("TEST_MONGO_URL"):
        yield url
        return
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    folder = Path(tempfile.mkdtemp(prefix="iv-test-"))
    process, url = start(port, folder)
    yield url
    process.kill()
    process.wait()
    shutil.rmtree(folder, ignore_errors=True)


class World:
    """A small college: two canteens, some dishes, and people with every role."""

    def __init__(self, ctx, app, asgi):
        self.ctx, self.app, self.asgi, self.db = ctx, app, asgi, ctx.db
        self.mail = ctx.mailer.outbox
        self.time = datetime(2026, 12, 1, 3, 30, tzinfo=UTC)  # Tuesday 09:00 in India
        ctx.now = lambda: self.time
        self._hash = None

    def client(self) -> httpx.AsyncClient:
        transport = httpx.ASGITransport(app=self.asgi, raise_app_exceptions=False)
        headers = {"origin": ORIGIN}
        return httpx.AsyncClient(transport=transport, base_url="http://test/api", headers=headers)

    def after(self, **kw):
        self.time += timedelta(**kw)

    async def user(self, role="customer", canteen=None, email=None, **extra) -> dict:
        self._hash = self._hash or await hash_password(PASSWORD, 4)
        doc = {
            "_id": f"user_{uuid4().hex}",
            "email": email or f"{uuid4().hex[:8]}@students.test.edu",
            "name": role.title(),
            "role": role,
            "group": "student" if role == "customer" else None,
            "canteen_id": canteen,
            "password_hash": self._hash,
            "active": True,
            "no_shows": 0,
            "checkouts": 0,
            **extra,
        }
        await self.db.users.insert_one(doc)
        return doc

    async def sign_in(self, user) -> httpx.AsyncClient:
        c = self.client()
        r = await c.post("/auth/login", json={"email": user["email"], "password": PASSWORD})
        assert r.status_code == 200, r.text
        c.user = user
        return c

    async def as_(self, role="customer", canteen=None, **extra) -> httpx.AsyncClient:
        return await self.sign_in(await self.user(role, canteen, **extra))

    async def canteen(self, cid, **extra):
        await self.db.canteens.insert_one(
            {
                "_id": cid,
                "name": cid.title(),
                "description": "",
                "image_url": None,
                "hours": ALL_WEEK,
                "holidays": [],
                "kitchen_lanes": 3,
                "max_wait_minutes": 25,
                "orders_paused": False,
                "active": True,
                "created_at": self.time,
                **extra,
            }
        )

    async def item(self, cid="north", price=60, **extra) -> str:
        doc = {
            "_id": f"item_{uuid4().hex}",
            "canteen_id": cid,
            "name": "Dosa",
            "description": "",
            "category": "Breakfast",
            "price": price,
            "food_type": "veg",
            "note": "",
            "image_url": None,
            "prep_minutes": 5,
            "daily_stock": None,
            "available": True,
            "archived": False,
            "created_at": self.time,
            **extra,
        }
        await self.db.menu_items.insert_one(doc)
        return doc["_id"]

    def cart(self, item, cid="north", qty=1, **extra) -> dict:
        return {
            "canteen_id": cid,
            "items": [{"item_id": item, "qty": qty}],
            **extra,
        }

    async def checkout(self, client, *parts, key=None):
        headers = {"idempotency-key": key or uuid4().hex}
        body = {"orders": list(parts)}
        return await client.post("/orders/checkout", json=body, headers=headers)

    async def order(self, client, item, pay=True, **kw) -> dict:
        """Checkout AND pay (the usual case). pay=False leaves it waiting as PAYING."""
        r = await self.checkout(client, self.cart(item, **kw))
        assert r.status_code == 201, r.text
        if not pay:
            return r.json()["orders"][0]
        return (await self.pay(client, r.json()["payment"]))["orders"][0]

    async def pay(self, client, payment) -> dict:
        """The pretend gateway's Pay button, then the same confirm a real payment uses."""
        signed = (await client.post(f"/payments/{payment['id']}/test-pay")).json()
        r = await client.post(f"/payments/{payment['id']}/confirm", json=signed)
        assert r.status_code == 200, r.text
        return r.json()

    async def stock_used(self, item) -> int:
        doc = await self.db.counters.find_one({"_id": f"stock:{item}:2026-12-01"})
        return doc["n"] if doc else 0

    def token(self) -> str:
        return self.mail[-1]["text"].split("#token=")[1]


@asynccontextmanager
async def make_world(url):
    settings = Settings(
        _env_file=None,
        env="test",
        mongo_url=url,
        db_name=f"t_{uuid4().hex[:12]}",
        secret_key="test-secret-test-secret-test-secret-1",
        email_domains="students.test.edu=student,test.edu=faculty",
        web_origins=ORIGIN,
    )
    client = connect(url)
    ctx = Ctx(settings, client[settings.db_name], client, MemoryMailer())
    app, asgi = build(ctx)
    await ensure_indexes(ctx.db)
    world = World(ctx, app, asgi)
    await world.canteen("north")
    await world.canteen("south")
    yield world
    await client.drop_database(settings.db_name)
    await client.close()


@pytest_asyncio.fixture
async def w(mongo_url):
    async with make_world(mongo_url) as world:
        yield world


def code(r):
    """The error code, or the status when it worked."""
    return r.json()["error"]["code"] if r.status_code >= 400 else r.status_code
