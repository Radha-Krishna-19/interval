import asyncio
from datetime import timedelta

import jwt
import pytest

from app.core.security import _key, make_access_token

from .conftest import PASSWORD, code

NEW = "violet-lantern-ocean"
ROLL = "cb.sc.u4cse1@students.test.edu"


async def join(w, email=ROLL):
    c = w.client()
    r = await c.post("/auth/register", json={"email": email})
    assert r.status_code == 202
    return c, w.token()


async def finish(c, token, password=NEW):
    body = {"token": token, "name": "Asha", "password": password}
    return await c.post("/auth/complete", json=body)


async def login(w, email, password):
    return await w.client().post("/auth/login", json={"email": email, "password": password})


async def refresh_with(w, token):
    headers = {"cookie": f"iv_refresh={token}"}
    return await w.client().post("/auth/refresh", headers=headers)


class TestJoining:
    async def test_email_link_then_signed_in(self, w):
        c, token = await join(w)
        assert await w.db.users.count_documents({}) == 0  # nothing exists before the link
        r = await finish(c, token)
        assert r.status_code == 201
        user = r.json()["user"]
        assert (user["role"], user["group"]) == ("customer", "student")
        assert user["roll_number"] == "CB.SC.U4CSE1"
        assert "password_hash" not in r.text
        assert (await c.get("/auth/me")).json()["user"]["email"] == ROLL

    async def test_faculty_domain_gets_its_group_and_no_roll_number(self, w):
        user = (await finish(*await join(w, "prof@test.edu"))).json()["user"]
        assert (user["group"], user["roll_number"]) == ("faculty", None)

    @pytest.mark.parametrize(
        "email", ["me@gmail.com", "me@evil-students.test.edu", "me@students.test.edu.evil.com"]
    )
    async def test_outside_domains_refused(self, w, email):
        r = await w.client().post("/auth/register", json={"email": email})
        assert code(r) == "EMAIL_DOMAIN"

    async def test_plus_address_refused(self, w):
        r = await w.client().post("/auth/register", json={"email": "a+1@students.test.edu"})
        assert code(r) == "VALIDATION"

    async def test_link_works_once_even_in_parallel(self, w):
        _, token = await join(w)
        results = await asyncio.gather(*[finish(w.client(), token) for _ in range(6)])
        assert sorted(r.status_code for r in results) == [201, 400, 400, 400, 400, 400]

    async def test_link_expires(self, w):
        c, token = await join(w)
        w.after(hours=1, seconds=1)
        assert code(await finish(c, token)) == "LINK_INVALID"

    async def test_newer_link_cancels_older(self, w):
        c, old = await join(w)
        _, new = await join(w)
        assert code(await finish(c, old)) == "LINK_INVALID"
        assert (await finish(c, new)).status_code == 201

    async def test_existing_account_gets_same_answer_and_no_link(self, w):
        u = await w.user()
        a = await w.client().post("/auth/register", json={"email": u["email"]})
        assert "token" not in w.mail[-1]["text"]
        b = await w.client().post("/auth/register", json={"email": "new@students.test.edu"})
        assert (a.status_code, a.json()) == (b.status_code, b.json())

    async def test_reset_link_cannot_be_used_to_join(self, w):
        u = await w.user()
        await w.client().post("/auth/forgot-password", json={"email": u["email"]})
        assert code(await finish(w.client(), w.token())) == "LINK_INVALID"

    @pytest.mark.parametrize("bad", ["short", "aaaaaaaaaaaaaa", "x1y2z3" * 13, "é1b2c3d4" * 10])
    async def test_weak_or_too_long_passwords(self, w, bad):
        c, token = await join(w)
        r = await finish(c, token, bad)
        assert code(r) == "VALIDATION"
        assert bad not in r.text  # never echo a password
        assert (await finish(c, token)).status_code == 201  # and the link still works

    async def test_spaces_in_a_password_are_kept(self, w):
        await finish(*await join(w), "  spaced pass phrase  ")
        assert code(await login(w, ROLL, "spaced pass phrase")) == "BAD_LOGIN"
        assert code(await login(w, ROLL, "  spaced pass phrase  ")) == 200

    async def test_mail_flood_is_limited(self, w):
        for _ in range(3):
            await join(w)
        r = await w.client().post("/auth/register", json={"email": ROLL})
        assert code(r) == "TOO_MANY_ATTEMPTS" and int(r.headers["retry-after"]) > 0

    async def test_links_are_stored_hashed_and_kept_out_of_the_query(self, w):
        _, token = await join(w)
        assert await w.db.email_tokens.find_one({"_id": token}) is None
        assert "?" not in w.mail[-1]["text"] and "#token=" in w.mail[-1]["text"]


