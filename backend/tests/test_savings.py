"""Combos, last plates, pairings, forecasts, the food profile and the optional helper."""

import asyncio
import json
from datetime import timedelta
from uuid import uuid4

import httpx
import pytest

from app.core.config import Settings
from app.services.insights import mine, suits, swap_for
from app.services.prices import best_combos

from .conftest import code
from .test_orders import otp, ready
from .test_platform import GOOD

FOOD = {"calories": 100, "protein": 2, "carbs": 10, "fat": 1, "fiber": 1}


async def combo(w, ids, price, cid="north"):
    m = await w.as_("manager", cid)
    body = {"name": "Break set", "item_ids": ids, "price": price}
    return await m.post(f"/canteens/{cid}/combos", json=body)


def two(w, a, b, qa=1, qb=1):
    part = w.cart(a, qty=qa)
    part["items"].append({"item_id": b, "qty": qb})
    return part


class TestCombos:
    async def test_saving_is_applied_by_the_server(self, w):
        a, b = await w.item(price=45), await w.item(price=15)
        assert (await combo(w, [a, b], 50)).status_code == 201
        [shown] = (await w.client().get("/canteens/north/combos")).json()["combos"]
        assert (shown["price"], shown["saves"]) == (50, 10)
        c = await w.as_()
        order = (await w.checkout(c, two(w, a, b, 3, 2))).json()["orders"][0]
        assert order["total"] == 3 * 45 + 2 * 15 - 2 * 10  # the combo counts twice, not three times
        assert order["saved"] == 20

    async def test_must_save_something(self, w):
        a, b = await w.item(price=45), await w.item(price=15)
        assert code(await combo(w, [a, b], 60)) == "NO_SAVING"

    async def test_own_canteen_only(self, w):
        a, b = await w.item("south"), await w.item("south")
        assert code(await combo(w, [a, b], 1)) == "NOT_FOUND"  # north's manager, south's dishes
        m = await w.as_("manager", "north")
        body = {"name": "X", "item_ids": [a, b], "price": 1}
        assert code(await m.post("/canteens/south/combos", json=body)) == "NOT_FOUND"
        made = (await combo(w, [a, b], 1, "south")).json()["combo"]
        assert code(await m.delete(f"/combos/{made['id']}")) == "NOT_FOUND"
        assert code(await m.get("/canteens/south/combos/all")) == "NOT_FOUND"

    async def test_customers_cannot_make_them(self, w):
        a, b, c = await w.item(), await w.item(), await w.as_()
        body = {"name": "X", "item_ids": [a, b], "price": 1}
        assert code(await c.post("/canteens/north/combos", json=body)) == "FORBIDDEN"
        assert (
            code(await c.post(f"/menu/{a}/deal", json={"price": 1, "minutes": 60})) == "FORBIDDEN"
        )

    async def test_hidden_when_a_dish_is_sold_out(self, w):
        a, b = await w.item(price=45), await w.item(price=15, available=False)
        await combo(w, [a, b], 50)
        assert (await w.client().get("/canteens/north/combos")).json()["combos"] == []

    def test_biggest_saving_first_and_plates_count_once(self):
        lines = [{"item_id": i, "price": 50, "qty": 1} for i in "abc"]
        combos = [
            {"_id": "1", "name": "small", "item_ids": ["a", "b"], "price": 95},
            {"_id": "2", "name": "big", "item_ids": ["b", "c"], "price": 80},
        ]
        assert best_combos(lines, combos) == [{"name": "big", "times": 1, "saving": 20}]


