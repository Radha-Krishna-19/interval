import asyncio
from uuid import uuid4

import pytest

from app.core.security import pickup_code

from .conftest import code


def otp(w, order_id):
    return pickup_code(w.ctx.settings.secret_key, order_id)


async def ready(w, crew, order):
    for to in ("PREPARING", "READY"):
        r = await crew.post(f"/orders/{order['id']}/advance", json={"to": to})
        assert r.status_code == 200, r.text


class TestCheckout:
    async def test_price_comes_from_the_database(self, w):
        c, item = await w.as_(), await w.item(price=60)
        r = await w.checkout(c, w.cart(item, qty=2))
        assert r.json()["orders"][0]["total"] == 120

    @pytest.mark.parametrize("extra", [{"total": 1}, {"price": 1}, {"customer_id": "user_x"}])
    async def test_client_cannot_send_prices_or_owners(self, w, extra):
        c, item = await w.as_(), await w.item()
        assert code(await w.checkout(c, w.cart(item, **extra))) == "VALIDATION"
        part = w.cart(item)
        part["items"][0] |= {"price": 1}
        assert code(await w.checkout(c, part)) == "VALIDATION"

    @pytest.mark.parametrize("qty", [0, -1, 11, 1.5, "2", True, None])
    async def test_odd_quantities(self, w, qty):
        c, item = await w.as_(), await w.item()
        assert code(await w.checkout(c, w.cart(item, qty=qty))) == "VALIDATION"

    async def test_duplicate_lines_and_canteens_refused(self, w):
        c, item = await w.as_(), await w.item()
        part = w.cart(item)
        part["items"] *= 2
        assert code(await w.checkout(c, part)) == "VALIDATION"
        assert code(await w.checkout(c, w.cart(item), w.cart(item))) == "VALIDATION"

    async def test_later_price_change_does_not_touch_the_order(self, w):
        c, item = await w.as_(), await w.item(price=60)
        order = await w.order(c, item)
        await w.db.menu_items.update_one({"_id": item}, {"$set": {"price": 999}})
        got = (await c.get(f"/orders/{order['id']}")).json()["order"]
        assert (got["total"], got["items"][0]["price"]) == (60, 60)

    async def test_two_canteens_in_one_cart(self, w):
        c, a, b = await w.as_(), await w.item("north"), await w.item("south")
        r = await w.checkout(c, w.cart(a), w.cart(b, cid="south"))
        assert [o["canteen_id"] for o in r.json()["orders"]] == ["north", "south"]

    async def test_one_bad_half_undoes_everything(self, w):
        c = await w.as_()
        a, b = await w.item("north", daily_stock=5), await w.item("south", daily_stock=1)
        r = await w.checkout(c, w.cart(a), w.cart(b, cid="south", qty=2))
        assert code(r) == "ITEMS_UNAVAILABLE"
        assert await w.db.orders.count_documents({}) == 0
        assert await w.stock_used(a) == 0

    async def test_item_from_another_canteen_refused(self, w):
        c, item = await w.as_(), await w.item("south")
        assert code(await w.checkout(c, w.cart(item, cid="north"))) == "ITEMS_UNAVAILABLE"

    @pytest.mark.parametrize("change", [{"available": False}, {"archived": True}])
    async def test_unavailable_items(self, w, change):
        c, item = await w.as_(), await w.item(**change)
        assert code(await w.checkout(c, w.cart(item))) == "ITEMS_UNAVAILABLE"

    async def test_no_pickup_time_can_be_sent(self, w):
        c, item = await w.as_(), await w.item()
        part = w.cart(item, slot_start="2026-12-01T12:30:00+05:30")
        assert code(await w.checkout(c, part)) == "VALIDATION"

    @pytest.mark.parametrize(
        "change",
        [
            {"holidays": ["2026-12-01"]},
            {"hours": [{"day": 2, "open": "08:00", "close": "22:00"}]},  # Wednesday only
            {"hours": [{"day": 1, "open": "09:30", "close": "22:00"}]},  # opens at 09:30
            {"hours": [{"day": 1, "open": "08:00", "close": "09:00"}]},  # closed AT 09:00
        ],
    )
    async def test_closed_canteen(self, w, change):
        c, item = await w.as_(), await w.item()
        await w.db.canteens.update_one({"_id": "north"}, {"$set": change})
        assert code(await w.checkout(c, w.cart(item))) == "CANTEEN_CLOSED"

    async def test_the_day_is_the_local_day_not_utc(self, w):
        hours = [{"day": 2, "open": "00:00", "close": "01:00"}]  # Wednesday after midnight
        await w.db.canteens.update_one({"_id": "north"}, {"$set": {"hours": hours}})
        item = await w.item()
        w.after(hours=15, minutes=15)  # Wed 00:15 in India, still TUESDAY in UTC
        c = await w.as_()
        assert code(await w.checkout(c, w.cart(item))) == 201

    async def test_ready_by_is_honest(self, w):
        c, item = await w.as_(), await w.item(prep_minutes=6)
        slow = await w.item(prep_minutes=10)
        first = await w.order(c, item)
        assert first["ready_by"].startswith("2026-12-01T03:36")  # empty kitchen: 6 minutes
        part = w.cart(item)
        part["items"].append({"item_id": slow, "qty": 1})
        second = (await w.checkout(c, part)).json()["orders"][0]
        # 6 min of cooking ahead over 3 lanes = 2, then its slowest dish, 10
        assert second["ready_by"].startswith("2026-12-01T03:42")

    async def test_running_late_is_shown(self, w):
        c, item = await w.as_(), await w.item(prep_minutes=6)
        order = await w.order(c, item)
        # no history yet: 6 min promised as a 5-8 min range; late only after the range ends
        assert (order["ready_low"][11:16], order["ready_high"][11:16]) == ("03:35", "03:38")
        assert order["late"] is False
        w.after(minutes=7)
        assert (await c.get(f"/orders/{order['id']}")).json()["order"]["late"] is False
        w.after(minutes=1, seconds=1)
        assert (await c.get(f"/orders/{order['id']}")).json()["order"]["late"] is True

    async def test_paused_canteen(self, w):
        c, item = await w.as_(), await w.item()
        await w.db.canteens.update_one({"_id": "north"}, {"$set": {"orders_paused": True}})
        assert code(await w.checkout(c, w.cart(item))) == "CANTEEN_PAUSED"

    @pytest.mark.parametrize(
        "role,canteen", [("crew", "north"), ("manager", "north"), ("admin", None)]
    )
    async def test_staff_do_not_order(self, w, role, canteen):
        c, item = await w.as_(role, canteen), await w.item()
        assert code(await w.checkout(c, w.cart(item))) == "FORBIDDEN"

    async def test_quote_matches_checkout_and_changes_nothing(self, w):
        c, item = await w.as_(), await w.item(price=45, daily_stock=2)
        body = {"orders": [w.cart(item, qty=2)]}
        assert (await c.post("/orders/quote", json=body)).json()["total"] == 90
        assert await w.stock_used(item) == 0
        body = {"orders": [w.cart(item, qty=3)]}
        assert code(await c.post("/orders/quote", json=body)) == "ITEMS_UNAVAILABLE"

    async def test_token_numbers_count_up_per_canteen(self, w):
        c = await w.as_()
        a, b = await w.item("north"), await w.item("south")
        tokens = [(await w.order(c, a))["token"], (await w.order(c, a))["token"]]
        tokens.append((await w.order(c, b, cid="south"))["token"])
        assert tokens == [1, 2, 1]


