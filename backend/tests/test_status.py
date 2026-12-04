from app.services import status as st


def canteen(stages=None, share=None):
    base = {"PAYING": 0, "PLACED": 0, "PREPARING": 0, "READY": 0}
    return {"stages": {**base, **(stages or {})}, "on_time_share": share}


def test_a_quiet_canteen_needs_nothing():
    assert st.attention(canteen(share=0.9)) == []
    assert st.attention(canteen()) == []  # no accuracy data yet is not a problem


def test_each_problem_is_named_in_plain_words():
    assert "waiting for a cook" in st.attention(canteen({"PLACED": 10}))[0]
    assert "not collected" in st.attention(canteen({"READY": 8}))[0]
    assert "40%" in st.attention(canteen(share=0.4))[0]
    assert len(st.attention(canteen({"PLACED": 12, "READY": 9}, share=0.2))) == 3


def test_thresholds_are_exact():
    assert st.attention(canteen({"PLACED": 9, "READY": 7}, share=0.6)) == []


async def test_a_manager_sees_only_their_own_canteen(w):
    item = await w.item()
    await w.order(await w.as_(), item)
    boss = await w.as_("manager", "north")
    r = await boss.get("/status")
    assert r.status_code == 200
    body = r.json()
    assert [c["id"] for c in body["canteens"]] == ["north"]
    assert body["canteens"][0]["stages"]["PLACED"] == 1


async def test_an_admin_sees_every_canteen_and_pending_refunds(w):
    await w.db.orders.insert_one(
        {
            "_id": "stuck",
            "canteen_id": "south",
            "status": "CANCELLED",
            "refund": {"status": "pending"},
        }
    )
    admin = await w.as_("admin")
    body = (await admin.get("/status")).json()
    assert {c["id"] for c in body["canteens"]} == {"north", "south"}
    assert body["refunds_pending"] == 1
    north = await w.as_("manager", "north")
    assert (await north.get("/status")).json()["refunds_pending"] == 0  # not their canteen


async def test_customers_and_crew_are_refused_and_anonymous_is_unauthenticated(w):
    assert (await (await w.as_()).get("/status")).status_code == 403
    assert (await (await w.as_("crew", "north")).get("/status")).status_code == 403
    assert (await w.client().get("/status")).status_code == 401
