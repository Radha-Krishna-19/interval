"""Weekly breaks, ratings, the wall display, public config and serving the website."""

import asyncio
from pathlib import Path

import pytest

from app.main import build

from .conftest import code
from .test_orders import otp, ready

MON = {"day": 0, "start": "10:50", "end": "11:10"}


class TestBreaks:
    async def test_saved_sorted_and_returned(self, w):
        c = await w.as_()
        late = {"day": 0, "start": "15:00", "end": "15:20"}
        r = await c.put("/auth/me/breaks", json={"breaks": [late, MON]})
        assert r.json()["user"]["breaks"] == [MON, late]
        assert (await c.get("/auth/me")).json()["user"]["breaks"] == [MON, late]

    @pytest.mark.parametrize(
        "breaks",
        [
            [MON, {"day": 0, "start": "11:00", "end": "11:30"}],
            [{"day": 0, "start": "11:10", "end": "10:50"}],
            [{"day": 7, "start": "10:50", "end": "11:10"}],
            [{"day": 0, "start": "10:50:30", "end": "11:10"}],
            [{**MON, "role": "admin"}],
            [
                {"day": d % 7, "start": f"{d // 7:02}:00", "end": f"{d // 7:02}:30"}
                for d in range(29)
            ],
        ],
    )
    async def test_nonsense_refused(self, w, breaks):
        c = await w.as_()
        assert code(await c.put("/auth/me/breaks", json={"breaks": breaks})) == "VALIDATION"

    async def test_customers_only(self, w):
        c = await w.as_("crew", "north")
        assert code(await c.put("/auth/me/breaks", json={"breaks": []})) == "FORBIDDEN"


class TestRatings:
    async def collected(self, w, c, item):
        order, crew = await w.order(c, item), await w.as_("crew", "north")
        await ready(w, crew, order)
        r = await crew.post(f"/orders/{order['id']}/collect", json={"code": otp(w, order["id"])})
        assert r.status_code == 200
        return order

    def body(self, item, stars=4):
        return {"ratings": [{"item_id": item, "stars": stars}]}

    async def test_shows_on_the_menu(self, w):
        item = await w.item()
        for stars in (5, 4):
            c = await w.as_()
            order = await self.collected(w, c, item)
            r = await c.post(f"/orders/{order['id']}/rate", json=self.body(item, stars))
            assert r.json()["order"]["rated"] is True
        [dish] = (await w.client().get("/canteens/north/menu")).json()["items"]
        assert (dish["rating"], dish["rating_count"]) == (4.5, 2)
        assert "rating_sum" not in dish

    async def test_many_taps_count_once(self, w):
        c, item = await w.as_(), await w.item()
        order = await self.collected(w, c, item)
        rs = await asyncio.gather(
            *(c.post(f"/orders/{order['id']}/rate", json=self.body(item)) for _ in range(6))
        )
        assert sorted(code(r) for r in rs if code(r) != 200) == ["ALREADY_RATED"] * 5
        assert (await w.db.menu_items.find_one({"_id": item}))["rating_count"] == 1

    async def test_only_after_collecting(self, w):
        c, item = await w.as_(), await w.item()
        order = await w.order(c, item)
        r = await c.post(f"/orders/{order['id']}/rate", json=self.body(item))
        assert code(r) == "NOT_COLLECTED"

    async def test_only_your_own_order_and_its_dishes(self, w):
        c, item, other = await w.as_(), await w.item(), await w.item()
        order = await self.collected(w, c, item)
        stranger = await w.as_()
        r = await stranger.post(f"/orders/{order['id']}/rate", json=self.body(item))
        assert code(r) == "NOT_FOUND"
        r = await c.post(f"/orders/{order['id']}/rate", json=self.body(other))
        assert code(r) == "VALIDATION"

    @pytest.mark.parametrize("stars", [0, 6, 4.5, "5", True, None])
    async def test_odd_stars(self, w, stars):
        c = await w.as_()
        r = await c.post("/orders/order_x/rate", json=self.body("item_x", stars))
        assert code(r) == "VALIDATION"