class TestRaces:
    async def test_last_dish_goes_to_exactly_one_person(self, w):
        item = await w.item(daily_stock=1)
        people = [await w.as_() for _ in range(12)]
        rs = await asyncio.gather(*[w.checkout(c, w.cart(item)) for c in people])
        codes = [code(r) for r in rs]
        assert codes.count(201) == 1 and codes.count("ITEMS_UNAVAILABLE") == 11
        assert await w.stock_used(item) == 1

    async def test_an_overloaded_kitchen_says_no(self, w):
        # 10 min each, 2 lanes, 25 min limit: orders 1-4 fit (wait 0, 5, 10, 15 + 10),
        # the 5th would wait 20 + 10 = 30 minutes.
        change = {"kitchen_lanes": 2, "max_wait_minutes": 25}
        await w.db.canteens.update_one({"_id": "north"}, {"$set": change})
        item = await w.item(prep_minutes=10)
        people = [await w.as_() for _ in range(12)]
        rs = await asyncio.gather(*[w.checkout(c, w.cart(item)) for c in people])
        codes = [code(r) for r in rs]
        assert codes.count(201) == 4 and codes.count("KITCHEN_BUSY") == 8
        busy = next(r for r in rs if code(r) == "KITCHEN_BUSY").json()["error"]
        assert busy["details"] == [{"canteen_id": "north", "wait_minutes": 20}]
        assert (await w.client().get("/canteens/north/kitchen")).json()["busy"] is False

    async def test_the_queue_moving_lets_orders_in_again(self, w):
        await w.db.canteens.update_one({"_id": "north"}, {"$set": {"kitchen_lanes": 1}})
        item, crew = await w.item(prep_minutes=10), await w.as_("crew", "north")
        orders = [await w.order(await w.as_(), item) for _ in range(2)]
        assert code(await w.checkout(await w.as_(), w.cart(item))) == "KITCHEN_BUSY"
        await ready(w, crew, orders[0])
        assert code(await w.checkout(await w.as_(), w.cart(item))) == 201

    async def test_first_orders_of_the_day_all_fit(self, w):
        item = await w.item(daily_stock=50)
        people = [await w.as_() for _ in range(12)]
        rs = await asyncio.gather(*[w.checkout(c, w.cart(item)) for c in people])
        assert [code(r) for r in rs] == [201] * 12
        tokens = {r.json()["orders"][0]["token"] for r in rs}
        assert len(tokens) == 12 and await w.stock_used(item) == 12

    async def test_parallel_checkouts_cannot_beat_the_limit_of_three(self, w):
        # Two canteens on purpose: each canteen's kitchen check already makes checkouts AT
        # ONE canteen wait for each other, which would hide a missing per-customer lock.
        c = await w.as_()
        a, b = await w.item(prep_minutes=1), await w.item("south", prep_minutes=1)
        carts = [w.cart(a), w.cart(b, cid="south")] * 4
        rs = await asyncio.gather(*[w.checkout(c, x) for x in carts])
        codes = [code(r) for r in rs]
        assert codes.count(201) == 3 and codes.count("TOO_MANY_ORDERS") == 5
        assert await w.db.orders.count_documents({}) == 3

    async def test_two_cooks_tapping_together(self, w):
        c, item = await w.as_(), await w.item()
        order = await w.order(c, item)
        crew = [await w.as_("crew", "north") for _ in range(2)]
        url = f"/orders/{order['id']}/advance"
        rs = await asyncio.gather(*[k.post(url, json={"to": "PREPARING"}) for k in crew])
        assert sorted(r.status_code for r in rs) == [200, 409]
        doc = await w.db.orders.find_one({})
        assert [h["status"] for h in doc["history"]] == ["PAYING", "PLACED", "PREPARING"]

    async def test_double_cancel_gives_stock_back_once(self, w):
        c, item = await w.as_(), await w.item(daily_stock=10)
        await w.order(c, item, qty=3)
        order = await w.order(c, item, qty=2)
        rs = await asyncio.gather(
            *[c.post(f"/orders/{order['id']}/cancel", json={}) for _ in range(6)]
        )
        assert [r.status_code for r in rs].count(200) == 1
        assert await w.stock_used(item) == 3

    async def test_cancel_against_start_cooking(self, w):
        c, item = await w.as_(), await w.item(daily_stock=10)
        crew = await w.as_("crew", "north")
        for _ in range(5):
            order = await w.order(c, item)
            url = f"/orders/{order['id']}"
            a, b = await asyncio.gather(
                c.post(f"{url}/cancel", json={}),
                crew.post(f"{url}/advance", json={"to": "PREPARING"}),
            )
            assert sorted([a.status_code, b.status_code]) == [200, 409]
            await w.db.orders.delete_many({})


