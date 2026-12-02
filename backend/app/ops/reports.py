"""Questions the canteen owners ask, written as plain SQL.

Every query runs unchanged on MySQL 8 and SQLite: joins, GROUP BY / HAVING, CTEs and
window functions. Dates travel as 'YYYY-MM-DD' text so both databases compare them alike.
"""

from datetime import date

from sqlalchemy import text
from sqlalchemy.engine import Engine

SALES_STATUS = "COLLECTED"  # sales = food handed over (same rule as the app's own report)


def _rows(engine: Engine, sql: str, **params) -> list[dict]:
    with engine.connect() as conn:
        return [dict(r._mapping) for r in conn.execute(text(sql), params)]


def daily_revenue(engine: Engine, start: date, end: date) -> list[dict]:
    """Revenue per canteen per day, a running total, and the average of the last 7 days."""
    return _rows(
        engine,
        """
        WITH daily AS (
            SELECT canteen_id, order_date, COUNT(*) AS orders, SUM(total) AS revenue
            FROM orders
            WHERE status = :sold AND order_date BETWEEN :start AND :end
            GROUP BY canteen_id, order_date
        )
        SELECT canteen_id, order_date, orders, revenue,
               SUM(revenue) OVER (PARTITION BY canteen_id ORDER BY order_date) AS running_total,
               AVG(revenue) OVER (PARTITION BY canteen_id ORDER BY order_date
                                  ROWS BETWEEN 6 PRECEDING AND CURRENT ROW) AS avg_7_rows
        FROM daily
        ORDER BY canteen_id, order_date
        """,
        sold=SALES_STATUS,
        start=start.isoformat(),
        end=end.isoformat(),
    )


def top_items(engine: Engine, start: date, end: date, per_canteen: int = 3) -> list[dict]:
    """The best sellers of each canteen: ranked inside each canteen, not across them."""
    return _rows(
        engine,
        """
        WITH sold AS (
            SELECT o.canteen_id, i.item_id, MAX(i.item_name) AS item_name,
                   SUM(i.qty) AS qty, SUM(i.qty * i.price) AS revenue
            FROM order_items i
            JOIN orders o ON o.id = i.order_id
            WHERE o.status = :sold AND o.order_date BETWEEN :start AND :end
            GROUP BY o.canteen_id, i.item_id
        ),
        ranked AS (
            SELECT sold.*, RANK() OVER (PARTITION BY canteen_id ORDER BY revenue DESC) AS place
            FROM sold
        )
        SELECT canteen_id, place, item_id, item_name, qty, revenue
        FROM ranked WHERE place <= :n
        ORDER BY canteen_id, place, item_id
        """,
        sold=SALES_STATUS,
        start=start.isoformat(),
        end=end.isoformat(),
        n=per_canteen,
    )


def busiest_hours(engine: Engine, start: date, end: date) -> list[dict]:
    """Orders per hour of the day: when to rota more cooks."""
    return _rows(
        engine,
        """
        SELECT canteen_id, order_hour, COUNT(*) AS orders
        FROM orders
        WHERE order_date BETWEEN :start AND :end
        GROUP BY canteen_id, order_hour
        ORDER BY canteen_id, orders DESC, order_hour
        """,
        start=start.isoformat(),
        end=end.isoformat(),
    )


def no_show_rate(engine: Engine, start: date, end: date, min_orders: int = 20) -> list[dict]:
    """Share of paid orders nobody collected, for canteens with enough orders to judge."""
    return _rows(
        engine,
        """
        SELECT c.name AS canteen, COUNT(*) AS orders,
               SUM(CASE WHEN o.status = 'EXPIRED' THEN 1 ELSE 0 END) AS no_shows,
               ROUND(100.0 * SUM(CASE WHEN o.status = 'EXPIRED' THEN 1 ELSE 0 END)
                     / COUNT(*), 1) AS no_show_percent
        FROM orders o
        JOIN canteens c ON c.id = o.canteen_id
        WHERE o.paid AND o.order_date BETWEEN :start AND :end
        GROUP BY c.id, c.name
        HAVING COUNT(*) >= :min_orders
        ORDER BY no_show_percent DESC, c.name
        """,
        start=start.isoformat(),
        end=end.isoformat(),
        min_orders=min_orders,
    )


def kitchen_speed(engine: Engine, start: date, end: date) -> list[dict]:
    """How long cooking takes and how often food is later than promised."""
    return _rows(
        engine,
        """
        SELECT c.name AS canteen, COUNT(o.prep_seconds) AS cooked,
               ROUND(AVG(o.prep_seconds) / 60.0, 1) AS avg_prep_minutes,
               ROUND(AVG(o.wait_seconds) / 60.0, 1) AS avg_wait_for_pickup_minutes,
               ROUND(100.0 * SUM(CASE WHEN o.late_seconds > 0 THEN 1 ELSE 0 END)
                     / COUNT(o.late_seconds), 1) AS late_percent
        FROM orders o
        JOIN canteens c ON c.id = o.canteen_id
        WHERE o.status = :sold AND o.order_date BETWEEN :start AND :end
        GROUP BY c.id, c.name
        ORDER BY c.name
        """,
        sold=SALES_STATUS,
        start=start.isoformat(),
        end=end.isoformat(),
    )


def returning_customers(engine: Engine, start: date, end: date) -> dict:
    """How many customers came once, and how many came back."""
    [row] = _rows(
        engine,
        """
        WITH per_customer AS (
            SELECT customer_key, COUNT(*) AS visits
            FROM orders
            WHERE status = :sold AND order_date BETWEEN :start AND :end
            GROUP BY customer_key
        )
        SELECT COUNT(*) AS customers,
               SUM(CASE WHEN visits >= 2 THEN 1 ELSE 0 END) AS returning_customers,
               MAX(visits) AS most_visits
        FROM per_customer
        """,
        sold=SALES_STATUS,
        start=start.isoformat(),
        end=end.isoformat(),
    )
    return {k: (v or 0) for k, v in row.items()}


REPORTS = {
    "daily-revenue": daily_revenue,
    "top-items": top_items,
    "busiest-hours": busiest_hours,
    "no-shows": no_show_rate,
    "kitchen-speed": kitchen_speed,
    "returning-customers": returning_customers,
}


def run(name: str, engine: Engine, start: date, end: date) -> list[dict]:
    """Run a report by name; always a list of rows, so the command line can print any of them."""
    result = REPORTS[name](engine, start, end)
    return [result] if isinstance(result, dict) else result