class TestWallDisplay:
    async def test_tokens_only(self, w):
        item, crew = await w.item(), await w.as_("crew", "north")
        a, b = [await w.order(await w.as_(), item) for _ in range(2)]
        await ready(w, crew, a)
        await crew.post(f"/orders/{b['id']}/advance", json={"to": "PREPARING"})
        r = await w.client().get("/canteens/north/now")
        assert r.json() == {"preparing": [b["token"]], "ready": [a["token"]]}
        assert (await w.client().get("/canteens/south/now")).json()["ready"] == []

    async def test_food_nobody_came_for_disappears(self, w):
        item, crew = await w.item(), await w.as_("crew", "north")
        order = await w.order(await w.as_(), item)
        await ready(w, crew, order)
        w.after(hours=5)
        assert (await w.client().get("/canteens/north/now")).json()["ready"] == []

    async def test_unknown_canteen(self, w):
        assert code(await w.client().get("/canteens/nope/now")) == "NOT_FOUND"


async def test_config_is_public_and_holds_no_secrets(w):
    assert (await w.client().get("/config")).json() == {
        "org_name": "Your College",
        "timezone": "Asia/Kolkata",
        "email_domains": ["students.test.edu", "test.edu"],
        "ai": False,
    }


class TestWebsite:
    @pytest.fixture
    def site(self, w, tmp_path):
        (tmp_path / "assets").mkdir()
        (tmp_path / "index.html").write_text("<title>Interval</title>")
        (tmp_path / "icon.svg").write_text("<svg/>")
        (tmp_path / "assets" / "app-1a2b.js").write_text("1")
        w.ctx.settings.web_dir = str(tmp_path)
        w.app, w.asgi = build(w.ctx)
        (tmp_path.parent / "secret.txt").write_text("outside")
        return w.client()

    async def get(self, c, path):
        return await c.get(f"http://test{path}")

    async def test_app_screens_files_and_caching(self, site):
        for path in ("/", "/orders/order_1", "/menu"):
            r = await self.get(site, path)
            assert "Interval" in r.text and r.headers["cache-control"] == "no-cache"
            assert "script-src" not in r.headers["content-security-policy"]
            assert "default-src 'self'" in r.headers["content-security-policy"]
            assert r.headers["x-frame-options"] == "DENY"
        assert (await self.get(site, "/icon.svg")).text == "<svg/>"
        r = await self.get(site, "/assets/app-1a2b.js")
        assert r.text == "1" and "immutable" in r.headers["cache-control"]
        r = await self.get(site, "/assets/gone.js")
        assert r.status_code == 404 and r.headers["cache-control"] == "no-cache"

    async def test_files_are_compressed_but_api_answers_never_are(self, w, site):
        big = "const x = 1;" * 500
        (Path(w.ctx.settings.web_dir) / "assets" / "big.js").write_text(big)
        r = await self.get(site, "/assets/big.js")
        assert r.headers["content-encoding"] == "gzip" and r.text == big
        for _ in range(30):
            await w.item()
        r = await site.get("/canteens/north/menu")
        assert len(r.content) > 5000 and "content-encoding" not in r.headers

    async def test_api_is_untouched(self, site):
        r = await site.get("/nope")
        assert r.status_code == 404 and r.json()["error"]
        r = await site.get("/canteens")
        assert r.headers["cache-control"] == "no-store"
        assert "default-src 'none'" in r.headers["content-security-policy"]

    @pytest.mark.parametrize(
        "path",
        [
            "/../secret.txt",
            "/%2e%2e/secret.txt",
            "/assets/..%2f..%2fsecret.txt",
            "/..%5csecret.txt",
        ],
    )
    async def test_cannot_climb_out_of_the_folder(self, site, path):
        assert "outside" not in (await self.get(site, path)).text

    def test_missing_build_stops_the_app(self, w, tmp_path):
        w.ctx.settings.web_dir = str(tmp_path)
        with pytest.raises(RuntimeError):
            build(w.ctx)