class TestLogin:
    async def test_cookies_are_locked_down(self, w):
        u = await w.user()
        r = await login(w, u["email"], PASSWORD)
        cookies = r.headers.get_list("set-cookie")
        assert len(cookies) == 2
        for c in cookies:
            assert "HttpOnly" in c and "SameSite=strict" in c
        assert any("iv_refresh" in c and "Path=/api/auth" in c for c in cookies)
        assert "token" not in r.text

    async def test_same_answer_for_wrong_password_and_unknown_user(self, w):
        u = await w.user()
        a = await login(w, u["email"], "nope")
        b = await login(w, "ghost@students.test.edu", "nope")
        assert a.status_code == b.status_code == 401 and a.json() == b.json()

    async def test_parallel_guesses_stop_at_ten(self, w):
        u = await w.user()
        rs = await asyncio.gather(*[login(w, u["email"], "wrong-password") for _ in range(30)])
        codes = [code(r) for r in rs]
        assert (codes.count("BAD_LOGIN"), codes.count("TOO_MANY_ATTEMPTS")) == (10, 20)

    async def test_good_logins_do_not_use_up_the_limit(self, w):
        u = await w.user()
        for _ in range(15):
            await w.sign_in(u)

    @pytest.mark.parametrize("body", [{"email": {"$gt": ""}, "password": {"$gt": ""}}, {}, [], "x"])
    async def test_database_operators_are_refused(self, w, body):
        assert code(await w.client().post("/auth/login", json=body)) == "VALIDATION"

    async def test_very_long_password_is_just_wrong(self, w):
        u = await w.user()
        assert code(await login(w, u["email"], "a" * 150)) == "BAD_LOGIN"

    async def test_disabled_account(self, w):
        u = await w.user(active=False)
        assert code(await login(w, u["email"], PASSWORD)) == "ACCOUNT_DISABLED"


class TestSessions:
    async def test_access_expires_then_refresh_renews(self, w):
        c = await w.as_()
        w.after(minutes=15, seconds=1)
        assert code(await c.get("/auth/me")) == "UNAUTHENTICATED"
        assert (await c.post("/auth/refresh")).status_code == 204
        assert (await c.get("/auth/me")).status_code == 200

    async def test_stolen_refresh_token_replayed_ends_the_session(self, w):
        c = await w.as_()
        old = c.cookies["iv_refresh"]
        await c.post("/auth/refresh")
        w.after(seconds=11)
        assert code(await refresh_with(w, old)) == "UNAUTHENTICATED"
        assert code(await c.get("/auth/me")) == "UNAUTHENTICATED"  # victim is signed out too
        assert code(await c.post("/auth/refresh")) == "UNAUTHENTICATED"

    async def test_two_tabs_refreshing_together_stay_signed_in(self, w):
        c = await w.as_()
        old = c.cookies["iv_refresh"]
        rs = await asyncio.gather(*[refresh_with(w, old) for _ in range(5)])
        assert sorted(str(code(r)) for r in rs) == ["204"] + ["REFRESH_RACE"] * 4
        assert (await c.get("/auth/me")).status_code == 200

    async def test_unknown_secret_cannot_end_someones_session(self, w):
        c = await w.as_()
        sid = c.cookies["iv_refresh"].split(".")[0]
        assert code(await refresh_with(w, f"{sid}.guess")) == "UNAUTHENTICATED"
        assert (await c.get("/auth/me")).status_code == 200

    async def test_session_ends_after_14_days(self, w):
        c = await w.as_()
        w.after(days=14, seconds=1)
        assert code(await c.post("/auth/refresh")) == "UNAUTHENTICATED"

    @pytest.mark.parametrize("path", ["/auth/logout", "/auth/logout-all"])
    async def test_sign_out_kills_copied_tokens_at_once(self, w, path):
        c = await w.as_()
        copy = {"cookie": f"iv_access={c.cookies['iv_access']}"}
        assert (await w.client().get("/auth/me", headers=copy)).status_code == 200
        assert (await c.post(path)).status_code == 204
        assert code(await w.client().get("/auth/me", headers=copy)) == "UNAUTHENTICATED"

    async def test_logout_works_after_the_access_token_expired(self, w):
        c = await w.as_()
        token = c.cookies["iv_refresh"]
        w.after(minutes=16)
        assert (await c.post("/auth/logout")).status_code == 204
        assert code(await refresh_with(w, token)) == "UNAUTHENTICATED"

    async def test_reset_signs_every_device_out(self, w):
        u = await w.user()
        a, b = await w.sign_in(u), await w.sign_in(u)
        await w.client().post("/auth/forgot-password", json={"email": u["email"]})
        body = {"token": w.token(), "password": NEW}
        assert (await w.client().post("/auth/reset-password", json=body)).status_code == 204
        assert code(await w.client().post("/auth/reset-password", json=body)) == "LINK_INVALID"
        for c in (a, b):
            assert code(await c.get("/auth/me")) == "UNAUTHENTICATED"
        assert (await login(w, u["email"], NEW)).status_code == 200

    async def test_change_password_keeps_this_device_only(self, w):
        u = await w.user()
        a, b = await w.sign_in(u), await w.sign_in(u)
        wrong = {"current_password": "nope", "new_password": NEW}
        assert code(await a.post("/auth/change-password", json=wrong)) == "WRONG_PASSWORD"
        right = {"current_password": PASSWORD, "new_password": NEW}
        assert (await a.post("/auth/change-password", json=right)).status_code == 204
        assert (await a.get("/auth/me")).status_code == 200
        assert code(await b.get("/auth/me")) == "UNAUTHENTICATED"

    async def test_forgot_password_never_reveals_accounts(self, w):
        u = await w.user()
        a = await w.client().post("/auth/forgot-password", json={"email": u["email"]})
        b = await w.client().post("/auth/forgot-password", json={"email": "x@students.test.edu"})
        assert a.json() == b.json() and len(w.mail) == 1


