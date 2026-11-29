"""What the orders tell us. Plain statistics on our own data: no outside service.

1. Often together (market basket analysis): of the orders with a dosa, how many had coffee?
2. Tomorrow's demand: the last four same-weekdays, newest counting most.
"""

from collections import Counter
from dataclasses import dataclass
from datetime import timedelta
from itertools import combinations

from ..core import counters
from ..core.context import Ctx
from ..core.roles import Actor, Role, ensure_canteen
from . import catalog, deals
from .slots import local_date, midnight
from .statuses import COLLECTED

DAYS_BACK = 60
MAX_ORDERS = 5000
MIN_TOGETHER = 5  # fewer than this is chance, and could point at one person
MIN_CONFIDENCE = 0.15
MIN_LIFT = 1.1
WEIGHTS = (0.4, 0.3, 0.2, 0.1)  # newest week first
CACHE_FOR = timedelta(minutes=10)


@dataclass(frozen=True)
class Rule:
    """People who order `a` also order `b`."""

    a: str
    b: str
    together: int
    confidence: float  # of the orders with a, the share that also had b
    lift: float  # how much more than if a and b had nothing to do with each other


def mine(baskets: list[set[str]]) -> list[Rule]:
    total = len(baskets)
    single: Counter = Counter()
    pair: Counter = Counter()
    for b in baskets:
        single.update(b)
        pair.update(combinations(sorted(b), 2))
    rules = []
    for (x, y), n in pair.items():
        if n < MIN_TOGETHER:
            continue
        lift = n * total / (single[x] * single[y])
        for a, b in ((x, y), (y, x)):
            confidence = n / single[a]
            if confidence >= MIN_CONFIDENCE and lift >= MIN_LIFT:
                rules.append(Rule(a, b, n, confidence, lift))
    return sorted(rules, key=lambda r: (-r.confidence * r.lift, r.a, r.b))


async def rules_for(ctx: Ctx, canteen_id: str) -> list[Rule]:
    """Remembered for ten minutes: reading 5000 orders on every tap would be wasteful."""
    kept = ctx.cache.get(f"rules:{canteen_id}")
    if kept and kept[0] > ctx.now():
        return kept[1]
    since = ctx.now() - timedelta(days=DAYS_BACK)
    query = {"canteen_id": canteen_id, "status": COLLECTED, "slot_start": {"$gte": since}}
    cursor = ctx.db.orders.find(query, {"items.item_id": 1}).sort("slot_start", -1)
    baskets = [{x["item_id"] for x in o["items"]} async for o in cursor.limit(MAX_ORDERS)]
    rules = mine(baskets)
    ctx.cache[f"rules:{canteen_id}"] = (ctx.now() + CACHE_FOR, rules)
    return rules


# ---- for the customer's plate ----
DIET = {"all": {"veg", "egg", "non-veg"}, "egg": {"veg", "egg"}, "veg": {"veg"}}


def suits(item: dict, profile: dict) -> bool:
    """Never suggest what this person avoids. Allergens first, always."""
    if set(item["allergens"]) & set(profile.get("avoid", [])):
        return False
    return item["food_type"] in DIET[profile.get("diet", "all")]


def benefits(item: dict, combo_saving: int = 0) -> list[str]:
    """Real reasons only, from the dish's own numbers."""
    out = []
    if combo_saving:
        out.append(f"Saves ₹{combo_saving} as a combo")
    if item.get("was"):
        out.append(f"Last plates: ₹{item['was'] - item['price']} off")
    n = item["nutrition"] or {}
    if n.get("protein", 0) >= 6:
        out.append(f"+{n['protein']:g} g protein")
    if n.get("fiber", 0) >= 3:
        out.append(f"+{n['fiber']:g} g fibre")
    if item["price"] <= 20:
        out.append(f"Only ₹{item['price']}")
    return out[:3]


def swap_for(dish: dict, menu: list[dict], profile: dict) -> dict | None:
    """Something like it that is kinder to the body AND the wallet. None if there isn't."""
    mine_ = dish["nutrition"]
    if not mine_:
        return None
    best = None
    for other in menu:
        n = other["nutrition"]
        same_kind = other["category"] == dish["category"] and other["food_type"] in (
            "veg",
            dish["food_type"],
        )
        if other["id"] == dish["id"] or other["sold_out"] or not n or not same_kind:
            continue
        if not suits(other, profile) or other["price"] > dish["price"]:
            continue
        protein, fibre = n["protein"] - mine_["protein"], n["fiber"] - mine_["fiber"]
        heavier = n["fat"] > mine_["fat"] or n["calories"] > mine_["calories"] * 1.05
        if heavier or protein < 0 or fibre < 0 or (protein < 2 and fibre < 1):
            continue  # must be better, and worse in nothing (a fried dish is no upgrade)
        score = protein + 2 * fibre + (dish["price"] - other["price"]) / 5
        if not best or score > best[0]:
            why = [f"+{protein:g} g protein"] if protein >= 2 else []
            why += [f"+{fibre:g} g fibre"] if fibre >= 1 else []
            if other["price"] < dish["price"]:
                why.append(f"saves ₹{dish['price'] - other['price']}")
            best = (score, {"instead_of": dish["id"], "item_id": other["id"], "why": why})
    return best[1] if best else None