class TestLastPlates:
    async def deal(self, w, item, price=30, minutes=60):
        m = await w.as_("manager", "north")
        return await m.post(f"/menu/{item}/deal", json={"price": price, "minutes": minutes})

    async def test_cheaper_then_normal_again_by_itself(self, w):
        item, c = await w.item(price=60), await w.as_()
        assert (await self.deal(w, item)).status_code == 200
        [dish] = (await w.client().get("/canteens/north/menu")).json()["items"]
        assert (dish["price"], dish["was"], dish["full_price"]) == (30, 60, 60)
        order = await w.order(c, item)
        assert (order["total"], order["saved"]) == (30, 30)
        w.after(minutes=61)
        [dish] = (await w.client().get("/canteens/north/menu")).json()["items"]
        assert (dish["price"], dish["was"]) == (60, None)
        c = await w.sign_in(c.user)  # the 15-minute login ran out too
        assert (await w.order(c, item))["total"] == 60

    async def test_never_a_rise(self, w):
        item = await w.item(price=60)
        assert code(await self.deal(w, item, price=60)) == "NO_SAVING"

    async def test_ends_when_asked(self, w):
        item = await w.item(price=60)
        await self.deal(w, item)
        m = await w.as_("manager", "north")
        assert (await m.delete(f"/menu/{item}/deal")).json()["item"]["price"] == 60

    async def test_other_canteens_dish(self, w):
        assert code(await self.deal(w, await w.item("south"))) == "NOT_FOUND"


class TestPriceSurprise:
    async def pay(self, w, c, item, expected, key=None):
        body = {"orders": [w.cart(item)], "expected_total": expected}
        headers = {"idempotency-key": key or uuid4().hex}
        return await c.post("/orders/checkout", json=body, headers=headers)

    async def test_a_changed_price_stops_the_order_and_takes_nothing(self, w):
        c, item = await w.as_(), await w.item(price=60, daily_stock=5)
        assert code(await self.pay(w, c, item, 30)) == "PRICE_CHANGED"
        assert await w.stock_used(item) == 0 and await w.slot_used() == 0
        assert (await self.pay(w, c, item, 60)).status_code == 201

    async def test_it_can_never_set_the_price(self, w):
        c, item = await w.as_(), await w.item(price=60)
        assert code(await self.pay(w, c, item, 1)) == "PRICE_CHANGED"
        assert await w.db.orders.count_documents({}) == 0

    async def test_replay_still_returns_the_first_order(self, w):
        c, item = await w.as_(), await w.item(price=60)
        first = await self.pay(w, c, item, 60, "same-key-1")
        await w.db.menu_items.update_one({"_id": item}, {"$set": {"price": 90}})
        again = await self.pay(w, c, item, 60, "same-key-1")
        assert again.status_code == 200 and again.json()["replayed"]
        assert again.json()["orders"][0]["id"] == first.json()["orders"][0]["id"]


class TestMining:
    def test_dry_run(self):
        # 10 orders: dosa+coffee 6 times, dosa alone 2, samosa alone 2
        baskets = [{"dosa", "coffee"}] * 6 + [{"dosa"}] * 2 + [{"samosa"}] * 2
        a, b = mine(baskets)
        assert (a.a, a.b, a.confidence, a.lift) == ("coffee", "dosa", 1.0, 1.25)
        assert (b.a, b.b, b.confidence, b.lift) == ("dosa", "coffee", 0.75, 1.25)

    def test_chance_and_habit_are_left_out(self):
        assert mine([{"a", "b"}] * 4 + [{"c"}] * 4) == []  # only 4 times
        # everyone buys tea, so "dosa -> tea" says nothing about dosa (lift 1.0)
        assert mine([{"dosa", "tea"}] * 10 + [{"tea"}] * 10) == []

    def test_empty(self):
        assert mine([]) == []


async def history(w, items, n, days=3, status="COLLECTED"):
    for _ in range(n):
        await w.db.orders.insert_one(
            {
                "_id": f"order_{uuid4().hex}",
                "customer_id": f"user_{uuid4().hex}",
                "canteen_id": "north",
                "items": [{"item_id": i, "name": i, "price": 10, "qty": 1} for i in items],
                "total": 20,
                "status": status,
                "slot_start": w.time - timedelta(days=days),
                "idempotency_key": uuid4().hex,
            }
        )


