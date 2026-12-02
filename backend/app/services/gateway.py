"""Talking to the payment gateway. Two of them, with the same three abilities:

    create(amount, receipt)        -> the gateway's order id, before the customer pays
    verify(order_id, payment_id, signature) -> did the gateway really sign this payment?
    refund(payment_id, amount)     -> the gateway's refund id

PretendGateway  pretend money, no keys, for the demo and the tests.
Razorpay      the real Razorpay checkout, TEST keys only (config.py refuses live ones).

Amounts are whole rupees here; Razorpay counts in paise.
"""

import hashlib
import hmac
from uuid import uuid4

import httpx

from ..core.errors import AppError


def _sign(secret: str, message: str) -> str:
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()


def gateway_unavailable() -> AppError:
    return AppError(502, "PAYMENT_UNAVAILABLE", "Payments are not responding. Please try again.")


class PretendGateway:
    """Behaves like a gateway, signs like one, and never touches money."""

    name = "test"
    key_id = None

    def __init__(self, secret: str):
        self.secret = secret

    async def create(self, amount: int, receipt: str) -> str:
        return f"test_order_{uuid4().hex[:14]}"

    def sign(self, order_id: str, payment_id: str) -> str:
        """What the gateway would hand the browser after a payment (used by 'Pay')."""
        return _sign(self.secret, f"{order_id}|{payment_id}")

    def verify(self, order_id: str, payment_id: str, signature: str) -> bool:
        return hmac.compare_digest(self.sign(order_id, payment_id), signature)

    async def refund(self, payment_id: str, amount: int) -> str:
        return f"test_rfnd_{uuid4().hex[:14]}"


class Razorpay:
    name = "razorpay"
    API = "https://api.razorpay.com/v1"

    def __init__(self, key_id: str, key_secret: str, transport=None):
        self.key_id, self.key_secret = key_id, key_secret
        self.transport = transport  # tests pass a fake Razorpay

    async def _post(self, path: str, body: dict) -> dict:
        try:
            async with httpx.AsyncClient(
                auth=(self.key_id, self.key_secret), timeout=10, transport=self.transport
            ) as c:
                r = await c.post(f"{self.API}{path}", json=body)
        except httpx.HTTPError:
            raise gateway_unavailable() from None
        if r.status_code >= 400:
            raise gateway_unavailable()
        return r.json()

    async def create(self, amount: int, receipt: str) -> str:
        body = {"amount": amount * 100, "currency": "INR", "receipt": receipt[:40]}
        return (await self._post("/orders", body))["id"]

    def verify(self, order_id: str, payment_id: str, signature: str) -> bool:
        good = _sign(self.key_secret, f"{order_id}|{payment_id}")
        return hmac.compare_digest(good, signature)

    async def refund(self, payment_id: str, amount: int) -> str:
        body = {"amount": amount * 100, "speed": "normal"}
        return (await self._post(f"/payments/{payment_id}/refund", body))["id"]


def webhook_ok(secret: str, raw: bytes, signature: str) -> bool:
    good = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return bool(secret) and hmac.compare_digest(good, signature)


def gateway_for(settings):
    if settings.payments == "razorpay":
        return Razorpay(settings.razorpay_key_id, settings.razorpay_key_secret)
    return PretendGateway(settings.secret_key + ":test-gateway")