class TestIdempotency:
    async def test_retry_returns_the_same_order(self, w):
        c, item, key = await w.as_(), await w.item(daily_stock=9), uuid4().hex
        a = await w.checkout(c, w.cart(item), key=key)
        b = await w.checkout(c, w.cart(item), key=key)
        assert (a.status_code, b.status_code, b.json()["replayed"]) == (201, 200, True)
        assert a.json()["orders"][0]["id"] == b.json()["orders"][0]["id"]
        assert await w.stock_used(item) == 1

    async def test_six_taps_at_once_make_one_order(self, w):
        c, item, key = await w.as_(), await w.item(daily_stock=9), uuid4().hex
        rs = await asyncio.gather(*[w.checkout(c, w.cart(item), key=key) for _ in range(6)])
        assert all(r.status_code in (200, 201) for r in rs)
        assert len({r.json()["orders"][0]["id"] for r in rs}) == 1
        assert await w.stock_used(item) == 1

    async def test_double_tap_on_the_third_order(self, w):
        c, item, key = await w.as_(), await w.item(), uuid4().hex
        for _ in range(2):
            await w.order(c, item)
        rs = await asyncio.gather(*[w.checkout(c, w.cart(item), key=key) for _ in range(3)])
        assert all(r.status_code in (200, 201) for r in rs)
        assert await w.db.orders.count_documents({}) == 3

    async def test_same_key_different_cart(self, w):
        c, item, key = await w.as_(), await w.item(), uuid4().hex
        await w.checkout(c, w.cart(item), key=key)
        assert code(await w.checkout(c, w.cart(item, qty=2), key=key)) == "KEY_REUSED"

    async def test_keys_belong_to_one_person(self, w):
        item, key = await w.item(), uuid4().hex
        a, b = await w.as_(), await w.as_()
        ra, rb = (
            await w.checkout(a, w.cart(item), key=key),
            await w.checkout(b, w.cart(item), key=key),
        )
        assert (ra.status_code, rb.status_code) == (201, 201)

    @pytest.mark.parametrize("key", ["short", "x" * 65, "has spaces here", "bad$key$bad"])
    async def test_bad_keys(self, w, key):
        c, item = await w.as_(), await w.item()
        assert code(await w.checkout(c, w.cart(item), key=key)) == "KEY_REQUIRED"


