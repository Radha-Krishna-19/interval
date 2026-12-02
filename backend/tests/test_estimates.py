"""The ready-time estimate learns from the kitchen and reports its own accuracy."""

from datetime import timedelta
from uuid import uuid4

from app.services.queue import percentile, window

NO_HISTORY = {"minutes": {}, "early": None, "late": None}


async def cooked(w, item, took, n=1, late_by=0.0, ago_h=2):
    """Past orders of `item` that took `took` minutes from 'start cooking' to 'ready'."""
    for _ in range(n):
        start = w.time - timedelta(hours=ago_h)
        ready = start + timedelta(minutes=took)
        await w.db.orders.insert_one(
            {
                "_id": f"order_{uuid4().hex}",
                "customer_id": "user_past",
                "idempotency_key": uuid4().hex,
                "canteen_id": "north",
                "items": [],
                "total": 10,
                "status": "COLLECTED",
                "key_item": item,
                "history": [{"status": "PREPARING", "at": start}],
                "ready_at": ready,
                "ready_by": ready - timedelta(minutes=late_by),
                "ready_high": ready - timedelta(minutes=late_by) + timedelta(minutes=3),
                "created_at": start,
            }
        )


async def quote(w, item):
    c = await w.as_()
    r = await c.post("/orders/quote", json={"orders": [w.cart(item)]})
    assert r.status_code == 200, r.text
    return r.json()["orders"][0]


class TestLearning:
    async def test_the_managers_number_until_there_is_enough_data(self, w):
        dosa = await w.item(prep_minutes=5)
        await cooked(w, dosa, took=12, n=4)
        assert (await quote(w, dosa))["ready_in"] == 5

    async def test_then_what_the_kitchen_really_took(self, w):
        dosa = await w.item(prep_minutes=5)
        await cooked(w, dosa, took=12, n=4)
        await cooked(w, dosa, took=11, n=1)
        assert (await quote(w, dosa))["ready_in"] == 12  # median of 12,12,12,12,11

    async def test_forgotten_taps_and_old_data_are_ignored(self, w):
        dosa = await w.item(prep_minutes=5)
        await cooked(w, dosa, took=300, n=6)  # nobody tapped "ready" for 5 hours
        await cooked(w, dosa, took=12, n=6, ago_h=24 * 20)  # three weeks ago
        assert (await quote(w, dosa))["ready_in"] == 5

    async def test_the_slowest_dish_decides_and_is_what_it_learns_from(self, w):
        c = await w.as_()
        dosa, tea = await w.item(prep_minutes=6), await w.item(prep_minutes=2)
        part = w.cart(dosa)
        part["items"].append({"item_id": tea, "qty": 1})
        order = (await w.checkout(c, part)).json()["orders"][0]
        doc = await w.db.orders.find_one({"_id": order["id"]})
        assert (doc["key_item"], doc["cook_minutes"]) == (dosa, 6)


class TestRange:
    def test_a_modest_band_without_history(self):
        assert window(10, NO_HISTORY) == (8, 13)
        assert window(1, NO_HISTORY) == (1, 3)

    def test_the_band_comes_from_past_errors(self):
        learnt = {"minutes": {}, "early": -1.5, "late": 4.2}
        assert window(10, learnt) == (8, 15)

    def test_percentile_is_nearest_rank(self):
        values = list(range(1, 21))
        assert (percentile(values, 0.15), percentile(values, 0.85)) == (3, 17)

    async def test_a_kitchen_that_runs_late_gets_a_wider_later_range(self, w):
        dosa = await w.item(prep_minutes=5)
        await cooked(w, dosa, took=5, n=10, late_by=4)
        q = await quote(w, dosa)
        assert (q["ready_low_in"], q["ready_in"], q["ready_high_in"]) == (5, 5, 9)


class TestLive:
    async def test_warned_before_walking_over(self, w):
        await w.db.canteens.update_one({"_id": "north"}, {"$set": {"kitchen_lanes": 1}})
        first, mine = await w.item(prep_minutes=6), await w.item(prep_minutes=4)
        a = await w.order(await w.as_(), first)
        w.after(seconds=5)
        c = await w.as_()
        b = await w.order(c, mine)
        assert (await c.get(f"/orders/{b['id']}")).json()["order"]["running_late_by"] == 0
        # the order ahead turned out to be much slower than anyone thought
        await w.db.orders.update_one({"_id": a["id"]}, {"$set": {"cook_minutes": 25}})
        got = (await c.get(f"/orders/{b['id']}")).json()["order"]
        assert got["running_late_by"] == 25 + 4 - (6 + 4 + 3)  # past the range's end
        assert got["late"] is False  # not late YET: this is the early warning


class TestAccuracy:
    async def test_the_estimate_reports_how_often_it_was_right(self, w):
        dosa = await w.item(prep_minutes=5)
        await cooked(w, dosa, took=5, n=3, late_by=0)  # inside the range
        await cooked(w, dosa, took=5, n=1, late_by=5)  # 5 min late: past the +3 end
        m = await w.as_("manager", "north")
        r = (await m.get("/reports/insights")).json()
        assert r["estimate"] == {"orders": 4, "on_time": 3, "share": 0.75}