class TestForgedTokens:
    async def test_forgeries_are_refused(self, w):
        u = await w.user("admin")
        c = await w.sign_in(u)
        secret, now = w.ctx.settings.secret_key, w.time
        sid = (await w.db.sessions.find_one({}))["_id"]
        claims = {"sub": u["_id"], "sid": sid, "iat": now, "exp": now + timedelta(days=1)}
        key = _key(secret, "access")
        forged = [
            jwt.encode(claims, None, algorithm="none"),
            jwt.encode(claims, "default_secret-default_secret-default", algorithm="HS256"),
            jwt.encode(claims, secret, algorithm="HS256"),  # the raw secret isn't the key
            jwt.encode(claims, key + key, algorithm="HS512"),
            jwt.encode({"sub": u["_id"], "sid": sid}, key, algorithm="HS256"),  # no expiry
            make_access_token(secret, "user_other", sid, now),  # someone else's session
            "x.y.z",
            "",
        ]
        for token in forged:
            r = await w.client().get("/auth/me", headers={"cookie": f"iv_access={token}"})
            assert code(r) == "UNAUTHENTICATED"
        assert (await c.get("/auth/me")).status_code == 200


class TestDeleteAccount:
    async def test_personal_data_goes_but_orders_stay(self, w):
        u = await w.user(email="gone@students.test.edu")
        c = await w.sign_in(u)
        order = await w.order(c, await w.item())
        ok, bad = {"password": PASSWORD}, {"password": "no"}
        assert code(await c.post("/auth/delete-account", json=ok)) == "ACTIVE_ORDERS"
        assert (await w.db.users.find_one({"_id": u["_id"]}))["email"]  # nothing half-deleted
        await c.post(f"/orders/{order['id']}/cancel", json={})
        assert code(await c.post("/auth/delete-account", json=bad)) == "WRONG_PASSWORD"
        assert (await c.post("/auth/delete-account", json=ok)).status_code == 204
        left = await w.db.users.find_one({"_id": u["_id"]})
        assert "email" not in left and left["name"] == "Deleted user"
        assert await w.db.orders.count_documents({}) == 1
        assert code(await c.get("/auth/me")) == "UNAUTHENTICATED"
        assert (await finish(*await join(w, "gone@students.test.edu"))).status_code == 201

    async def test_two_deleted_accounts_do_not_clash(self, w):
        for _ in range(2):
            c = await w.as_()
            r = await c.post("/auth/delete-account", json={"password": PASSWORD})
            assert r.status_code == 204

    async def test_staff_cannot_delete_themselves(self, w):
        c = await w.as_("crew", "north")
        r = await c.post("/auth/delete-account", json={"password": PASSWORD})
        assert code(r) == "STAFF_ACCOUNT"
