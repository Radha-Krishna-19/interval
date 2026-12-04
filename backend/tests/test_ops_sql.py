"""The SQL operations database: the same tests run on SQLite here and on real MySQL in CI.

Set TEST_OPS_URL=mysql+pymysql://user:pass@host/db to point them at MySQL.
"""

import os
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import create_engine, text

from app.ops import reports
from app.ops.schema import meta
from app.ops.sync import _write, copy_from_mongo, create_tables, fingerprint, flatten

IST = ZoneInfo("Asia/Kolkata")
D1, D2 = date(2026, 11, 1), date(2026, 11, 2)


@pytest.fixture
def engine():
    engine = create_engine(os.environ.get("TEST_OPS_URL", "sqlite://"))
    meta.drop_all(engine)
    create_tables(engine)
    yield engine
    meta.drop_all(engine)
    engine.dispose()


def order(oid, canteen, cust, status, lines, day, hour, minute, prep=10, wait=2, late=0):
    """A Mongo-shaped order. Local (IST) clock times, like the real ones after conversion."""
    placed = datetime(day.year, day.month, day.day, hour, minute, tzinfo=IST).astimezone(UTC)
    cooking = placed + timedelta(minutes=1)
    ready = cooking + timedelta(minutes=prep)
    steps = [("PLACED", placed)]
    done = {"ready_at": None, "ready_by": ready}
    if status == "COLLECTED":
        steps += [
            ("PREPARING", cooking),
            ("READY", ready),
            ("COLLECTED", ready + timedelta(minutes=wait)),
        ]
        done = {"ready_at": ready, "ready_by": ready - timedelta(seconds=late)}
    else:  # EXPIRED: it became ready and nobody came
        steps += [("PREPARING", cooking), ("READY", ready), ("EXPIRED", ready + timedelta(hours=1))]
        done = {"ready_at": ready, "ready_by": ready}
    return {
        "_id": oid,
        "canteen_id": canteen,
        "customer_id": cust,
        "status": status,
        "total": sum(q * p for _, _, q, p in lines),
        "paid": True,
        "created_at": placed,
        "items": [{"item_id": i, "name": n, "qty": q, "price": p} for i, n, q, p in lines],
        "history": [{"status": s, "at": at} for s, at in steps],
        **done,
    }


DOSA, COFFEE, BIRYANI = ("dosa", "Masala Dosa"), ("coffee", "Filter Coffee"), ("bir", "Biryani")


@pytest.fixture
def loaded(engine):
    orders = [
        order(
            "o1",
            "north",
            "u1",
            "COLLECTED",
            [(*DOSA, 2, 40), (*COFFEE, 1, 20)],
            D1,
            9,
            10,
            prep=10,
            wait=2,
            late=120,
        ),
        order(
            "o2",
            "north",
            "u2",
            "COLLECTED",
            [(*DOSA, 1, 40), (*COFFEE, 1, 20)],
            D1,
            9,
            40,
            prep=5,
            wait=4,
            late=-60,
        ),
        order(
            "o3", "north", "u1", "COLLECTED", [(*DOSA, 1, 40)], D2, 13, 0, prep=15, wait=6, late=0
        ),
        order("o4", "north", "u3", "EXPIRED", [(*DOSA, 1, 50)], D2, 13, 30),
        order("o5", "south", "u4", "COLLECTED", [(*BIRYANI, 2, 100)], D1, 12, 0),
    ]
    flat = [flatten(o, IST) for o in orders]
    names = [{"id": "north", "name": "North"}, {"id": "south", "name": "South"}]
    _write(engine, names, flat)
    return engine


def test_nothing_personal_is_copied():
    row = flatten(order("o1", "north", "student_17", "COLLECTED", [(*DOSA, 1, 40)], D1, 9, 0), IST)
    assert row["order"]["customer_key"] == fingerprint("student_17")
    assert "student_17" not in str(row)


def test_local_day_and_hour_are_worked_out_once(engine):
    # 23:30 in India is still the same evening, even though it is already the next day in UTC? No:
    # 23:30 IST = 18:00 UTC, same date. 00:30 IST = 19:00 UTC the day before: local day wins.
    late = flatten(order("n", "north", "u", "COLLECTED", [(*DOSA, 1, 40)], D2, 0, 30), IST)
    assert late["order"]["order_date"] == D2 and late["order"]["order_hour"] == 0
    assert late["order"]["created_at"].date() == D1  # stored in UTC


def test_durations(loaded):
    with loaded.connect() as c:
        row = c.execute(
            text("SELECT prep_seconds, wait_seconds, late_seconds FROM orders WHERE id='o1'")
        ).one()
    assert tuple(row) == (600, 120, 120)


def test_copying_twice_changes_nothing(loaded):
    flat = [flatten(order("o3", "north", "u1", "COLLECTED", [(*DOSA, 1, 40)], D2, 13, 0), IST)]
    _write(loaded, [{"id": "north", "name": "North"}], flat)
    with loaded.connect() as c:
        assert c.execute(text("SELECT COUNT(*) FROM orders")).scalar() == 5
        assert c.execute(text("SELECT COUNT(*) FROM order_items")).scalar() == 7  # 2+2+1+1+1
        assert c.execute(text("SELECT COUNT(*) FROM status_events")).scalar() == 20


