"""What the service reports about itself, and who may read it."""

import asyncio
import json
import logging
import re

from .conftest import code

TOKEN = "t" * 32


def number(text: str, series: str) -> float:
    """The value of one exact series line, e.g. 'interval_orders_placed_total{canteen="north"}'."""
    match = re.search(rf"^{re.escape(series)} ([0-9.e+-]+)$", text, re.MULTILINE)
    assert match, f"{series} not in:\n{text}"
    return float(match.group(1))


async def scrape(w):
    r = await w.client().get("/metrics", headers={"authorization": f"Bearer {TOKEN}"})
    assert r.status_code == 200, r.text
    return r.text


async def test_only_prometheus_with_the_token_may_read_metrics(w):
    w.ctx.settings.metrics_token = TOKEN
    c = w.client()
    assert code(await c.get("/metrics")) == "UNAUTHENTICATED"
    assert (
        code(await c.get("/metrics", headers={"authorization": "Bearer nope"})) == "UNAUTHENTICATED"
    )
    assert (
        code(await c.get("/metrics", headers={"authorization": "Bearer " + "t" * 31}))
        == "UNAUTHENTICATED"
    )
    student = await w.as_()  # a signed-in person is not Prometheus
    assert code(await student.get("/metrics")) == "UNAUTHENTICATED"
    assert (
        await c.get("/metrics", headers={"authorization": f"Bearer {TOKEN}"})
    ).status_code == 200


async def test_with_no_token_configured_nobody_gets_in(w):
    assert w.ctx.settings.metrics_token == ""
    c = w.client()
    for header in ("", "Bearer ", "Bearer", "Bearer  "):  # an empty secret must not match
        assert code(await c.get("/metrics", headers={"authorization": header})) == "UNAUTHENTICATED"


async def test_requests_are_counted_by_route_template_and_status(w):
    w.ctx.settings.metrics_token = TOKEN
    c = w.client()
    for _ in range(3):
        await c.get("/canteens/north/menu")
    await c.get("/canteens/other/menu")  # a different address, the same route
    text = await scrape(w)
    route = "/api/canteens/{canteen_id}/menu"
    series = f'interval_http_requests_total{{method="GET",route="{route}",status="200"}}'
    assert number(text, series) == 3
    assert "other" not in text  # the raw address never becomes a label


async def test_addresses_that_match_nothing_share_one_label(w):
    w.ctx.settings.metrics_token = TOKEN
    c = w.client()
    for i in range(30):
        await c.get(f"/probe-{i}")
    text = await scrape(w)
    assert "probe-" not in text
    unmatched = 'interval_http_requests_total{method="GET",route="unmatched",status="404"}'
    assert number(text, unmatched) == 30


async def test_latency_is_recorded(w):
    w.ctx.settings.metrics_token = TOKEN
    await w.client().get("/config")
    text = await scrape(w)
    assert number(text, 'interval_http_request_duration_seconds_count{route="/api/config"}') == 1


async def test_orders_and_turned_away_checkouts_are_counted_once_each(w):
    w.ctx.settings.metrics_token = TOKEN
    await w.db.canteens.update_one(
        {"_id": "north"}, {"$set": {"kitchen_lanes": 2, "max_wait_minutes": 25}}
    )
    item = await w.item(prep_minutes=10)
    people = [await w.as_() for _ in range(12)]
    rs = await asyncio.gather(*[w.checkout(c, w.cart(item)) for c in people])
    codes = [code(r) for r in rs]
    text = await scrape(w)
    assert number(text, 'interval_orders_placed_total{canteen="north"}') == codes.count(201) == 4
    busy = 'interval_orders_rejected_total{canteen="north",reason="kitchen_busy"}'
    # Transaction retries must not inflate this: exactly one count per refused person.
    assert number(text, busy) == codes.count("KITCHEN_BUSY") == 8


