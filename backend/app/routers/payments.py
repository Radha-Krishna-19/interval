import json

from fastapi import APIRouter, Request

from .. import schemas as s
from ..core.errors import AppError
from ..deps import CtxDep, CustomerActor
from ..services import gateway, orders, payments

router = APIRouter(prefix="/payments", tags=["payments"])


def _out(ctx, found: dict, actor) -> dict:
    return {
        "payment": payments.view(ctx, found["payment"]),
        "orders": [orders.view(ctx, o, actor) for o in found["orders"]],
    }


@router.get("/{payment_id}")
async def one(payment_id: s.Id, ctx: CtxDep, actor: CustomerActor):
    p = await payments.mine(ctx, actor, payment_id)
    await orders.sweep(ctx, {"_id": {"$in": p["order_ids"]}})
    return _out(ctx, await payments.result(ctx, payment_id), actor)


@router.post("/{payment_id}/confirm")
async def confirm(payment_id: s.Id, body: s.PaidIn, ctx: CtxDep, actor: CustomerActor):
    found = await payments.confirm(ctx, actor, payment_id, body.gateway_payment_id, body.signature)
    return _out(ctx, found, actor)


@router.post("/{payment_id}/test-pay")
async def test_pay(payment_id: s.Id, ctx: CtxDep, actor: CustomerActor):
    """Only with the pretend gateway: stands in for the bank's 'Pay' screen."""
    return await payments.test_pay(ctx, actor, payment_id)


@router.post("/webhook", include_in_schema=False)
async def webhook(request: Request, ctx: CtxDep):
    """Razorpay tells us directly, in case the customer's browser closed after paying.
    No login and no Origin: the body is signed with a secret instead."""
    raw = await request.body()
    secret = ctx.settings.razorpay_webhook_secret
    if not gateway.webhook_ok(secret, raw, request.headers.get("x-razorpay-signature", "")):
        raise AppError(400, "BAD_SIGNATURE", "Unsigned")
    event = json.loads(raw)
    if event.get("event") not in ("payment.captured", "order.paid"):
        return {"ok": True}
    entity = event["payload"]["payment"]["entity"]
    p = await ctx.db.payments.find_one({"gateway_order_id": entity["order_id"]})
    if p:
        try:
            await payments.settle(ctx, p, entity["id"])
        except AppError:
            pass  # too late: settle() already refunded it
    return {"ok": True}
