"""Made-up past orders, so the demo has something to learn from. Never in production.

Real pairs are hidden in it on purpose (dosa + coffee, biryani + lassi, meals + buttermilk):
finding them again is how you can see that insights.py works.
"""

import random
from datetime import UTC, datetime, time, timedelta
from uuid import uuid4

from .core import counters

WITH = {  # dish -> (usual partner, how often)
    "Masala Dosa": ("Filter Coffee", 0.6),
    "Idli (2 pcs)": ("Filter Coffee", 0.45),
    "Samosa (2 pcs)": ("Filter Coffee", 0.4),
    "Chicken Biryani": ("Mango Lassi", 0.5),
    "Butter Naan with Curry": ("Mango Lassi", 0.3),
    "Full Meals (Unlimited)": ("Buttermilk", 0.65),
    "Sambar Rice": ("Buttermilk", 0.4),
}
COMBOS = [
    ("sopanam", "Dosa and coffee", ["Masala Dosa", "Filter Coffee"], 55),
    ("samudra", "Meals and buttermilk", ["Full Meals (Unlimited)", "Buttermilk"], 88),
]
HOURS = [8, 8, 10, 10, 10, 12, 12, 12, 13, 13, 15, 15, 17]


async def history(db, settings, days: int = 35, per_day: int = 24) -> None:
    roll = random.Random(7)  # noqa: S311 - the same demo every time, not a secret
    today = datetime.now(settings.tz).date()
    dishes = await db.menu_items.find({}).to_list(None)
    by = {(i["canteen_id"], i["name"]): i for i in dishes}
    student = await db.users.find_one({"email": "student@demo.example.com"})
    orders, sold, stars = [], {}, {}
    for back in range(days, 0, -1):
        day = today - timedelta(days=back)
        tokens: dict[str, int] = {}
        for n in range(per_day + roll.randrange(8)):
            canteen = roll.choice(["sopanam", "sopanam", "mba", "samudra"])
            main = roll.choice([i for i in dishes if i["canteen_id"] == canteen])
            picked = [main]
            partner, often = WITH.get(main["name"], (None, 0))
            if partner and roll.random() < often:
                picked.append(by[(canteen, partner)])
            tokens[canteen] = tokens.get(canteen, 0) + 1
            at = datetime.combine(day, time(roll.choice(HOURS), roll.choice([0, 10, 20, 50])))
            at = at.replace(tzinfo=settings.tz).astimezone(UTC)
            lines = [
                {
                    "item_id": i["_id"],
                    "name": i["name"],
                    "price": i["price"],
                    "full_price": i["price"],
                    "qty": 1,
                }
                for i in picked
            ]
            mine = back <= 6 and n == 0
            steps = ("PLACED", "PREPARING", "READY", "COLLECTED")
            orders.append(
                {
                    "_id": f"order_{uuid4().hex}",
                    "customer_id": student["_id"] if mine else f"user_demo{roll.randrange(60)}",
                    "canteen_id": canteen,
                    "token": tokens[canteen],
                    "items": lines,
                    "combos": [],
                    "stock_taken": [],
                    "stock_date": day.isoformat(),
                    "total": sum(x["price"] for x in lines),
                    "saved": 0,
                    "cook_minutes": max(i["prep_minutes"] for i in picked),
                    "ready_by": at,
                    "note": "",
                    "status": "COLLECTED",
                    "history": [{"status": s, "by": "demo", "at": at} for s in steps],
                    "paid": True,
                    "refund": None,
                    "payment_id": None,
                    "rated": True,
                    "code_attempts": 0,
                    "ready_at": at,
                    "idempotency_key": uuid4().hex,
                    "fingerprint": "demo",
                    "created_at": at - timedelta(minutes=25),
                }
            )
            for i in picked:
                key = counters.stock_key(i["_id"], day.isoformat())
                sold[key] = sold.get(key, 0) + 11  # most sales are still at the counter
                if roll.random() < 0.3:
                    stars.setdefault(i["_id"], []).append(roll.choice([3, 4, 4, 5, 5]))
    await db.orders.insert_many(orders)
    gone = datetime.now(UTC) + timedelta(days=90)
    await db.counters.insert_many([{"_id": k, "n": n, "expires_at": gone} for k, n in sold.items()])
    for item_id, given in stars.items():
        change = {"rating_sum": sum(given), "rating_count": len(given)}
        await db.menu_items.update_one({"_id": item_id}, {"$set": change})
    for canteen, name, names, price in COMBOS:
        ids = [by[(canteen, n)]["_id"] for n in names]
        combo = {"_id": f"combo_{uuid4().hex}", "canteen_id": canteen, "name": name}
        await db.combos.insert_one({**combo, "item_ids": ids, "price": price})