class TestPlate:
    async def ask(self, c, *ids):
        r = await c.post("/suggest/plate", json={"canteen_id": "north", "item_ids": list(ids)})
        assert r.status_code == 200, r.text
        return r.json()

    async def test_people_also_order(self, w):
        dosa, coffee = await w.item(name="Dosa"), await w.item(name="Coffee", price=15)
        other = await w.item(name="Vada")
        await history(w, [dosa, coffee], 6)
        await history(w, [dosa], 2)
        await history(w, [other], 4)
        [p] = (await self.ask(await w.as_(), dosa))["pairs"]
        assert p["item_id"] == coffee
        assert p["why"] == "75% of people who order Dosa add this"
        assert "Only ₹15" in p["benefits"]

    @pytest.mark.parametrize(
        "profile,extra",
        [
            ({"avoid": ["dairy"]}, {"allergens": ["dairy"]}),
            ({"diet": "veg"}, {"food_type": "non-veg"}),
            ({"monthly_budget": 100}, {"price": 80}),
            ({"ideas": False}, {}),
        ],
    )
    async def test_never_what_they_avoid_or_cannot_afford(self, w, profile, extra):
        dosa = await w.item(name="Dosa", price=60)
        side = await w.item(name="Side", **extra)
        await history(w, [dosa, side], 8)
        await history(w, [await w.item()], 8)
        base = {"diet": "all", "avoid": [], "monthly_budget": None, "ideas": True}
        c = await w.as_(profile={**base, **profile})
        assert [p["item_id"] for p in (await self.ask(c, dosa))["pairs"]] == []
        assert (await self.ask(await w.as_(), dosa))["pairs"][0]["item_id"] == side

    async def test_cancelled_orders_and_old_orders_do_not_count(self, w):
        dosa, side = await w.item(), await w.item()
        await history(w, [dosa, side], 9, status="CANCELLED")
        await history(w, [dosa, side], 9, days=90)
        assert (await self.ask(await w.as_(), dosa))["pairs"] == []

    async def test_new_canteen_says_something_honest(self, w):
        dosa = await w.item()
        tea = await w.item(name="Tea", category="Beverages", price=10)
        [p] = (await self.ask(await w.as_(), dosa))["pairs"]
        assert (p["item_id"], p["kind"], p["why"]) == (tea, "pairs", "Goes well with it")

    def test_swap_is_better_in_something_and_worse_in_nothing(self):
        def dish(name, price, protein, fiber, **kw):
            n = {**FOOD, "protein": protein, "fiber": fiber}
            return {
                "id": name,
                "category": "Snacks",
                "food_type": "veg",
                "allergens": [],
                "price": price,
                "nutrition": n,
                "sold_out": False,
                **kw,
            }

        samosa = dish("samosa", 25, 4, 2)
        sundal = dish("sundal", 20, 9, 5)
        menu = [samosa, sundal]
        assert swap_for(samosa, menu, {})["item_id"] == "sundal"
        assert swap_for(samosa, menu, {})["why"] == ["+5 g protein", "+3 g fibre", "saves ₹5"]
        assert swap_for(sundal, menu, {}) is None
        assert swap_for(samosa, [samosa, {**sundal, "price": 30}], {}) is None
        assert (
            swap_for(samosa, [samosa, {**sundal, "allergens": ["nuts"]}], {"avoid": ["nuts"]})
            is None
        )
        assert swap_for(samosa, [samosa, {**sundal, "food_type": "non-veg"}], {}) is None
        fried = {**sundal, "nutrition": {**sundal["nutrition"], "fat": 20}}
        assert swap_for(samosa, [samosa, fried], {}) is None

    async def test_stops_selling_once_they_have_the_combo(self, w):
        a, b, c = await w.item(price=45), await w.item(price=15), await w.item()
        await combo(w, [a, b], 50)
        await history(w, [a, c], 9)
        await history(w, [await w.item()], 9)
        me = await w.as_()
        assert (await self.ask(me, a))["pairs"]
        assert await self.ask(me, a, b) == {"pairs": [], "swap": None}

    def test_allergens_win_over_everything(self):
        milk = {"allergens": ["dairy"], "food_type": "veg"}
        assert not suits(milk, {"diet": "all", "avoid": ["dairy"]})
        assert suits(milk, {})