def test_daily_revenue_with_running_total(loaded):
    rows = reports.daily_revenue(loaded, D1, D2)
    north = [
        (str(r["order_date"]), r["orders"], r["revenue"], r["running_total"])
        for r in rows
        if r["canteen_id"] == "north"
    ]
    assert north == [("2026-11-01", 2, 160, 160), ("2026-11-02", 1, 40, 200)]
    south = [r for r in rows if r["canteen_id"] == "south"]
    assert [(r["revenue"], r["running_total"]) for r in south] == [(200, 200)]
    assert float([r for r in rows if r["canteen_id"] == "north"][1]["avg_7_rows"]) == 100.0


def test_top_items_are_ranked_inside_each_canteen(loaded):
    rows = reports.top_items(loaded, D1, D2, per_canteen=1)
    assert [(r["canteen_id"], r["item_id"], r["qty"], r["revenue"]) for r in rows] == [
        ("north", "dosa", 4, 160),
        ("south", "bir", 2, 200),
    ]
    assert len(reports.top_items(loaded, D1, D2, per_canteen=3)) == 3  # dosa, coffee + biryani


def test_busiest_hours(loaded):
    rows = [r for r in reports.busiest_hours(loaded, D1, D2) if r["canteen_id"] == "north"]
    assert [(r["order_hour"], r["orders"]) for r in rows] == [(9, 2), (13, 2)]


def test_no_show_rate_skips_canteens_with_too_few_orders(loaded):
    rows = reports.no_show_rate(loaded, D1, D2, min_orders=4)
    assert [
        (r["canteen"], r["orders"], r["no_shows"], float(r["no_show_percent"])) for r in rows
    ] == [("North", 4, 1, 25.0)]
    assert {r["canteen"] for r in reports.no_show_rate(loaded, D1, D2, min_orders=1)} == {
        "North",
        "South",
    }


def test_kitchen_speed(loaded):
    [north, south] = reports.kitchen_speed(loaded, D1, D2)
    assert north["canteen"] == "North" and north["cooked"] == 3
    assert float(north["avg_prep_minutes"]) == 10.0
    assert float(north["avg_wait_for_pickup_minutes"]) == 4.0
    assert float(north["late_percent"]) == 33.3  # only o1 was later than promised
    assert float(south["late_percent"]) == 0.0


def test_returning_customers(loaded):
    assert reports.returning_customers(loaded, D1, D2) == {
        "customers": 3,
        "returning_customers": 1,
        "most_visits": 2,
    }


def test_reports_on_an_empty_range(loaded):
    far = date(2030, 1, 1)
    assert reports.daily_revenue(loaded, far, far) == []
    assert reports.returning_customers(loaded, far, far) == {
        "customers": 0,
        "returning_customers": 0,
        "most_visits": 0,
    }


def test_every_report_name_runs(loaded):
    for name in reports.REPORTS:
        assert isinstance(reports.run(name, loaded, D1, D2), list)


def test_hot_queries_use_an_index(loaded):
    """The canteen+day index is what keeps reports fast: make sure the database picks it."""
    plan_sql = "EXPLAIN QUERY PLAN " if loaded.dialect.name == "sqlite" else "EXPLAIN "
    with loaded.connect() as c:
        plan = c.execute(
            text(
                plan_sql + "SELECT COUNT(*) FROM orders WHERE canteen_id='north' "
                "AND order_date BETWEEN '2026-11-01' AND '2026-11-02'"
            )
        ).fetchall()
    assert "ix_orders_canteen_day" in str(plan)


async def test_copy_from_mongo(w, engine):
    now = datetime.now(UTC)
    mine = order("m1", "north", "u9", "COLLECTED", [(*DOSA, 1, 40)], now.date(), 9, 0)
    mine["created_at"] = now - timedelta(days=2)
    mine["idempotency_key"] = "k1"
    open_one = {
        **order("m2", "north", "u9", "COLLECTED", [(*DOSA, 1, 40)], now.date(), 9, 5),
        "status": "PLACED",
    }
    open_one["created_at"] = now - timedelta(days=2)
    open_one["idempotency_key"] = "k2"
    await w.ctx.db.orders.insert_many([mine, open_one])
    copied = await copy_from_mongo(w.ctx.db, engine, IST)
    assert copied == 1  # only finished orders are copied
    with engine.connect() as c:
        assert c.execute(text("SELECT id FROM orders")).scalars().all() == ["m1"]
        assert c.execute(text("SELECT COUNT(*) FROM canteens")).scalar() == 2


def test_dashboard_page_has_the_numbers_and_escapes_names(loaded):
    from app.ops import dashboard

    with loaded.begin() as c:
        c.execute(
            text("UPDATE order_items SET item_name = '<script>x</script>' WHERE item_id = 'bir'")
        )
    page = dashboard.build(loaded, D1, D2)
    assert "<b>4</b>orders collected" in page and "<b>400</b>revenue" in page
    assert "<script>" not in page and "&lt;script&gt;" in page  # names can't inject markup
    assert "09:00" in page and "13:00" in page
    assert "script" not in page.replace("&lt;script&gt;x&lt;/script&gt;", "")  # no scripts at all


def test_dashboard_on_an_empty_range(loaded):
    from app.ops import dashboard

    far = date(2030, 1, 1)
    assert "No data in this range." in dashboard.build(loaded, far, far)
