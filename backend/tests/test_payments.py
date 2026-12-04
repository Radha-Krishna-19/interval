"""Paying in the app (test mode), refunds, and the rules that protect both sides."""

import asyncio
import hashlib
import hmac
import json

import httpx
import pytest

from app.core.config import Settings
from app.core.errors import AppError
from app.services.gateway import PretendGateway, Razorpay

from .conftest import code
from .test_orders import otp, ready
from .test_platform import GOOD


class Flaky(PretendGateway):
    """The pretend gateway, but we decide when it fails and we count refunds."""

    def __init__(self, secret, down=False, refunds_down=False):
        super().__init__(secret)
        self.down, self.refunds_down, self.refunds = down, refunds_down, []

    async def create(self, amount, receipt):
        if self.down:
            raise AppError(502, "PAYMENT_UNAVAILABLE", "down")
        return await super().create(amount, receipt)

    async def refund(self, payment_id, amount):
        if self.refunds_down:
            raise AppError(502, "PAYMENT_UNAVAILABLE", "down")
        self.refunds.append(amount)
        return await super().refund(payment_id, amount)


@pytest.fixture
def gw(w):
    w.ctx.gateway = Flaky(w.ctx.gateway.secret)
    return w.ctx.gateway


async def start(w, c, *parts):
    r = await w.checkout(c, *parts)
    assert r.status_code == 201, r.text
    return r.json()


async def status(c, order_id):
    return (await c.get(f"/orders/{order_id}")).json()["order"]


class TestPaying:
    async def test_the_kitchen_sees_nothing_until_it_is_paid(self, w, gw):
        c, crew, item = await w.as_(), await w.as_("crew", "north"), await w.item(price=40)
        made = await start(w, c, w.cart(item, qty=2))
        [order], pay = made["orders"], made["payment"]
        assert (order["status"], order["paid"], pay["amount"], pay["gateway"]) == (
            "PAYING",
            False,
            80,
            "test",
        )
        assert (await crew.get("/orders/board/north")).json()["orders"] == []
        url = f"/orders/{order['id']}/advance"
        assert code(await crew.post(url, json={"to": "PREPARING"})) == "INVALID_TRANSITION"
        paid = await w.pay(c, pay)
        assert (paid["payment"]["status"], paid["orders"][0]["status"]) == ("paid", "PLACED")
        assert paid["orders"][0]["paid"] is True
        assert len((await crew.get("/orders/board/north")).json()["orders"]) == 1

    @pytest.mark.parametrize("signature", ["0" * 64, "f" * 64])
    async def test_a_browser_cannot_fake_a_payment(self, w, gw, signature):
        c, item = await w.as_(), await w.item()
        made = await start(w, c, w.cart(item))
        body = {"gateway_payment_id": "pay_fake123", "signature": signature}
        r = await c.post(f"/payments/{made['payment']['id']}/confirm", json=body)
        assert code(r) == "BAD_SIGNATURE"
        assert (await status(c, made["orders"][0]["id"]))["status"] == "PAYING"

    async def test_a_signature_for_another_payment_does_not_work(self, w, gw):
        c, item = await w.as_(), await w.item()
        a, b = await start(w, c, w.cart(item)), await start(w, c, w.cart(item))
        signed = (await c.post(f"/payments/{a['payment']['id']}/test-pay")).json()
        r = await c.post(f"/payments/{b['payment']['id']}/confirm", json=signed)
        assert code(r) == "BAD_SIGNATURE"

    async def test_someone_elses_payment_is_invisible(self, w, gw):
        c, item = await w.as_(), await w.item()
        made = await start(w, c, w.cart(item))
        other = await w.as_()
        pid = made["payment"]["id"]
        assert code(await other.get(f"/payments/{pid}")) == "NOT_FOUND"
        assert code(await other.post(f"/payments/{pid}/test-pay")) == "NOT_FOUND"

    async def test_confirming_five_times_at_once_places_it_once(self, w, gw):
        c, item = await w.as_(), await w.item()
        made = await start(w, c, w.cart(item))
        pid = made["payment"]["id"]
        signed = (await c.post(f"/payments/{pid}/test-pay")).json()
        rs = await asyncio.gather(
            *[c.post(f"/payments/{pid}/confirm", json=signed) for _ in range(5)]
        )
        assert [r.status_code for r in rs] == [200] * 5
        doc = await w.db.orders.find_one({})
        assert [h["status"] for h in doc["history"]] == ["PAYING", "PLACED"]

    async def test_one_payment_for_a_two_canteen_cart(self, w, gw):
        c, a, b = await w.as_(), await w.item(price=30), await w.item("south", price=20)
        made = await start(w, c, w.cart(a), w.cart(b, cid="south"))
        assert made["payment"]["amount"] == 50
        paid = await w.pay(c, made["payment"])
        assert [o["status"] for o in paid["orders"]] == ["PLACED", "PLACED"]

    async def test_a_retry_of_checkout_returns_the_same_payment(self, w, gw):
        c, item = await w.as_(), await w.item()
        a = await w.checkout(c, w.cart(item), key="same-key-123")
        b = await w.checkout(c, w.cart(item), key="same-key-123")
        assert a.json()["payment"]["id"] == b.json()["payment"]["id"]
        assert a.json()["payment"]["gateway_order_id"] == b.json()["payment"]["gateway_order_id"]

    async def test_ready_by_counts_from_payment(self, w, gw):
        c, item = await w.as_(), await w.item(prep_minutes=6)
        made = await start(w, c, w.cart(item))
        w.after(minutes=4)
        paid = await w.pay(c, made["payment"])
        assert paid["orders"][0]["ready_by"].startswith("2026-12-01T03:40")  # 09:04 + 6


