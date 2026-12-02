"""Paying in the app, and getting money back.

1. Checkout reserves the food (stock taken) and makes ONE payment for the whole cart.
   The orders wait as PAYING; the kitchen can't see them yet.
2. The customer pays at the gateway. The gateway signs (gateway order id | payment id)
   with a secret only it and we know, so a browser can't fake "I paid".
3. We check the signature, then in one transaction mark the payment paid and move each
   order to PLACED with an honest ready-by. The webhook does the same thing, so whichever
   arrives first wins and the other changes nothing.
4. Not paid within 10 minutes: the orders are cancelled and the food goes back on sale.

Refunds: in full whenever the order is cancelled after paying, whoever cancels it.
Never for a no-show (ready, and not collected within 30 minutes); the customer is
told this before paying.
"""

from datetime import timedelta
from uuid import uuid4

from pymongo import ReturnDocument

from ..core.context import Ctx
from ..core.errors import AppError, not_found
from ..core.roles import Actor
from . import queue
from .statuses import CANCELLED, PAYING, PLACED

PAY_WITHIN = timedelta(minutes=10)
NO_SHOW_RULE = (
    "Not collected within 30 minutes of being ready? The food is given away and there is "
    "no refund. Cancelled before cooking, or by the canteen: refunded in full."
)


def view(ctx: Ctx, p: dict) -> dict:
    return {
        "id": p["_id"],
        "amount": p["amount"],
        "status": p["status"],  # created, paid, refunded
        "gateway": p["gateway"],
        "key_id": ctx.gateway.key_id,  # public by design: the checkout needs it
        "gateway_order_id": p["gateway_order_id"],
        "pay_by": p["pay_by"],
        "order_ids": p["order_ids"],
    }


def new_payment(ctx: Ctx, actor: Actor, orders: list[dict], key: str) -> dict:
    """Written in the SAME transaction as the orders it pays for."""
    return {
        "_id": f"pay_{uuid4().hex}",
        "customer_id": actor.id,
        "idempotency_key": key,
        "order_ids": [o["_id"] for o in orders],
        "amount": sum(o["total"] for o in orders),
        "gateway": ctx.gateway.name,
        "gateway_order_id": None,
        "gateway_payment_id": None,
        "status": "created",
        "pay_by": ctx.now() + PAY_WITHIN,
        "created_at": ctx.now(),
    }


async def open_at_gateway(ctx: Ctx, payment: dict) -> dict:
    """Ask the gateway for its order id. Done after our commit: a network call must never
    sit inside a database transaction. A retry of the same checkout reuses the id."""
    if payment["gateway_order_id"]:
        return payment
    gid = await ctx.gateway.create(payment["amount"], payment["_id"])
    found = await ctx.db.payments.find_one_and_update(
        {"_id": payment["_id"], "gateway_order_id": None},
        {"$set": {"gateway_order_id": gid}},
        return_document=ReturnDocument.AFTER,
    )
    return found or await ctx.db.payments.find_one({"_id": payment["_id"]})


async def mine(ctx: Ctx, actor: Actor, payment_id: str) -> dict:
    p = await ctx.db.payments.find_one({"_id": payment_id, "customer_id": actor.id})
    if not p:
        raise not_found("Payment")
    return p


async def confirm(ctx: Ctx, actor: Actor, payment_id: str, gpid: str, signature: str) -> dict:
    p = await mine(ctx, actor, payment_id)
    if not p["gateway_order_id"] or not ctx.gateway.verify(p["gateway_order_id"], gpid, signature):
        raise AppError(400, "BAD_SIGNATURE", "That payment could not be verified")
    return await settle(ctx, p, gpid)


async def test_pay(ctx: Ctx, actor: Actor, payment_id: str) -> dict:
    """The pretend gateway's 'Pay' button: what a real one hands back after paying."""
    if ctx.gateway.name != "test":
        raise not_found("Page")
    p = await mine(ctx, actor, payment_id)
    if not p["gateway_order_id"]:
        p = await open_at_gateway(ctx, p)
    gpid = f"test_pay_{uuid4().hex[:14]}"
    return {"gateway_payment_id": gpid, "signature": ctx.gateway.sign(p["gateway_order_id"], gpid)}