class TestPrivacy:
    async def test_others_cannot_see_or_touch_an_order(self, w):
        owner, item = await w.as_(), await w.item()
        order = await w.order(owner, item)
        url = f"/orders/{order['id']}"
        strangers = [await w.as_(), await w.as_("crew", "south"), await w.as_("manager", "south")]
        for s in strangers:
            assert code(await s.get(url)) == "NOT_FOUND"
            assert code(await s.post(f"{url}/cancel", json={"reason": "because"})) == "NOT_FOUND"
        for s in strangers[1:]:
            assert code(await s.post(f"{url}/advance", json={"to": "PREPARING"})) == "NOT_FOUND"
            assert code(await s.get("/orders/board/north")) == "NOT_FOUND"
        assert (await strangers[0].get("/orders/mine")).json()["orders"] == []

    async def test_customers_cannot_do_kitchen_things(self, w):
        c, item = await w.as_(), await w.item()
        order = await w.order(c, item)
        url = f"/orders/{order['id']}"
        for path, body in (
            ("advance", {"to": "READY"}),
            ("undo", {}),
            ("collect", {"code": otp(w, order["id"])}),
            ("collect-without-code", {"reason": "please"}),
        ):
            assert code(await c.post(f"{url}/{path}", json=body)) == "FORBIDDEN"
        assert code(await c.get("/orders/board/north")) == "FORBIDDEN"

    async def test_pickup_code_only_for_the_owner_and_only_when_ready(self, w):
        c, item, crew = await w.as_(), await w.item(), await w.as_("crew", "north")
        order = await w.order(c, item)
        assert "pickup_code" not in order
        await ready(w, crew, order)
        url = f"/orders/{order['id']}"
        mine = (await c.get(url)).json()["order"]
        assert mine["pickup_code"] == otp(w, order["id"])
        for staff in (crew, await w.as_("admin")):
            assert mine["pickup_code"] not in (await staff.get(url)).text
        assert mine["pickup_code"] not in (await crew.get("/orders/board/north")).text