async def for_plate(ctx: Ctx, user: dict, canteen_id: str, ids: list[str]) -> dict:
    """At most two ideas, only for dishes this person may eat and can afford."""
    profile = user.get("profile") or {}
    if not profile.get("ideas", True):
        return {"pairs": [], "swap": None}
    menu = await catalog.menu(ctx, canteen_id)
    by_id = {i["id"]: i for i in menu}
    cart = [by_id[i] for i in ids if i in by_id]
    room = None
    if profile.get("monthly_budget"):
        spent = await month_spent(ctx, user["_id"])
        room = profile["monthly_budget"] - spent - sum(i["price"] for i in cart)
    combos = await deals.list_combos(ctx, canteen_id)

    def ok(i):
        fits = room is None or i["price"] <= room
        return i["id"] not in ids and not i["sold_out"] and suits(i, profile) and fits

    def with_combo(i):
        for c in combos:
            others = set(c["item_ids"]) - {i["id"]}
            if i["id"] in c["item_ids"] and others <= set(ids):
                return c["saves"]
        return 0

    in_combo = {i for c in combos if set(c["item_ids"]) <= set(ids) for i in c["item_ids"]}
    if in_combo:  # they already have the good deal: stop selling
        swaps = [swap_for(i, menu, profile) for i in cart if i["id"] not in in_combo]
        return {"pairs": [], "swap": next((s for s in swaps if s), None)}
    found: dict[str, dict] = {}
    for r in await rules_for(ctx, canteen_id):
        if r.a in ids and r.b in by_id and ok(by_id[r.b]) and r.b not in found:
            share = round(r.confidence * 100)
            found[r.b] = {
                "item_id": r.b,
                "kind": "together",
                "why": f"{share}% of people who order {by_id[r.a]['name']} add this",
            }
    if not found:  # a new canteen has no history yet, so say something else, honestly
        drinks = any("bever" in i["category"].lower() for i in cart)
        rest = [i for i in menu if ok(i) and "bever" in i["category"].lower() and not drinks]
        for i in sorted(rest, key=lambda i: (-with_combo(i), i["price"]))[:2]:
            found[i["id"]] = {"item_id": i["id"], "kind": "pairs", "why": "Goes well with it"}
    pairs = [
        {**p, "benefits": benefits(by_id[p["item_id"]], with_combo(by_id[p["item_id"]]))}
        for p in found.values()
    ]
    # combos first (both sides win), then the strongest habits
    pairs.sort(key=lambda p: -with_combo(by_id[p["item_id"]]))
    swaps = [swap_for(i, menu, profile) for i in cart]
    return {"pairs": pairs[:2], "swap": next((s for s in swaps if s), None)}


async def month_spent(ctx: Ctx, user_id: str) -> int:
    """Collected this month plus what is on the way."""
    first = ctx.now().astimezone(ctx.settings.tz).date().replace(day=1)
    match = {
        "customer_id": user_id,
        "status": {"$in": ["PLACED", "PREPARING", "READY", COLLECTED]},
        "slot_start": {"$gte": midnight(ctx, first)},
    }
    group = {"_id": None, "sum": {"$sum": "$total"}}
    rows = await (await ctx.db.orders.aggregate([{"$match": match}, {"$group": group}])).to_list(1)
    return rows[0]["sum"] if rows else 0