async def settle(ctx: Ctx, p: dict, gpid: str) -> dict:
    """Paid. Idempotent: the browser and the webhook may both get here."""
    from .orders import publish_all

    now = ctx.now()

    async def work(session):
        claimed = await ctx.db.payments.find_one_and_update(
            {"_id": p["_id"], "status": "created"},
            {"$set": {"status": "paid", "gateway_payment_id": gpid, "paid_at": now}},
            return_document=ReturnDocument.AFTER,
            session=session,
        )
        if not claimed:
            return None, []
        waiting = await ctx.db.orders.find(
            {"_id": {"$in": p["order_ids"]}, "status": PAYING}, session=session
        ).to_list(None)
        placed = []
        for o in waiting:
            canteen = await ctx.db.canteens.find_one({"_id": o["canteen_id"]}, session=session)
            # Joins the queue NOW, so the estimate counts from payment, not from the cart.
            await ctx.db.counters.update_one(
                {"_id": f"kitchen:{o['canteen_id']}"},
                {"$inc": {"n": 1}},
                upsert=True,
                session=session,
            )
            ahead = [
                x
                for x in await queue.backlog(ctx, o["canteen_id"], session)
                if x["status"] != PAYING
            ]
            wait = queue.wait_minutes(ahead, canteen["kitchen_lanes"], now)
            learnt = await queue.learned(ctx, o["canteen_id"])
            step = {"status": PLACED, "by": o["customer_id"], "at": now, "reason": "paid"}
            done = await ctx.db.orders.find_one_and_update(
                {"_id": o["_id"], "status": PAYING},
                {
                    "$set": {
                        "status": PLACED,
                        "paid": True,
                        **queue.plan(now, wait, o["cook_minutes"], learnt),
                    },
                    "$push": {"history": step},
                },
                return_document=ReturnDocument.AFTER,
                session=session,
            )
            placed.append(done)
        return claimed, placed

    async with ctx.client.start_session() as s:
        claimed, placed = await s.with_transaction(work)
    if claimed is None:  # someone else settled it first
        return await result(ctx, p["_id"])
    await publish_all(ctx, placed)
    # Paid for orders that were cancelled meanwhile (too slow, or cancelled in another tab):
    # that money goes straight back.
    missed = sum(
        o["total"]
        for o in await ctx.db.orders.find({"_id": {"$in": p["order_ids"]}}).to_list(None)
        if o["status"] == CANCELLED and not o.get("paid")
    )
    if missed:
        await _refund_unplaced(ctx, claimed, missed)
    if not placed:
        raise AppError(
            409, "PAYMENT_TOO_LATE", "Your order timed out before payment. It is refunded in full."
        )
    return await result(ctx, p["_id"])


async def result(ctx: Ctx, payment_id: str) -> dict:
    p = await ctx.db.payments.find_one({"_id": payment_id})
    found = {
        o["_id"]: o
        for o in await ctx.db.orders.find({"_id": {"$in": p["order_ids"]}}).to_list(None)
    }
    return {"payment": p, "orders": [found[i] for i in p["order_ids"]]}  # cart order


async def _refund_unplaced(ctx: Ctx, payment: dict, amount: int) -> None:
    rid = None
    try:
        rid = await ctx.gateway.refund(payment["gateway_payment_id"], amount)
    finally:
        # Recorded either way; a failed call stays "pending" and is retried by the sweep.
        status = "done" if rid else "pending"
        await ctx.db.payments.update_one(
            {"_id": payment["_id"]},
            {
                "$push": {
                    "refunds": {"amount": amount, "id": rid, "status": status, "at": ctx.now()}
                }
            },
        )


RETRY_AFTER = timedelta(minutes=2)


async def refund_order(ctx: Ctx, order: dict) -> None:
    """A paid order was cancelled: give back its total. Claimed first, so a double-cancel
    or a retry can never refund twice."""
    claimed = await ctx.db.orders.find_one_and_update(
        {"_id": order["_id"], "paid": True, "refund": None},
        {"$set": {"refund": {"amount": order["total"], "status": "pending", "id": None}}},
    )
    if claimed:
        await _send_refund(ctx, order["_id"])


async def _send_refund(ctx: Ctx, order_id: str) -> None:
    """Only the request holding the lease talks to the gateway, so a refund already on its
    way is never sent again by a retry that happens to look at the same moment."""
    now = ctx.now()
    order = await ctx.db.orders.find_one_and_update(
        {
            "_id": order_id,
            "refund.status": "pending",
            "$or": [
                {"refund.tried_at": {"$exists": False}},
                {"refund.tried_at": {"$lt": now - RETRY_AFTER}},
            ],
        },
        {"$set": {"refund.tried_at": now}},
        return_document=ReturnDocument.AFTER,
    )
    if not order:
        return
    payment = await ctx.db.payments.find_one({"_id": order["payment_id"]})
    try:
        rid = await ctx.gateway.refund(payment["gateway_payment_id"], order["refund"]["amount"])
    except AppError:
        return  # stays pending; retry_refunds tries again after RETRY_AFTER
    await ctx.db.orders.update_one(
        {"_id": order_id, "refund.status": "pending"},
        {"$set": {"refund.status": "done", "refund.id": rid, "refund.at": ctx.now()}},
    )


async def retry_refunds(ctx: Ctx, which: dict) -> None:
    query = {**which, "refund.status": "pending"}
    for order in await ctx.db.orders.find(query, {"_id": 1}).to_list(50):
        await _send_refund(ctx, order["_id"])
