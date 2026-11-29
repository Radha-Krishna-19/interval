import pytest

from .conftest import code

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
        ok = await m.patch("/canteens/north", json={"slot_capacity": 5})
        assert ok.json()["canteen"]["slot_capacity"] == 5
        assert code(await m.patch("/canteens/south", json={"slot_capacity": 5})) == "NOT_FOUND"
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
            {"slot_minutes": 7},
            {"slot_capacity": 0},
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


class TestSlots:
    async def starts(self, w):
        body = (await w.client().get("/canteens/north/slots")).json()
        return [s["start"][11:16] for s in body["slots"]]  # UTC; India is +05:30

    async def test_lead_time_and_closing_time(self, w):
        hours = [{"day": 1, "open": "08:45", "close": "09:35"}]  # it is 09:00
        await w.db.canteens.update_one({"_id": "north"}, {"$set": {"hours": hours}})
        # 09:10 is too soon? no: exactly 10 minutes away is allowed. 09:25-09:35 still fits.
        assert await self.starts(w) == ["03:45", "03:55"]  # 09:15 and 09:25

    async def test_exactly_the_lead_time_is_allowed(self, w):
        hours = [{"day": 1, "open": "09:10", "close": "09:20"}]
        await w.db.canteens.update_one({"_id": "north"}, {"$set": {"hours": hours}})
        assert await self.starts(w) == ["03:40"]
        w.after(seconds=1)
        assert await self.starts(w) == []

    async def test_holiday_and_wrong_day(self, w):
        await w.db.canteens.update_one({"_id": "north"}, {"$set": {"holidays": ["2026-12-01"]}})
        assert await self.starts(w) == []
        hours = [{"day": 2, "open": "08:00", "close": "22:00"}]  # Wednesday only
        change = {"$set": {"holidays": [], "hours": hours}}
        await w.db.canteens.update_one({"_id": "north"}, change)
        assert await self.starts(w) == []

    async def test_the_day_is_the_local_day_not_utc(self, w):
        hours = [{"day": 2, "open": "00:30", "close": "00:50"}]  # Wednesday 00:30 India
        await w.db.canteens.update_one({"_id": "north"}, {"$set": {"hours": hours}})
        w.after(hours=15, minutes=15)  # Wed 00:15 in India, but still TUESDAY in UTC
        assert await self.starts(w) == ["19:00", "19:10"]

    async def test_remaining_places_shown(self, w):
        c = await w.as_()
        await w.order(c, await w.item())
        body = (await c.get("/canteens/north/slots")).json()
        slot = next(s for s in body["slots"] if s["start"].startswith("2026-12-01T07:00"))
        assert slot["left"] == 19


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
            {"allergens": ["uranium"]},
            {"daily_stock": -1},
            {"canteen_id": "south"},
            {"nutrition": {"calories": 1}},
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


class TestAssistant:
    async def test_only_suggests_dishes_you_can_order(self, w):
        c = await w.as_()
        await w.item(name="Pongal", available=False)
        good = await w.item(name="Curd Rice")
        r = (await c.post("/assistant/mood", json={"text": "exam stress"})).json()
        assert [i["item_id"] for i in r["items"]] == [good]
        assert "not medical advice" in r["note"]

    async def test_week_plan_with_and_without_dishes(self, w):
        c = await w.as_()
        r = (await c.post("/assistant/week", json={})).json()
        assert r["plan"]["monday"] == {}
        food = {"calories": 300, "protein": 12, "carbs": 40, "fat": 5, "fiber": 4}
        item = await w.item(nutrition=food)
        r = (await c.post("/assistant/week", json={"protein_goal": 90})).json()
        assert r["plan"]["monday"]["breakfast"]["item_id"] == item
