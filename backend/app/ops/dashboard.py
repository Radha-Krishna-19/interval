# ruff: noqa: E501  (HTML and CSS templates read better on long lines)
"""A one-file operations dashboard built from the SQL reports (open it in any browser).

No scripts and no outside files: charts are plain SVG bars, every name is HTML-escaped.
"""

from datetime import date
from html import escape

from sqlalchemy.engine import Engine

from . import reports

CSS = """body{font:15px/1.5 system-ui,sans-serif;margin:2rem auto;max-width:960px;padding:0 1rem;color:#222}
h1{margin-bottom:0}.sub{color:#666;margin-top:.2rem}section{margin:2rem 0}
table{border-collapse:collapse;width:100%}th,td{padding:.35rem .6rem;border-bottom:1px solid #ddd;text-align:left}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}.bar{fill:#c8791a}.cards{display:flex;gap:1rem;flex-wrap:wrap}
.card{border:1px solid #ddd;border-radius:10px;padding:.8rem 1.2rem}.card b{display:block;font-size:1.6rem}"""


def _bars(pairs: list[tuple[str, float]], width: int = 640) -> str:
    """Horizontal bars; text labels sit beside them, so nothing depends on colour alone."""
    if not pairs:
        return "<p>No data in this range.</p>"
    top = max(v for _, v in pairs) or 1
    rows = []
    for i, (label, value) in enumerate(pairs):
        w = round(width * value / top)
        y = i * 26
        rows.append(
            f'<text x="0" y="{y + 16}" font-size="13">{escape(str(label))}</text>'
            f'<rect class="bar" x="130" y="{y + 3}" width="{w * 0.6:.0f}" height="18"/>'
            f'<text x="{130 + w * 0.6 + 6:.0f}" y="{y + 16}" font-size="13">{value:g}</text>'
        )
    return f'<svg role="img" width="{width}" height="{len(pairs) * 26}">{"".join(rows)}</svg>'


def _table(head: list[str], rows: list[list]) -> str:
    if not rows:
        return "<p>No data in this range.</p>"
    th = "".join(f"<th>{escape(h)}</th>" for h in head)
    body = "".join(
        "<tr>" + "".join(f"<td>{escape(str(c))}</td>" for c in r) + "</tr>" for r in rows
    )
    return f"<table><tr>{th}</tr>{body}</table>"


def build(engine: Engine, start: date, end: date) -> str:
    daily = reports.daily_revenue(engine, start, end)
    top = reports.top_items(engine, start, end)
    hours = reports.busiest_hours(engine, start, end)
    noshow = reports.no_show_rate(engine, start, end, min_orders=1)
    speed = reports.kitchen_speed(engine, start, end)
    back = reports.returning_customers(engine, start, end)

    revenue = sum(r["revenue"] for r in daily)
    orders = sum(r["orders"] for r in daily)
    by_hour: dict[int, int] = {}
    for r in hours:
        by_hour[r["order_hour"]] = by_hour.get(r["order_hour"], 0) + r["orders"]
    returning = f"{back['returning_customers']} of {back['customers']}"

    cards = "".join(
        f'<div class="card"><b>{escape(str(v))}</b>{escape(k)}</div>'
        for k, v in [
            ("orders collected", orders),
            ("revenue (Rs)", revenue),
            ("customers who came back", returning),
        ]
    )
    return f"""<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Interval operations {start} to {end}</title><style>{CSS}</style>
<h1>Interval operations</h1><p class="sub">{start} to {end}. Made from the SQL operations database.</p>
<div class="cards">{cards}</div>
<section><h2>When orders arrive (all canteens, by hour)</h2>
{_bars([(f"{h:02d}:00", n) for h, n in sorted(by_hour.items())])}</section>
<section><h2>Best sellers in each canteen</h2>
{_table(["Canteen", "#", "Dish", "Sold", "Revenue"], [[r["canteen_id"], r["place"], r["item_name"], r["qty"], r["revenue"]] for r in top])}</section>
<section><h2>Kitchen speed</h2>
{_table(["Canteen", "Cooked", "Avg cook (min)", "Avg wait for pickup (min)", "Late %"], [[r["canteen"], r["cooked"], r["avg_prep_minutes"], r["avg_wait_for_pickup_minutes"], r["late_percent"]] for r in speed])}</section>
<section><h2>Orders nobody collected</h2>
{_table(["Canteen", "Orders", "Not collected", "%"], [[r["canteen"], r["orders"], r["no_shows"], r["no_show_percent"]] for r in noshow])}</section>
</html>"""
