import pytest

from .conftest import code
from .test_orders import ready

DISH = {"name": "Idli", "category": "Breakfast", "price": 20, "food_type": "veg"}
HOURS = {"day": 1, "open": "09:30", "close": "10:30"}


class TestCanteens:
    async def test_public_list_hides_closed_canteens(self, w):
        await w.db.canteens.update_one({"_id": "south"}, {"$set": {"active": False}})
        c = w.client()
        assert [x["id"] for x in (await c.get("/canteens")).json()["canteens"]] == ["north"]
        assert code(await c.get("/canteens/south/menu")) == "NOT_FOUND"
        admin = await w.as_("admin")
        assert len((await admin.get("/admin/canteens")).json()["canteens"]) == 2

    async def test_only_admin_creates(self, w):
        body = {"id": "east", "name": "East", "hours": [HOURS], "holidays": ["2026-12-25"]}
        assert code(await (await w.as_("manager", "north")).post("/canteens", json=body)) == (
            "FORBIDDEN"
        )
        admin = await w.as_("admin")
        r = await admin.post("/canteens", json=body)
        assert r.status_code == 201 and r.json()["canteen"]["hours"] == [HOURS]
        assert code(await admin.post("/canteens", json=body)) == "ID_TAKEN"

    async def test_manager_changes_own_canteen_only(self, w):
        m = await w.as_("manager", "north")
        ok = await m.patch("/canteens/north", json={"kitchen_lanes": 5})
        assert ok.json()["canteen"]["kitchen_lanes"] == 5
        assert code(await m.patch("/canteens/south", json={"kitchen_lanes": 5})) == "NOT_FOUND"
        assert code(await m.patch("/canteens/north", json={"active": False})) == "FORBIDDEN"

    async def test_patch_leaves_other_fields_alone(self, w):
        admin = await w.as_("admin")
        before = await w.db.canteens.find_one({"_id": "north"})
        await admin.patch("/canteens/north", json={"name": "New"})
        after = await w.db.canteens.find_one({"_id": "north"})
        assert after == {**before, "name": "New"}

    @pytest.mark.parametrize(
        "body",
        [
            {},
            {"name": None},
            {"hours": None},
            {"kitchen_lanes": 0},
            {"max_wait_minutes": 2},
            {"slot_minutes": 10},
            {"hours": [{"day": 7, "open": "09:00", "close": "10:00"}]},
            {"hours": [{"day": 1, "open": "10:00", "close": "09:00"}]},
            {"hours": [HOURS, {"day": 1, "open": "10:00", "close": "11:00"}]},
            {"hours": [{"day": 1, "open": "09:00:30", "close": "10:00"}]},
            {"image_url": "javascript:alert(1)"},
            {"image_url": "http://plain.example/x.png"},
            {"_id": "other"},
            {"$set": {"active": False}},
            {"name": "bad\x00name"},
        ],
    )
    async def test_bad_changes_refused(self, w, body):
        admin = await w.as_("admin")
        assert code(await admin.patch("/canteens/north", json=body)) == "VALIDATION"

    async def test_crew_can_pause_own_canteen_only(self, w):
        crew = await w.as_("crew", "north")
        r = await crew.post("/canteens/north/pause", json={"paused": True})
        assert r.json()["canteen"]["open_now"] is False
        assert code(await crew.post("/canteens/south/pause", json={"paused": True})) == "NOT_FOUND"
        assert code(await crew.patch("/canteens/north", json={"name": "x"})) == "FORBIDDEN"