class TestProfile:
    BODY = {"diet": "veg", "avoid": ["nuts", "dairy", "nuts"], "monthly_budget": 1500}

    async def test_saved_and_private(self, w):
        c = await w.as_()
        r = await c.put("/auth/me/profile", json=self.BODY)
        assert r.json()["user"]["profile"]["avoid"] == ["dairy", "nuts"]
        admin = await w.as_("admin")
        for u in (await admin.get("/users")).json()["users"]:
            assert "profile" not in u and "breaks" not in u
        r = await admin.patch(f"/users/{c.user['_id']}", json={"active": False})
        assert "profile" not in r.json()["user"]

    async def test_erased_with_the_account(self, w):
        c = await w.as_()
        await c.put("/auth/me/profile", json=self.BODY)
        r = await c.post("/auth/delete-account", json={"password": "correct-horse-battery"})
        assert r.status_code == 204
        assert (await w.db.users.find_one({"_id": c.user["_id"]}))["profile"] is None

    @pytest.mark.parametrize(
        "bad",
        [{"avoid": ["kryptonite"]}, {"diet": "keto"}, {"monthly_budget": 5}, {"role": "admin"}],
    )
    async def test_nonsense_refused(self, w, bad):
        c = await w.as_()
        assert code(await c.put("/auth/me/profile", json=bad)) == "VALIDATION"

    async def test_allergy_warning_before_paying(self, w):
        c, item = await w.as_(), await w.item(name="Lassi", allergens=["dairy"])
        await c.put("/auth/me/profile", json=self.BODY)
        quote = (await c.post("/orders/quote", json={"orders": [w.cart(item)]})).json()
        assert quote["orders"][0]["warnings"] == [
            {"item_id": item, "name": "Lassi", "contains": ["dairy"]}
        ]


async def test_wellbeing_adds_up_only_my_collected_food(w):
    item, crew = await w.item(price=60, nutrition=FOOD), await w.as_("crew", "north")
    m = await w.as_("manager", "north")
    await m.post(f"/menu/{item}/deal", json={"price": 50, "minutes": 60})
    c, stranger = await w.as_(), await w.as_()
    for who in (c, stranger):
        order = await w.order(who, item, qty=2)
        await ready(w, crew, order)
        await crew.post(f"/orders/{order['id']}/collect", json={"code": otp(w, order["id"])})
    await w.order(c, item)  # not collected: counts as spent, not as eaten or saved
    r = (await c.get("/reports/wellbeing")).json()
    assert (r["saved_this_month"], r["spent_this_month"]) == (20, 150)
    assert r["days"][-1] == {"date": "2026-12-01", "protein": 4, "fiber": 2, "calories": 200}
    assert len(r["days"]) == 7


class TestManagerInsights:
    async def test_forecast_weights_recent_weeks_more(self, w):
        item = await w.item(daily_stock=100)
        # tomorrow is Wednesday 2 Dec: the four Wednesdays before it
        for day, n in (("11-25", 40), ("11-18", 30), ("11-11", 20), ("11-04", 10)):
            key = f"stock:{item}:2026-{day}"
            await w.db.counters.insert_one({"_id": key, "n": n})
        m = await w.as_("manager", "north")
        [f] = (await m.get("/reports/insights")).json()["forecast"]
        # 40*.4 + 30*.3 + 20*.2 + 10*.1 = 30
        assert (f["expected"], f["suggested_stock"], f["weeks"]) == (30, 33, 4)

    async def test_one_week_is_not_enough(self, w):
        item = await w.item(daily_stock=100)
        await w.db.counters.insert_one({"_id": f"stock:{item}:2026-11-25", "n": 40})
        m = await w.as_("manager", "north")
        assert (await m.get("/reports/insights")).json()["forecast"] == []

    async def test_combo_ideas_and_leftovers(self, w):
        a = await w.item(name="Dosa", price=45, daily_stock=10)
        b, z = await w.item(name="Coffee", price=15), await w.item()
        await history(w, [a, b], 6)
        await history(w, [z], 6)
        m = await w.as_("manager", "north")
        r = (await m.get("/reports/insights")).json()
        [idea] = r["combo_ideas"]
        assert set(idea["item_ids"]) == {a, b}
        assert (idea["normal_price"], idea["suggested_price"], idea["together"]) == (60, 55, 6)
        assert r["last_plates"] == []  # 9 in the morning: far too early
        w.after(hours=8)
        m = await w.sign_in(m.user)
        r = (await m.get("/reports/insights")).json()
        assert [x["item_id"] for x in r["last_plates"]] == [a]

    async def test_other_canteens_are_closed(self, w):
        m = await w.as_("manager", "north")
        assert code(await m.get("/reports/insights?canteen_id=south")) == "NOT_FOUND"
        c = await w.as_()
        assert code(await c.get("/reports/insights")) == "FORBIDDEN"