class TestNotPaid:
    async def test_after_ten_minutes_the_food_goes_back_on_sale(self, w, gw):
        c, item = await w.as_(), await w.item(daily_stock=1)
        made = await start(w, c, w.cart(item))
        assert await w.stock_used(item) == 1
        w.after(minutes=10, seconds=1)
        got = await status(c, made["orders"][0]["id"])
        assert (got["status"], got["refund"]) == ("CANCELLED", None)
        assert await w.stock_used(item) == 0

    async def test_paying_too_late_is_refunded_in_full(self, w, gw):
        c, item = await w.as_(), await w.item(price=60)
        made = await start(w, c, w.cart(item))
        pid = made["payment"]["id"]
        signed = (await c.post(f"/payments/{pid}/test-pay")).json()
        w.after(minutes=11)
        await c.post("/auth/refresh")
        await status(c, made["orders"][0]["id"])  # the sweep cancels it
        r = await c.post(f"/payments/{pid}/confirm", json=signed)
        assert code(r) == "PAYMENT_TOO_LATE"
        assert gw.refunds == [60]
        doc = await w.db.payments.find_one({"_id": pid})
        assert doc["refunds"][0]["status"] == "done"

    async def test_cancelled_in_another_tab_then_paid(self, w, gw):
        c, a, b = await w.as_(), await w.item(price=30), await w.item("south", price=20)
        made = await start(w, c, w.cart(a), w.cart(b, cid="south"))
        _, south = made["orders"]
        await c.post(f"/orders/{south['id']}/cancel", json={})
        paid = await w.pay(c, made["payment"])
        assert [o["status"] for o in paid["orders"]] == ["PLACED", "CANCELLED"]
        assert gw.refunds == [20]

    async def test_gateway_down_at_checkout_holds_nothing(self, w, gw):
        gw.down = True
        c, item = await w.as_(), await w.item(daily_stock=5)
        assert code(await w.checkout(c, w.cart(item))) == "PAYMENT_UNAVAILABLE"
        assert await w.stock_used(item) == 0
        assert await w.db.orders.count_documents({"status": "CANCELLED"}) == 1


