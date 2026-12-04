"""The operations database: MongoDB runs the app, this SQL copy answers "how are we doing?".

One definition makes the tables on MySQL (production) and SQLite (quick local runs).
No names or emails are copied: a customer is only a short one-way fingerprint.

    canteens 1---< orders 1---< order_items
                      \\---< status_events
"""

from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    SmallInteger,
    String,
    Table,
)

meta = MetaData()

canteens = Table(
    "canteens",
    meta,
    Column("id", String(64), primary_key=True),
    Column("name", String(120), nullable=False),
)

orders = Table(
    "orders",
    meta,
    Column("id", String(64), primary_key=True),
    Column("canteen_id", String(64), ForeignKey("canteens.id"), nullable=False),
    Column("customer_key", String(16), nullable=False),  # sha256 prefix, not the person
    Column("status", String(16), nullable=False),
    Column("total", Integer, nullable=False),  # rupees
    Column("paid", Boolean, nullable=False),
    Column("created_at", DateTime, nullable=False),  # UTC
    Column("order_date", Date, nullable=False),  # canteen-local day, worked out once at sync
    Column("order_hour", SmallInteger, nullable=False),
    Column("prep_seconds", Integer),  # PREPARING -> READY
    Column("wait_seconds", Integer),  # READY -> COLLECTED
    Column("late_seconds", Integer),  # READY vs the promised time; negative = early
    # Every report filters by canteen and day: this one index serves them all.
    Index("ix_orders_canteen_day", "canteen_id", "order_date"),
    Index("ix_orders_customer", "customer_key"),
)

order_items = Table(
    "order_items",
    meta,
    Column("order_id", String(64), ForeignKey("orders.id", ondelete="CASCADE"), primary_key=True),
    Column("item_id", String(64), primary_key=True),
    Column("item_name", String(120), nullable=False),
    Column("qty", Integer, nullable=False),
    Column("price", Integer, nullable=False),
    Index("ix_items_item", "item_id"),
)

status_events = Table(
    "status_events",
    meta,
    Column("order_id", String(64), ForeignKey("orders.id", ondelete="CASCADE"), primary_key=True),
    Column("status", String(16), primary_key=True),
    Column("at", DateTime, primary_key=True),
)
