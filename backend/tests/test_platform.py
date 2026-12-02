"""Settings, middleware, CLI and the default-deny rule."""

import pytest
from pydantic import ValidationError

from app.cli import create_admin, seed
from app.core.config import Settings
from app.core.errors import AppError
from app.core.ratelimit import RateLimiter
from app.services import catalog

from .conftest import code

GOOD = {
    "_env_file": None,
    "env": "production",
    "mongo_url": "mongodb://x",
    "secret_key": "q8Zr2nVw7LtYb4KxPd9McHs3GfJu6EaT",
    "email_domains": "a.edu=student",
    "web_origins": "https://eat.a.edu",
    "smtp_host": "smtp.a.edu",
    "mail_from": "eat@a.edu",
}


class TestSettings:
    def test_good(self):
        assert Settings(**GOOD).domain_groups == {"a.edu": "student"}

    @pytest.mark.parametrize(
        "change",
        [
            {"secret_key": "default_secret"},
            {"secret_key": "a" * 40},
            {"secret_key": "change-me-to-a-long-random-string"},
            {"web_origins": "*"},
            {"web_origins": "http://eat.a.edu"},
            {"web_origins": ""},
            {"email_domains": ""},
            {"email_domains": "a.edu"},
            {"timezone": "Mars/Base"},
            {"smtp_host": ""},
        ],
    )
    def test_unsafe_settings_stop_the_app(self, change):
        with pytest.raises((ValidationError, KeyError)):
            Settings(**{**GOOD, **change})


class TestMiddleware:
    @pytest.mark.parametrize(
        "origin", ["https://evil.com", "", "null", "http://localhost:3000.evil.com"]
    )
    async def test_other_sites_cannot_post(self, w, origin):
        r = await w.client().post("/auth/logout", headers={"origin": origin})
        assert code(r) == "BAD_ORIGIN"

    async def test_security_headers_everywhere_even_on_errors(self, w):
        for path in ("/canteens", "/nope", "/auth/me"):
            h = (await w.client().get(path)).headers
            assert h["x-content-type-options"] == "nosniff"
            assert "frame-ancestors 'none'" in h["content-security-policy"]
            assert h["x-request-id"]

    async def test_huge_bodies_refused(self, w):
        assert code(await w.client().post("/auth/login", content=b"x" * 200_000)) == "TOO_LARGE"

    async def test_huge_bodies_without_a_length_refused(self, w):
        async def chunks():
            for _ in range(20):
                yield b"x" * 10_000

        headers = {"content-type": "application/json"}
        r = await w.client().post("/auth/login", content=chunks(), headers=headers)
        assert code(r) == "TOO_LARGE"

    async def test_unexpected_errors_hide_details(self, w, monkeypatch):
        async def boom(*_):
            raise RuntimeError("secret database detail")

        monkeypatch.setattr(catalog, "list_canteens", boom)
        r = await w.client().get("/canteens")
        assert code(r) == "INTERNAL" and "secret" not in r.text
        assert r.headers["x-content-type-options"] == "nosniff"

    async def test_health(self, w):
        assert (await w.client().get("/health")).json() == {"ok": True}


class TestDefaultDeny:
    PUBLIC = {
        ("GET", "/api/health"),
        ("GET", "/api/canteens"),
        ("GET", "/api/canteens/{canteen_id}/menu"),
        ("GET", "/api/config"),
        ("GET", "/api/canteens/{canteen_id}/combos"),
        ("GET", "/api/canteens/{canteen_id}/now"),
        ("GET", "/api/canteens/{canteen_id}/kitchen"),
        ("POST", "/api/auth/register"),
        ("POST", "/api/auth/complete"),
        ("POST", "/api/auth/login"),
        ("POST", "/api/auth/mfa/verify"),  # guarded by the 5-minute ticket instead
        ("POST", "/api/auth/refresh"),
        ("POST", "/api/auth/logout"),
        ("POST", "/api/auth/forgot-password"),
        ("POST", "/api/auth/reset-password"),
    }

    async def test_every_route_not_on_the_public_list_needs_a_login(self, w):
        """A new route that forgets its guard fails THIS test."""
        spec = w.app.openapi()["paths"]
        routes = {(m.upper(), p) for p, ops in spec.items() for m in ops}
        assert routes >= self.PUBLIC and len(routes) > 30
        for method, path in routes - self.PUBLIC:
            url = path.removeprefix("/api").replace("{", "").replace("}", "").replace("_", "-")
            r = await w.client().request(method, url, json={})
            assert r.status_code == 401, (method, path, r.status_code, r.text)


class TestRateLimiter:
    def test_window_and_memory_cap(self):
        now = [0.0]
        r = RateLimiter(lambda: now[0])
        r.MAX_KEYS = 100
        for _ in range(3):
            r.hit("a", 3, 60)
        with pytest.raises(AppError):
            r.hit("a", 3, 60)
        now[0] = 61
        r.hit("a", 3, 60)
        for i in range(1000):
            r.hit(f"k{i}", 3, 60)
        assert len(r._hits) <= 101


class TestCli:
    async def test_create_admin_then_sign_in(self, w):
        assert "created" in await create_admin(w.db, "boss@test.edu", "violet-lantern-ocean")
        assert "already" in await create_admin(w.db, "boss@test.edu", "violet-lantern-ocean")
        body = {"email": "boss@test.edu", "password": "violet-lantern-ocean"}
        r = await w.client().post("/auth/login", json=body)
        assert r.json()["user"]["role"] == "admin"

    async def test_weak_admin_password_refused(self, w):
        with pytest.raises(ValidationError):
            await create_admin(w.db, "boss@test.edu", "short")

    async def test_seed_refuses_production_and_existing_data(self, w):
        assert "Refused" in await seed(w.db, Settings(**GOOD))
        assert "already" in await seed(w.db, w.ctx.settings)

    async def test_seed_works_through_the_api(self, w):
        await w.db.canteens.delete_many({})
        assert "Seeded" in await seed(w.db, w.ctx.settings)
        c = w.client()
        assert len((await c.get("/canteens")).json()["canteens"]) == 3
        assert len((await c.get("/canteens/sopanam/menu")).json()["items"]) > 3
        r = await c.post(
            "/auth/login",
            json={"email": "student@demo.example.com", "password": "demo-canteen-123"},
        )
        assert r.status_code == 200