class TestRefunds:
    async def test_customer_cancels_before_cooking(self, w, gw):
        c, item = await w.as_(), await w.item(price=45)
        order = await w.order(c, item)
        r = await c.post(f"/orders/{order['id']}/cancel", json={})
        assert r.json()["order"]["refund"]["status"] == "done"
        assert gw.refunds == [45]

    async def test_cancelling_an_unpaid_order_refunds_nothing(self, w, gw):
        c, item = await w.as_(), await w.item()
        order = await w.order(c, item, pay=False)
        r = await c.post(f"/orders/{order['id']}/cancel", json={})
        assert (r.json()["order"]["status"], r.json()["order"]["refund"]) == ("CANCELLED", None)
        assert gw.refunds == []

    async def test_double_cancel_refunds_once(self, w, gw):
        c, item = await w.as_(), await w.item(price=45)
        order = await w.order(c, item)
        await asyncio.gather(*[c.post(f"/orders/{order['id']}/cancel", json={}) for _ in range(6)])
        assert gw.refunds == [45]

    async def test_refunding_the_same_order_again_does_nothing(self, w, gw):
        from app.services import payments

        c, item = await w.as_(), await w.item(price=45)
        order = await w.order(c, item)
        await c.post(f"/orders/{order['id']}/cancel", json={})
        doc = await w.db.orders.find_one({"_id": order["id"]})
        await payments.refund_order(w.ctx, doc)  # a bug elsewhere calling it twice
        assert gw.refunds == [45]

    async def test_the_canteen_cancels_while_cooking(self, w, gw):
        c, crew, item = await w.as_(), await w.as_("crew", "north"), await w.item(price=45)
        order = await w.order(c, item)
        await crew.post(f"/orders/{order['id']}/advance", json={"to": "PREPARING"})
        assert code(await c.post(f"/orders/{order['id']}/cancel", json={})) == (
            "INVALID_TRANSITION"
        )
        body = {"reason": "gas ran out"}
        r = await crew.post(f"/orders/{order['id']}/cancel", json=body)
        assert r.json()["order"]["refund"]["amount"] == 45

    async def test_no_refund_for_a_no_show(self, w, gw):
        c, crew, item = await w.as_(), await w.as_("crew", "north"), await w.item()
        order = await w.order(c, item)
        await ready(w, crew, order)
        w.after(minutes=31)
        await c.post("/auth/refresh")
        got = await status(c, order["id"])
        assert (got["status"], got["refund"], gw.refunds) == ("EXPIRED", None, [])

    async def test_the_rule_is_shown_before_paying(self, w, gw):
        c, item = await w.as_(), await w.item()
        quote = (await c.post("/orders/quote", json={"orders": [w.cart(item)]})).json()
        assert "no refund" in quote["refund_rule"]

    async def test_a_failed_refund_is_retried(self, w, gw):
        c, item = await w.as_(), await w.item(price=45)
        order = await w.order(c, item)
        gw.refunds_down = True
        r = await c.post(f"/orders/{order['id']}/cancel", json={})
        assert r.json()["order"]["refund"]["status"] == "pending"
        gw.refunds_down = False
        assert (await status(c, order["id"]))["refund"]["status"] == "pending"  # not yet
        w.after(minutes=2, seconds=1)
        await c.post("/auth/refresh")
        assert (await status(c, order["id"]))["refund"]["status"] == "done"
        assert gw.refunds == [45]

    async def test_collected_orders_were_already_paid(self, w, gw):
        c, crew, item = await w.as_(), await w.as_("crew", "north"), await w.item()
        order = await w.order(c, item)
        await ready(w, crew, order)
        r = await crew.post(f"/orders/{order['id']}/collect", json={"code": otp(w, order["id"])})
        assert (r.json()["order"]["status"], r.json()["order"]["paid"]) == ("COLLECTED", True)


