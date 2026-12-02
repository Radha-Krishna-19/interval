"""What the service reports about itself, in Prometheus's text format.

Two kinds of number:
  * counted as things happen (requests, latency, orders placed or turned away), and
  * read from the database when Prometheus asks (orders in the kitchen right now, how
    often the ready-time estimate was right, refunds still waiting).

Labels are kept SMALL on purpose. Every distinct label value is a new time series, so
the route label is the route's TEMPLATE ("/api/orders/{order_id}"), never the raw
address, and addresses that match nothing all share the label "unmatched".
"""

import asyncio

from prometheus_client import (
    CONTENT_TYPE_LATEST,
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    disable_created_metrics,
    generate_latest,
)

disable_created_metrics()  # the *_created lines double the output and nobody reads them
CONTENT_TYPE = CONTENT_TYPE_LATEST
# Seconds. Dense around the 50 ms to 1 s band where a web request should finish.
BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10)
SHOWN = ("PAYING", "PLACED", "PREPARING", "READY")  # the order's live stages


class Metrics:
    def __init__(self) -> None:
        self.registry = CollectorRegistry()  # one per app, so tests never share counts
        r = self.registry
        self.requests = Counter(
            "interval_http_requests_total",
            "Requests handled",
            ["method", "route", "status"],
            registry=r,
        )
        self.latency = Histogram(
            "interval_http_request_duration_seconds",
            "Time to answer a request",
            ["route"],
            buckets=BUCKETS,
            registry=r,
        )
        self.orders = Counter(
            "interval_orders_placed_total", "Orders accepted at checkout", ["canteen"], registry=r
        )
        self.turned_away = Counter(
            "interval_orders_rejected_total",
            "Checkouts refused",
            ["canteen", "reason"],  # reason: kitchen_busy | sold_out
            registry=r,
        )
        self.kitchen = Gauge(
            "interval_kitchen_orders",
            "Orders in each stage right now",
            ["canteen", "status"],
            registry=r,
        )
        self.on_time = Gauge(
            "interval_estimate_on_time_ratio",
            "Share of orders in the last 7 days that were ready inside their promised range",
            ["canteen"],
            registry=r,
        )
        self.refunds_pending = Gauge(
            "interval_refunds_pending", "Refunds started but not yet confirmed", registry=r
        )
        self._lock = asyncio.Lock()  # two scrapes at once must not clear each other's gauges

    async def render(self, ctx) -> bytes:
        async with self._lock:
            await self._read_database(ctx)
            return generate_latest(self.registry)

    async def _read_database(self, ctx) -> None:
        from ..services import queue  # here, not at the top: queue imports from this package

        self.kitchen.clear()  # a stage that is now empty must read 0, not its last value
        counts: dict[tuple[str, str], int] = {}
        rows = ctx.db.orders.aggregate(
            [
                {"$match": {"status": {"$in": list(SHOWN)}}},
                {"$group": {"_id": {"c": "$canteen_id", "s": "$status"}, "n": {"$sum": 1}}},
            ]
        )
        async for row in await rows:
            counts[(row["_id"]["c"], row["_id"]["s"])] = row["n"]
        canteens = [c["_id"] async for c in ctx.db.canteens.find({"active": True}, {"_id": 1})]
        for cid in canteens:
            for status in SHOWN:
                self.kitchen.labels(cid, status).set(counts.get((cid, status), 0))
            share = (await queue.accuracy(ctx, cid))["share"]
            if share is not None:  # no finished orders yet: report nothing, not a fake 0
                self.on_time.labels(cid).set(share)
        self.refunds_pending.set(await ctx.db.orders.count_documents({"refund.status": "pending"}))