class TestKitchen:
    async def test_board_order_and_flow(self, w):
        c, item, crew = await w.as_(), await w.item(), await w.as_("crew", "north")
        soon = await w.order(c, item)
        w.after(seconds=30)
        late = await w.order(c, item, note="less spicy")
        board = (await crew.get("/orders/board/north")).json()["orders"]
        assert [o["id"] for o in board] == [soon["id"], late["id"]]  # first come, first cooked
        assert board[1]["note"] == "less spicy"
        await ready(w, crew, soon)
        r = await crew.post(f"/orders/{soon['id']}/collect", json={"code": otp(w, soon["id"])})
        assert (r.json()["order"]["status"], r.json()["order"]["paid"]) == ("COLLECTED", True)
        assert len((await crew.get("/orders/board/north")).json()["orders"]) == 1

    async def test_no_skipping_or_going_back(self, w):
        c, item, crew = await w.as_(), await w.item(), await w.as_("crew", "north")
        order = await w.order(c, item)
        url = f"/orders/{order['id']}"
        bad = "INVALID_TRANSITION"
        assert code(await crew.post(f"{url}/advance", json={"to": "READY"})) == bad
        assert code(await crew.post(f"{url}/collect", json={"code": otp(w, order["id"])})) == bad
        assert code(await crew.post(f"{url}/advance", json={"to": "COLLECTED"})) == "VALIDATION"
        await ready(w, crew, order)
        assert code(await crew.post(f"{url}/advance", json={"to": "PREPARING"})) == bad
        assert code(await crew.post(f"{url}/cancel", json={"reason": "burnt"})) == bad

    async def test_undo_within_ten_seconds_by_the_same_person(self, w):
        c, item = await w.as_(), await w.item()
        crew, other = await w.as_("crew", "north"), await w.as_("crew", "north")
        order = await w.order(c, item)
        url = f"/orders/{order['id']}"
        await crew.post(f"{url}/advance", json={"to": "PREPARING"})
        assert code(await other.post(f"{url}/undo")) == "CANNOT_UNDO"
        assert (await crew.post(f"{url}/undo")).json()["order"]["status"] == "PLACED"
        assert code(await crew.post(f"{url}/undo")) == "CANNOT_UNDO"
        await crew.post(f"{url}/advance", json={"to": "PREPARING"})
        w.after(seconds=11)
        assert code(await crew.post(f"{url}/undo")) == "CANNOT_UNDO"

    async def test_customer_cancels_only_before_cooking(self, w):
        c, item, crew = await w.as_(), await w.item(), await w.as_("crew", "north")
        order = await w.order(c, item)
        url = f"/orders/{order['id']}"
        await crew.post(f"{url}/advance", json={"to": "PREPARING"})
        assert code(await c.post(f"{url}/cancel", json={})) == "INVALID_TRANSITION"
        assert code(await crew.post(f"{url}/cancel", json={})) == "REASON_REQUIRED"
        r = await crew.post(f"{url}/cancel", json={"reason": "gas ran out"})
        assert r.json()["order"]["history"][-1]["reason"] == "gas ran out"

    async def test_cancel_after_stock_became_unlimited_is_safe(self, w):
        c, item = await w.as_(), await w.item(daily_stock=5)
        order = await w.order(c, item, qty=2)
        await w.db.menu_items.update_one({"_id": item}, {"$set": {"daily_stock": None}})
        assert (await c.post(f"/orders/{order['id']}/cancel", json={})).status_code == 200
        assert await w.stock_used(item) == 0


