"""Two-step sign-in: authenticator codes (TOTP) and recovery codes."""

import asyncio

from app.core import totp

from .conftest import PASSWORD, code

# RFC 6238 appendix B: secret "12345678901234567890", time 59 -> 94287082 (8 digits).
RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"


def test_matches_the_rfc_test_vector():
    assert totp.code_for_step(RFC_SECRET, totp.step_of(59)) == "287082"  # last 6 digits
    assert totp.code_for_step(RFC_SECRET, totp.step_of(1111111109)) == "081804"


def test_accepts_one_step_of_clock_drift_but_no_more():
    now = 1_700_000_000
    for offset, expected in ((-30, True), (0, True), (30, True), (-60, False), (60, False)):
        c = totp.code_for_step(RFC_SECRET, totp.step_of(now + offset))
        assert (totp.match(RFC_SECRET, c, now) is not None) is expected


def now_code(w, secret, seconds=0):
    return totp.code_for_step(secret, totp.step_of(w.time.timestamp() + seconds))


async def turn_on(w, client):
    r = await client.post("/auth/mfa/setup")
    assert r.status_code == 200, r.text
    secret = r.json()["secret"]
    assert r.json()["uri"].startswith("otpauth://totp/")
    r = await client.post("/auth/mfa/enable", json={"code": now_code(w, secret)})
    assert r.status_code == 200, r.text
    return secret, r.json()["recovery_codes"]


async def password_step(w, user):
    c = w.client()
    r = await c.post("/auth/login", json={"email": user["email"], "password": PASSWORD})
    assert r.status_code == 200
    return c, r.json()


async def test_password_alone_no_longer_signs_in(w):
    user = await w.user("manager", "north")
    c = await w.sign_in(user)
    secret, _ = await turn_on(w, c)
    w.after(seconds=60)

    c2, body = await password_step(w, user)
    assert body == {"mfa_required": True, "ticket": body["ticket"]}
    assert code(await c2.get("/auth/me")) == "UNAUTHENTICATED"  # no session from the password alone

    r = await c2.post(
        "/auth/mfa/verify", json={"ticket": body["ticket"], "code": now_code(w, secret)}
    )
    assert r.status_code == 200, r.text
    assert r.json()["user"]["mfa"] is True
    assert (await c2.get("/auth/me")).status_code == 200


async def test_a_wrong_setup_code_never_turns_it_on(w):
    c = await w.as_("manager", "north")
    await c.post("/auth/mfa/setup")
    assert code(await c.post("/auth/mfa/enable", json={"code": "000000"})) == "BAD_CODE"
    assert (await c.get("/auth/me")).json()["user"]["mfa"] is False


async def test_the_same_code_cannot_be_used_twice(w):
    user = await w.user("admin")
    secret, _ = await turn_on(w, await w.sign_in(user))
    w.after(seconds=60)
    c, body = await password_step(w, user)
    good = now_code(w, secret)
    assert (
        await c.post("/auth/mfa/verify", json={"ticket": body["ticket"], "code": good})
    ).status_code == 200
    c2, body2 = await password_step(w, user)  # someone who watched it being typed
    r = await c2.post("/auth/mfa/verify", json={"ticket": body2["ticket"], "code": good})
    assert code(r) == "BAD_CODE"


async def test_two_requests_racing_with_one_code_sign_in_once(w):
    user = await w.user("admin")
    secret, _ = await turn_on(w, await w.sign_in(user))
    w.after(seconds=60)
    (c1, b1), (c2, b2) = await password_step(w, user), await password_step(w, user)
    good = now_code(w, secret)
    results = await asyncio.gather(
        c1.post("/auth/mfa/verify", json={"ticket": b1["ticket"], "code": good}),
        c2.post("/auth/mfa/verify", json={"ticket": b2["ticket"], "code": good}),
    )
    assert sorted(r.status_code for r in results) == [200, 400]


async def test_recovery_codes_work_once_each(w):
    user = await w.user("manager", "north")
    _, codes = await turn_on(w, await w.sign_in(user))
    assert len(codes) == len(set(codes)) == 8
    c, body = await password_step(w, user)
    r = await c.post("/auth/mfa/verify", json={"ticket": body["ticket"], "code": codes[0]})
    assert r.status_code == 200
    c, body = await password_step(w, user)
    r = await c.post("/auth/mfa/verify", json={"ticket": body["ticket"], "code": codes[0]})
    assert code(r) == "BAD_CODE"
    stored = (await w.db.users.find_one({"_id": user["_id"]}))["mfa"]["recovery"]
    assert codes[1] not in stored  # hashed at rest


async def test_guessing_codes_is_stopped(w):
    user = await w.user("admin")
    await turn_on(w, await w.sign_in(user))
    c, body = await password_step(w, user)
    statuses = []
    for guess in range(7):
        r = await c.post(
            "/auth/mfa/verify", json={"ticket": body["ticket"], "code": f"{guess:06d}"}
        )
        statuses.append(r.status_code)
    assert statuses[:5] == [400] * 5 and 429 in statuses[5:]


async def test_the_ticket_expires_and_is_not_a_session(w):
    user = await w.user("admin")
    secret, _ = await turn_on(w, await w.sign_in(user))
    c, body = await password_step(w, user)
    w.after(minutes=6)
    r = await c.post(
        "/auth/mfa/verify", json={"ticket": body["ticket"], "code": now_code(w, secret)}
    )
    assert code(r) == "LINK_INVALID"


async def test_turning_off_needs_password_and_code(w):
    user = await w.user("manager", "north")
    c = await w.sign_in(user)
    secret, _ = await turn_on(w, c)
    w.after(seconds=60)
    r = await c.post(
        "/auth/mfa/disable", json={"password": "wrong-password", "code": now_code(w, secret)}
    )
    assert code(r) == "WRONG_PASSWORD"
    r = await c.post("/auth/mfa/disable", json={"password": PASSWORD, "code": "000000"})
    assert code(r) == "BAD_CODE"
    r = await c.post("/auth/mfa/disable", json={"password": PASSWORD, "code": now_code(w, secret)})
    assert r.status_code == 204
    _, body = await password_step(w, user)
    assert body["user"]["mfa"] is False


async def test_roles_named_in_settings_are_asked_to_turn_it_on(w):
    w.ctx.settings.mfa_roles = "admin,manager"
    manager = await w.sign_in(await w.user("manager", "north"))
    student = await w.as_()
    assert (await manager.get("/auth/me")).json()["user"]["mfa_required"] is True
    assert (await student.get("/auth/me")).json()["user"]["mfa_required"] is False