class TestWebhook:
    SECRET = "whsec_test_123456"

    def signed(self, body: dict) -> tuple[bytes, dict]:
        raw = json.dumps(body).encode()
        sig = hmac.new(self.SECRET.encode(), raw, hashlib.sha256).hexdigest()
        return raw, {"x-razorpay-signature": sig, "content-type": "application/json"}

    def event(self, gateway_order_id):
        entity = {"id": "pay_hook123456", "order_id": gateway_order_id}
        return {"event": "payment.captured", "payload": {"payment": {"entity": entity}}}

    async def test_places_the_order_even_if_the_browser_closed(self, w, gw):
        w.ctx.settings.razorpay_webhook_secret = self.SECRET
        c, item = await w.as_(), await w.item()
        made = await start(w, c, w.cart(item))
        raw, headers = self.signed(self.event(made["payment"]["gateway_order_id"]))
        bare = httpx.AsyncClient(  # a server, not a browser: no Origin, no cookies
            transport=httpx.ASGITransport(app=w.asgi), base_url="http://test/api"
        )
        r = await bare.post("/payments/webhook", content=raw, headers=headers)
        assert r.status_code == 200
        assert (await status(c, made["orders"][0]["id"]))["status"] == "PLACED"
        r = await bare.post("/payments/webhook", content=raw, headers=headers)  # sent twice
        doc = await w.db.orders.find_one({})
        assert [h["status"] for h in doc["history"]] == ["PAYING", "PLACED"]

    @pytest.mark.parametrize("secret", ["", "wrong-secret"])
    async def test_unsigned_or_wrongly_signed_is_refused(self, w, gw, secret):
        w.ctx.settings.razorpay_webhook_secret = secret
        c, item = await w.as_(), await w.item()
        made = await start(w, c, w.cart(item))
        raw, headers = self.signed(self.event(made["payment"]["gateway_order_id"]))
        r = await w.client().post("/payments/webhook", content=raw, headers=headers)
        assert code(r) == "BAD_SIGNATURE"
        assert (await status(c, made["orders"][0]["id"]))["status"] == "PAYING"


class TestRazorpay:
    def test_live_keys_are_refused(self):
        with pytest.raises(ValueError, match="TEST keys"):
            Settings(
                **GOOD, payments="razorpay", razorpay_key_id="rzp_live_x", razorpay_key_secret="s"
            )
        with pytest.raises(ValueError):
            Settings(**GOOD, payments="razorpay")
        ok = Settings(
            **GOOD, payments="razorpay", razorpay_key_id="rzp_test_x", razorpay_key_secret="s"
        )
        assert ok.payments == "razorpay"

    async def test_amounts_go_in_paise_and_signatures_are_checked(self):
        seen = []

        def fake(request):
            seen.append(json.loads(request.content))
            return httpx.Response(200, json={"id": "order_RZP123"})

        rzp = Razorpay("rzp_test_x", "secret", transport=httpx.MockTransport(fake))
        assert await rzp.create(45, "pay_abc") == "order_RZP123"
        assert seen[0]["amount"] == 4500 and seen[0]["currency"] == "INR"
        good = hmac.new(b"secret", b"order_RZP123|pay_1", hashlib.sha256).hexdigest()
        assert rzp.verify("order_RZP123", "pay_1", good)
        assert not rzp.verify("order_RZP123", "pay_2", good)

    async def test_razorpay_errors_become_a_polite_502(self):
        rzp = Razorpay(
            "rzp_test_x", "s", transport=httpx.MockTransport(lambda r: httpx.Response(500))
        )
        with pytest.raises(AppError) as e:
            await rzp.create(10, "x")
        assert e.value.code == "PAYMENT_UNAVAILABLE"

    async def test_no_pretend_pay_button_with_a_real_gateway(self, w):
        w.ctx.gateway = Razorpay(
            "rzp_test_x",
            "s",
            transport=httpx.MockTransport(
                lambda r: httpx.Response(200, json={"id": "order_RZP999"})
            ),
        )
        c, item = await w.as_(), await w.item()
        made = await start(w, c, w.cart(item))
        assert made["payment"]["key_id"] == "rzp_test_x"
        assert code(await c.post(f"/payments/{made['payment']['id']}/test-pay")) == "NOT_FOUND"
