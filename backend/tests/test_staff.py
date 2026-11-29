import asyncio

import pytest

from .conftest import code

NEW = "violet-lantern-ocean"


def invite(role="crew", canteen="north", email="cook@gmail.com"):
    return {"email": email, "role": role, "canteen_id": canteen}


async def accept(w, token):
    body = {"token": token, "name": "Ravi", "password": NEW}
    return await w.client().post("/auth/complete", json=body)


class TestInvites:
    async def test_admin_invites_crew_who_joins_with_that_role(self, w):
        admin = await w.as_("admin")
        assert (await admin.post("/users/invite", json=invite())).status_code == 202
        user = (await accept(w, w.token())).json()["user"]
        assert (user["role"], user["canteen_id"]) == ("crew", "north")

    @pytest.mark.parametrize(
        "body", [invite("manager"), invite("admin", None), invite("crew", "south")]
    )
    async def test_manager_cannot_give_more_access_than_they_have(self, w, body):
        m = await w.as_("manager", "north")
        assert code(await m.post("/users/invite", json=body)) == "FORBIDDEN"

    async def test_manager_invites_own_crew(self, w):
        m = await w.as_("manager", "north")
        assert (await m.post("/users/invite", json=invite())).status_code == 202

    @pytest.mark.parametrize("role,canteen", [("crew", None), ("admin", "north")])
    async def test_role_and_canteen_must_match(self, w, role, canteen):
        admin = await w.as_("admin")
        assert code(await admin.post("/users/invite", json=invite(role, canteen))) == "VALIDATION"

    async def test_customer_role_cannot_be_invited(self, w):
        admin = await w.as_("admin")
        assert (
            code(await admin.post("/users/invite", json=invite("customer", None))) == "VALIDATION"
        )

    async def test_removing_the_inviter_cancels_their_invites(self, w):
        admin, bad = await w.as_("admin"), await w.as_("admin")
        await bad.post("/users/invite", json=invite("admin", None))
        token = w.token()
        await admin.patch(f"/users/{bad.user['_id']}", json={"active": False})
        assert code(await accept(w, token)) == "LINK_INVALID"

    async def test_invite_to_a_closed_canteen_fails(self, w):
        admin = await w.as_("admin")
        await admin.post("/users/invite", json=invite())
        await w.db.canteens.update_one({"_id": "north"}, {"$set": {"active": False}})
        assert code(await accept(w, w.token())) == "LINK_INVALID"

    async def test_an_existing_account_cannot_be_invited(self, w):
        admin, u = await w.as_("admin"), await w.user()
        r = await admin.post("/users/invite", json=invite(email=u["email"]))
        assert code(r) == "ACCOUNT_EXISTS"


class TestManaging:
    async def test_disabling_someone_cuts_them_off_at_once(self, w):
        admin, crew = await w.as_("admin"), await w.as_("crew", "north")
        r = await admin.patch(f"/users/{crew.user['_id']}", json={"active": False})
        assert r.status_code == 200
        assert code(await crew.get("/auth/me")) == "UNAUTHENTICATED"
        assert code(await crew.post("/auth/refresh")) == "UNAUTHENTICATED"

    async def test_demotion_takes_effect_at_once(self, w):
        admin, m = await w.as_("admin"), await w.as_("manager", "north")
        await admin.patch(f"/users/{m.user['_id']}", json={"role": "customer"})
        assert (await w.db.users.find_one({"_id": m.user["_id"]}))["canteen_id"] is None
        assert code(await m.get("/users")) == "UNAUTHENTICATED"

    async def test_manager_sees_and_changes_only_own_crew(self, w):
        m = await w.as_("manager", "north")
        mine, other = await w.user("crew", "north"), await w.user("crew", "south")
        boss, student = await w.user("manager", "north"), await w.user()
        listed = {u["id"] for u in (await m.get("/users")).json()["users"]}
        assert mine["_id"] in listed and other["_id"] not in listed and student["_id"] not in listed
        for hidden in (other, boss, student):
            r = await m.patch(f"/users/{hidden['_id']}", json={"active": False})
            assert code(r) == "NOT_FOUND"
        url = f"/users/{mine['_id']}"
        assert code(await m.patch(url, json={"role": "admin"})) == "FORBIDDEN"
        assert (await m.patch(url, json={"active": False})).status_code == 200

    @pytest.mark.parametrize("role,canteen", [("customer", None), ("crew", "north")])
    async def test_others_cannot_manage_people(self, w, role, canteen):
        c = await w.as_(role, canteen)
        assert code(await c.get("/users")) == "FORBIDDEN"
        assert code(await c.post("/users/invite", json=invite())) == "FORBIDDEN"

    async def test_nobody_changes_their_own_access(self, w):
        admin = await w.as_("admin")
        r = await admin.patch(f"/users/{admin.user['_id']}", json={"active": False})
        assert code(r) == "OWN_ACCOUNT"

    async def test_two_admins_removing_each_other_leaves_one(self, w):
        for _ in range(5):
            a, b = await w.as_("admin"), await w.as_("admin")
            await asyncio.gather(
                a.patch(f"/users/{b.user['_id']}", json={"active": False}),
                b.patch(f"/users/{a.user['_id']}", json={"active": False}),
            )
            assert await w.db.users.count_documents({"role": "admin", "active": True}) == 1
            await w.db.users.delete_many({})

    async def test_crew_needs_a_canteen(self, w):
        admin, u = await w.as_("admin"), await w.user()
        r = await admin.patch(f"/users/{u['_id']}", json={"role": "crew"})
        assert code(r) == "CANTEEN_REQUIRED"

    @pytest.mark.parametrize(
        "body", [{}, {"role": None}, {"active": None}, {"password_hash": "x"}, {"email": "a@b.co"}]
    )
    async def test_odd_updates_refused(self, w, body):
        admin, u = await w.as_("admin"), await w.user()
        assert code(await admin.patch(f"/users/{u['_id']}", json=body)) == "VALIDATION"

    async def test_search_is_plain_text_not_a_pattern(self, w):
        admin = await w.as_("admin")
        assert (await admin.get("/users", params={"search": ".*"})).json()["users"] == []
        assert (await admin.get("/users", params={"search": "(a+)+$"})).status_code == 200