class TestKitchenQueue:
    """The menu page's "6 orders ahead, about 12 min": from the real queue."""

    async def kitchen(self, w):
        return (await w.client().get("/canteens/north/kitchen")).json()

    async def test_empty_kitchen(self, w):
        assert await self.kitchen(w) == {
            "orders_paused": False,
            "ahead": 0,
            "wait_minutes": 0,
            "busy": False,
        }

    async def test_wait_is_the_cooking_ahead_shared_by_the_lanes(self, w):
        c, dosa = await w.as_(), await w.item(prep_minutes=5)
        for _ in range(2):
            await w.order(await w.as_(), dosa)
        await w.order(c, dosa)
        # three orders of 5 minutes, three lanes: 5 minutes before a new one starts
        assert (await self.kitchen(w))["ahead"] == 3
        assert (await self.kitchen(w))["wait_minutes"] == 5

    async def test_started_orders_count_only_what_is_left(self, w):
        crew, dosa = await w.as_("crew", "north"), await w.item(prep_minutes=9)
        order = await w.order(await w.as_(), dosa)
        await crew.post(f"/orders/{order['id']}/advance", json={"to": "PREPARING"})
        w.after(minutes=6)
        assert (await self.kitchen(w))["wait_minutes"] == 1  # 3 left, shared by 3 lanes

    async def test_ready_orders_are_out_of_the_kitchen(self, w):
        dosa, crew = await w.item(prep_minutes=9), await w.as_("crew", "north")
        order = await w.order(await w.as_(), dosa)
        await ready(w, crew, order)
        assert (await self.kitchen(w))["ahead"] == 0


class TestMenu:
    async def test_manager_adds_edits_and_removes(self, w):
        m = await w.as_("manager", "north")
        r = await m.post("/canteens/north/menu", json={**DISH, "daily_stock": 5})
        item = r.json()["item"]
        assert r.status_code == 201 and item["stock_left"] == 5
        r = await m.patch(f"/menu/{item['id']}", json={"price": 25})
        assert (r.json()["item"]["price"], r.json()["item"]["daily_stock"]) == (25, 5)
        r = await m.patch(f"/menu/{item['id']}", json={"daily_stock": None})
        assert r.json()["item"]["stock_left"] is None  # null means unlimited here
        assert (await m.delete(f"/menu/{item['id']}")).status_code == 204
        assert (await w.client().get("/canteens/north/menu")).json()["items"] == []
        assert await w.db.menu_items.count_documents({}) == 1  # hidden, not erased

    async def test_another_canteens_dish_is_invisible(self, w):
        m, item = await w.as_("manager", "south"), await w.item("north")
        assert code(await m.patch(f"/menu/{item}", json={"price": 1})) == "NOT_FOUND"
        assert code(await m.delete(f"/menu/{item}")) == "NOT_FOUND"
        assert code(await m.post("/canteens/north/menu", json=DISH)) == "NOT_FOUND"

    async def test_crew_only_toggles_and_counts(self, w):
        crew, item = await w.as_("crew", "north"), await w.item()
        assert code(await crew.patch(f"/menu/{item}", json={"price": 1})) == "FORBIDDEN"
        r = await crew.post(f"/menu/{item}/availability", json={"available": False})
        assert r.json()["item"]["sold_out"] is True

    @pytest.mark.parametrize(
        "change",
        [
            {"price": 0},
            {"price": -5},
            {"price": 19.5},
            {"price": "20"},
            {"price": True},
            {"name": "   "},
            {"food_type": "vegan"},
            {"allergens": ["nuts"]},
            {"prep_minutes": 0},
            {"prep_minutes": 61},
            {"daily_stock": -1},
            {"canteen_id": "south"},
            {"nutrition": {"calories": 1}},
            {"note": "x" * 121},
        ],
    )
    async def test_bad_dishes_refused(self, w, change):
        m = await w.as_("manager", "north")
        assert code(await m.post("/canteens/north/menu", json={**DISH, **change})) == "VALIDATION"

    async def test_counter_sales_share_the_stock(self, w):
        crew, item = await w.as_("crew", "north"), await w.item(daily_stock=3)
        r = await crew.post(f"/menu/{item}/counter-sale", json={"qty": 2})
        assert r.json()["item"]["stock_left"] == 1
        r = await crew.post(f"/menu/{item}/counter-sale", json={"qty": 2})
        assert code(r) == "NOT_ENOUGH_STOCK"

    async def test_stock_starts_again_tomorrow(self, w):
        crew, item = await w.as_("crew", "north"), await w.item(daily_stock=3)
        await crew.post(f"/menu/{item}/counter-sale", json={"qty": 3})
        w.after(days=1)
        [dish] = (await w.client().get("/canteens/north/menu")).json()["items"]
        assert dish["stock_left"] == 3