class TestPickup:
    async def test_forty_parallel_guesses_get_five_checks(self, w):
        c, item, crew = await w.as_(), await w.item(), await w.as_("crew", "north")
        order = await w.order(c, item)
        await ready(w, crew, order)
        url, right = f"/orders/{order['id']}/collect", otp(w, order["id"])
        wrong = [f"{(int(right) + i) % 1_000_000:06d}" for i in range(1, 41)]
        rs = await asyncio.gather(*[crew.post(url, json={"code": x}) for x in wrong])
        codes = [code(r) for r in rs]
        assert codes.count("WRONG_CODE") == 5 and codes.count("CODE_LOCKED") == 35
        assert code(await crew.post(url, json={"code": right})) == "CODE_LOCKED"
        board = (await crew.get("/orders/board/north")).json()["orders"]
        assert board[0]["code_locked"] is True

    async def test_manager_override_is_logged(self, w):
        c, item, crew = await w.as_(), await w.item(), await w.as_("crew", "north")
        order = await w.order(c, item)
        await ready(w, crew, order)
        url = f"/orders/{order['id']}/collect-without-code"
        assert code(await crew.post(url, json={"reason": "phone died"})) == "FORBIDDEN"
        m = await w.as_("manager", "north")
        assert code(await m.post(url, json={})) == "VALIDATION"
        r = await m.post(url, json={"reason": "phone died"})
        assert r.json()["order"]["history"][-1]["reason"] == "without code: phone died"
        doc = await w.db.orders.find_one({})
        assert doc["history"][-1]["by"] == m.user["_id"]

    async def test_a_code_collects_once(self, w):
        c, item, crew = await w.as_(), await w.item(), await w.as_("crew", "north")
        order = await w.order(c, item)
        await ready(w, crew, order)
        url, body = f"/orders/{order['id']}/collect", {"code": otp(w, order["id"])}
        rs = await asyncio.gather(*[crew.post(url, json=body) for _ in range(4)])
        assert [r.status_code for r in rs].count(200) == 1

    @pytest.mark.parametrize("bad", ["12345", "1234567", "12a456", {"$ne": ""}, 123456])
    async def test_odd_codes(self, w, bad):
        crew = await w.as_("crew", "north")
        r = await crew.post("/orders/order_x/collect", json={"code": bad})
        assert code(r) == "VALIDATION"


class TestLateOrders:
    async def status(self, c, order):
        return (await c.get(f"/orders/{order['id']}")).json()["order"]["status"]

    async def keep_signed_in(self, w, *clients):
        for c in clients:
            assert (await c.post("/auth/refresh")).status_code == 204

    async def test_not_collected_in_30_minutes_expires(self, w):
        c, item, crew = await w.as_(), await w.item(), await w.as_("crew", "north")
        order = await w.order(c, item)
        await ready(w, crew, order)
        w.after(minutes=31)  # 31 minutes after it was ready
        await self.keep_signed_in(w, c)
        assert await self.status(c, order) == "EXPIRED"
        assert (await w.db.users.find_one({"_id": c.user["_id"]}))["no_shows"] == 1
        await self.status(c, order)
        assert (await w.db.users.find_one({"_id": c.user["_id"]}))["no_shows"] == 1

    async def test_food_ready_late_still_waits_for_the_customer(self, w):
        c, item, crew = await w.as_(), await w.item(), await w.as_("crew", "north")
        order = await w.order(c, item)
        w.after(minutes=45)  # the kitchen was slow
        await self.keep_signed_in(w, c, crew)
        await ready(w, crew, order)
        assert await self.status(c, order) == "READY"
        w.after(minutes=31)
        await self.keep_signed_in(w, c)
        assert await self.status(c, order) == "EXPIRED"

    async def test_forgotten_orders_do_not_block_the_customer(self, w):
        c, item = await w.as_(), await w.item()
        for _ in range(3):
            await w.order(c, item)
        w.after(hours=2, minutes=1)  # two hours, never finished
        await self.keep_signed_in(w, c)
        assert (await w.checkout(c, w.cart(item))).status_code == 201
        assert (await w.db.users.find_one({"_id": c.user["_id"]}))["no_shows"] == 0