async def wellbeing(ctx: Ctx, user: dict) -> dict:
    """The customer's own month: money saved, and what the food added up to."""
    today = ctx.now().astimezone(ctx.settings.tz).date()
    week = today - timedelta(days=6)
    month = today.replace(day=1)
    query = {
        "customer_id": user["_id"],
        "status": COLLECTED,
        "slot_start": {"$gte": midnight(ctx, min(week, month))},
    }
    saved = 0
    days = {
        (week + timedelta(days=n)).isoformat(): {"protein": 0.0, "fiber": 0.0, "calories": 0.0}
        for n in range(7)
    }
    for o in await ctx.db.orders.find(query).to_list(1000):
        day = local_date(o["slot_start"], ctx.settings.tz)
        if day >= month.isoformat():
            saved += o.get("saved", 0)
        for x in o["items"]:
            if day in days and x.get("nutrition"):
                for k in days[day]:
                    days[day][k] += x["nutrition"][k] * x["qty"]
    return {
        "saved_this_month": saved,
        "spent_this_month": await month_spent(ctx, user["_id"]),
        "budget": (user.get("profile") or {}).get("monthly_budget"),
        "days": [
            {"date": d, **{k: round(v, 1) for k, v in sums.items()}} for d, sums in days.items()
        ],
        "note": "Only food collected through this app, from the canteen's own numbers.",
    }


# ---- for the manager ----
async def for_manager(ctx: Ctx, actor: Actor, canteen_id: str | None) -> dict:
    if actor.role != Role.ADMIN:
        canteen_id = canteen_id or actor.canteen_id
    ensure_canteen(actor, canteen_id)
    menu = await catalog.menu(ctx, canteen_id)
    by_id = {i["id"]: i for i in menu}
    have = {frozenset(c["item_ids"]) for c in await deals.for_canteen(ctx, canteen_id)}
    ideas, seen = [], set()
    for r in await rules_for(ctx, canteen_id):
        both = frozenset((r.a, r.b))
        if both in seen or both in have or not all(i in by_id for i in both):
            continue
        seen.add(both)
        a, b = by_id[r.a], by_id[r.b]
        normal = a["full_price"] + b["full_price"]
        ideas.append(
            {
                "item_ids": [r.a, r.b],
                "names": [a["name"], b["name"]],
                "together": r.together,
                "confidence": round(r.confidence, 2),
                "lift": round(r.lift, 1),
                "normal_price": normal,
                # about 8% off, to a multiple of 5: a nudge, not a giveaway
                "suggested_price": max(1, min(normal - 1, round(normal * 0.92 / 5) * 5)),
            }
        )
    return {
        "combo_ideas": ideas[:6],
        "forecast": await forecast(ctx, menu),
        "last_plates": await leftovers(ctx, canteen_id, menu),
    }


async def forecast(ctx: Ctx, menu: list[dict]) -> list[dict]:
    tomorrow = ctx.now().astimezone(ctx.settings.tz).date() + timedelta(days=1)
    past = [(tomorrow - timedelta(weeks=n)).isoformat() for n in (1, 2, 3, 4)]
    keys = [counters.stock_key(i["id"], d) for i in menu for d in past]
    used = await counters.read_many(ctx.db, keys)
    out = []
    for i in menu:
        if i["daily_stock"] is None:
            continue
        sold = [used.get(counters.stock_key(i["id"], d)) for d in past]
        known = [(s, w) for s, w in zip(sold, WEIGHTS, strict=True) if s is not None]
        if len(known) < 2:
            continue  # two weeks at least, or it's a guess
        expect = sum(s * w for s, w in known) / sum(w for _, w in known)
        out.append(
            {
                "item_id": i["id"],
                "name": i["name"],
                "expected": round(expect),
                "suggested_stock": round(expect * 1.1),  # 10% spare, so it rarely runs out
                "stock_now": i["daily_stock"],
                "weeks": len(known),
            }
        )
    return sorted(out, key=lambda x: -abs(x["stock_now"] - x["suggested_stock"]))


def _late(ctx: Ctx, hours: list[dict]) -> bool:
    """Has more than 60% of today's opening time passed?"""
    now = ctx.now().astimezone(ctx.settings.tz)
    today = [h for h in hours if h["day"] == now.weekday()]
    if not today:
        return False

    def minutes(clock: str) -> int:
        return int(clock[:2]) * 60 + int(clock[3:])

    start = min(minutes(h["open"]) for h in today)
    end = max(minutes(h["close"]) for h in today)
    return (now.hour * 60 + now.minute - start) / (end - start) > 0.6


async def leftovers(ctx: Ctx, canteen_id: str, menu: list[dict]) -> list[dict]:
    """Late in the day and still more than 40% unsold: cheaper now beats thrown away."""
    canteen = await ctx.db.canteens.find_one({"_id": canteen_id}, {"hours": 1})
    if not canteen or not _late(ctx, canteen["hours"]):
        return []
    out = [
        {"item_id": i["id"], "name": i["name"], "left": i["stock_left"], "price": i["full_price"]}
        for i in menu
        if i["available"]
        and i["daily_stock"]
        and not i["was"]
        and i["stock_left"] > 0.4 * i["daily_stock"]
    ]
    return sorted(out, key=lambda x: -x["left"] * x["price"])[:8]