async def test_a_replayed_checkout_is_not_counted_twice(w):
    w.ctx.settings.metrics_token = TOKEN
    item, c = await w.item(), await w.as_()
    for _ in range(3):
        await w.checkout(c, w.cart(item), key="same-key")
    text = await scrape(w)
    assert number(text, 'interval_orders_placed_total{canteen="north"}') == 1


async def test_the_kitchen_gauges_read_the_database_and_empty_stages_read_zero(w):
    w.ctx.settings.metrics_token = TOKEN
    item, crew = await w.item(), await w.as_("crew", "north")
    first = await w.order(await w.as_(), item)
    await w.order(await w.as_(), item)
    assert (
        await crew.post(f"/orders/{first['id']}/advance", json={"to": "PREPARING"})
    ).status_code == 200
    text = await scrape(w)
    assert number(text, 'interval_kitchen_orders{canteen="north",status="PLACED"}') == 1
    assert number(text, 'interval_kitchen_orders{canteen="north",status="PREPARING"}') == 1
    assert number(text, 'interval_kitchen_orders{canteen="north",status="READY"}') == 0
    assert (
        await crew.post(f"/orders/{first['id']}/advance", json={"to": "READY"})
    ).status_code == 200
    text = await scrape(w)  # the stage that emptied must not keep its old value
    assert number(text, 'interval_kitchen_orders{canteen="north",status="PREPARING"}') == 0
    assert number(text, 'interval_kitchen_orders{canteen="north",status="READY"}') == 1


async def test_estimate_accuracy_is_reported_only_when_there_is_data(w):
    w.ctx.settings.metrics_token = TOKEN
    assert "interval_estimate_on_time_ratio{" not in await scrape(w)  # no orders: no fake 0
    for n, late in enumerate((False, False, False, True)):
        await w.db.orders.insert_one(
            {
                "_id": f"done{n}",
                "customer_id": f"c{n}",
                "idempotency_key": f"k{n}",
                "canteen_id": "north",
                "status": "COLLECTED",
                "ready_at": w.time,
                "ready_high": w.time.replace(minute=10 if late else 50),  # promised by :10 or :50
            }
        )
    text = await scrape(w)
    assert number(text, 'interval_estimate_on_time_ratio{canteen="north"}') == 0.75


async def test_pending_refunds_are_visible(w):
    w.ctx.settings.metrics_token = TOKEN
    await w.db.orders.insert_one(
        {
            "_id": "stuck",
            "canteen_id": "north",
            "status": "CANCELLED",
            "refund": {"status": "pending"},
        }
    )
    assert number(await scrape(w), "interval_refunds_pending") == 1


async def test_log_lines_carry_a_request_id_and_no_personal_data(w, caplog):
    caplog.set_level(logging.INFO, logger="interval.request")
    user = await w.user(email="asha.private@students.test.edu")
    c = await w.sign_in(user)
    caplog.clear()
    r = await c.get("/auth/me?email=asha.private@students.test.edu")
    line = next(x for x in caplog.records if x.fields["route"] == "/api/auth/me")
    assert line.fields["request_id"] == r.headers["x-request-id"]
    assert line.fields["status"] == 200 and line.fields["ms"] >= 0
    shown = json.dumps(line.fields) + line.getMessage()
    assert "asha" not in shown and user["_id"] not in shown and "email=" not in shown


async def test_health_checks_do_not_flood_the_log(w, caplog):
    caplog.set_level(logging.INFO, logger="interval.request")
    for _ in range(5):
        await w.client().get("/health")
    assert [r for r in caplog.records if r.name == "interval.request"] == []


def test_logs_are_one_json_object_per_line():
    from app.core.logs import JsonFormatter

    record = logging.LogRecord("interval.request", logging.INFO, "f", 1, "request", None, None)
    record.fields = {"route": "/api/x", "status": 200}
    parsed = json.loads(JsonFormatter().format(record))
    assert parsed["route"] == "/api/x" and parsed["level"] == "info" and "ts" in parsed