class TestReports:
    async def sold(self, w, c, crew, item, qty=1, cid="north"):
        order = await w.order(c, item, qty=qty, cid=cid)
        await ready(w, crew, order)
        body = {"code": otp(w, order["id"])}
        await crew.post(f"/orders/{order['id']}/collect", json=body)

    async def test_sales_count_collected_orders_only(self, w):
        c, crew = await w.as_(), await w.as_("admin")
        a, b = await w.item(price=50), await w.item(price=10, name="Tea")
        await self.sold(w, c, crew, a, 2)
        await self.sold(w, c, crew, b)
        await w.order(c, a)  # only placed: not a sale
        m = await w.as_("manager", "north")
        q = {"start": "2026-12-01", "end": "2026-12-01"}
        r = (await m.get("/reports/sales", params=q)).json()
        assert (r["orders"], r["revenue"], r["average"]) == (2, 110, 55.0)
        assert r["by_hour"] == [{"hour": 9, "orders": 2, "revenue": 110}]  # when ordered
        assert (r["no_shows"], r["refunds"], r["refunded"]) == (0, 0, 0)
        assert [(x["name"], x["qty"]) for x in r["top_items"]] == [("Dosa", 2), ("Tea", 1)]
        q = {"start": "2026-12-02", "end": "2026-12-03"}
        assert (await m.get("/reports/sales", params=q)).json()["orders"] == 0

    async def test_no_shows_and_refunds_are_shown_apart(self, w):
        c, crew = await w.as_(), await w.as_("crew", "north")
        item = await w.item(price=30)
        gone = await w.order(c, item)
        await ready(w, crew, gone)
        back = await w.order(c, item)
        await c.post(f"/orders/{back['id']}/cancel", json={})
        w.after(minutes=31)
        await c.post("/auth/refresh")
        await c.get(f"/orders/{gone['id']}")  # the no-show is noticed
        m = await w.as_("manager", "north")
        q = {"start": "2026-12-01", "end": "2026-12-01"}
        r = (await m.get("/reports/sales", params=q)).json()
        assert (r["revenue"], r["no_shows"], r["no_show_money"]) == (0, 1, 30)
        assert (r["refunds"], r["refunded"]) == (1, 30)

    async def test_managers_see_their_canteen_only(self, w):
        c, admin = await w.as_(), await w.as_("admin")
        await self.sold(w, c, admin, await w.item("south"), cid="south")
        m = await w.as_("manager", "north")
        q = {"start": "2026-12-01", "end": "2026-12-01"}
        assert (await m.get("/reports/sales", params=q)).json()["orders"] == 0
        r = await m.get("/reports/sales", params={**q, "canteen_id": "south"})
        assert code(r) == "NOT_FOUND"
        assert (await admin.get("/reports/sales", params=q)).json()["orders"] == 1
        assert code(await c.get("/reports/sales", params=q)) == "FORBIDDEN"

    @pytest.mark.parametrize(
        "start,end",
        [("2026-12-02", "2026-12-01"), ("2020-01-01", "2026-01-01"), ("9999-12-31", "9999-12-31")],
    )
    async def test_odd_ranges(self, w, start, end):
        m = await w.as_("manager", "north")
        r = await m.get("/reports/sales", params={"start": start, "end": end})
        assert code(r) == "VALIDATION"

    async def test_spending_today_starts_again_each_day(self, w):
        c, crew = await w.as_(), await w.as_("crew", "north")
        await self.sold(w, c, crew, await w.item(price=70))
        r = (await c.get("/reports/spending")).json()
        assert r == {"today": 70, "week": 70, "month": 70}
        w.after(days=1)
        await c.post("/auth/refresh")
        r = (await c.get("/reports/spending")).json()
        assert r == {"today": 0, "week": 70, "month": 70}

    async def test_spending_counts_paid_money_not_refunds(self, w):
        c, item = await w.as_(), await w.item(price=40)
        await w.order(c, item, pay=False)  # never paid
        kept = await w.order(c, item)
        back = await w.order(c, item)
        await c.post(f"/orders/{back['id']}/cancel", json={})  # refunded
        assert kept["status"] == "PLACED"
        r = (await c.get("/reports/spending")).json()
        assert r == {"today": 40, "week": 40, "month": 40}