class TestHelper:
    """The optional model, played by a fake one."""

    def use(self, w, reply, status=200):
        self.seen = []

        def answer(request):
            self.seen.append(json.loads(request.content))
            body = {"choices": [{"message": {"content": reply}}]}
            return httpx.Response(status, json=body)

        w.ctx.settings.ai_base_url, w.ctx.settings.ai_model = "http://127.0.0.1:1/v1", "test"
        w.ctx.ai_transport = httpx.MockTransport(answer)

    async def ask(self, c, text="something light"):
        r = await c.post("/assistant/mood", json={"text": text})
        assert r.status_code == 200, r.text
        return r.json()

    async def test_off_by_default(self, w):
        await w.item(nutrition=FOOD)
        assert (await self.ask(await w.as_()))["by"] == "rules"

    async def test_picks_real_dishes(self, w):
        item = await w.item(nutrition=FOOD)
        self.use(w, '{"tip": "Light and filling.", "picks": [1]}')
        r = await self.ask(await w.as_())
        assert (r["by"], r["tip"], r["items"][0]["item_id"]) == ("ai", "Light and filling.", item)
        assert (await w.client().get("/config")).json()["ai"] is True

    @pytest.mark.parametrize(
        "reply,status",
        [
            ("not json", 200),
            ('{"tip": "x", "picks": [99]}', 200),
            ('{"tip": "x", "picks": ["1; drop"]}', 200),
            ('{"tip": "", "picks": [1]}', 200),
            ("{}", 500),
            ("[]", 200),
        ],
    )
    async def test_bad_answers_fall_back_to_the_rules(self, w, reply, status):
        await w.item(nutrition=FOOD)
        self.use(w, reply, status)
        assert (await self.ask(await w.as_()))["by"] == "rules"

    async def test_allergens_are_removed_before_the_model_sees_the_menu(self, w):
        await w.item(name="Safe", nutrition=FOOD)
        await w.item(name="Peanut Bomb", nutrition=FOOD, allergens=["nuts"])
        self.use(w, '{"tip": "ok", "picks": [1, 2, 3]}')
        c = await w.as_(profile={"diet": "all", "avoid": ["nuts"]})
        r = await self.ask(c)
        assert [i["name"] for i in r["items"]] == ["Safe"]
        sent = json.dumps(self.seen)
        assert "Peanut" not in sent
        for private in (c.user["email"], c.user["_id"], c.user["name"]):
            assert private not in sent

    async def test_limits_quietly_fall_back(self, w):
        await w.item(nutrition=FOOD)
        self.use(w, '{"tip": "ok", "picks": [1]}')
        c = await w.as_()
        answers = [(await self.ask(c))["by"] for _ in range(22)]
        assert answers.count("ai") == 20 and answers[-1] == "rules"

    def test_plain_http_to_the_internet_refused_in_production(self):
        with pytest.raises(ValueError):
            Settings(**GOOD, ai_base_url="http://models.example.com/v1")
        assert Settings(**GOOD, ai_base_url="http://127.0.0.1:11434/v1")


async def test_combo_deleted_while_paying_never_half_applies(w):
    a, b = await w.item(price=45), await w.item(price=15)
    made = (await combo(w, [a, b], 50)).json()["combo"]
    c, m = await w.as_(), await w.as_("manager", "north")
    r, _ = await asyncio.gather(w.checkout(c, two(w, a, b)), m.delete(f"/combos/{made['id']}"))
    order = r.json()["orders"][0]
    assert (order["total"], order["saved"]) in {(50, 10), (60, 0)}
