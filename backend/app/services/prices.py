"""What a cart costs. Plain functions: no database, easy to test."""

from datetime import datetime


def price_of(item: dict, now: datetime) -> int:
    """Today's price: the last-plates price while it lasts, else the normal one."""
    deal = item.get("deal")
    if deal and deal["until"] > now and deal["price"] < item["price"]:
        return deal["price"]
    return item["price"]


def best_combos(lines: list[dict], combos: list[dict]) -> list[dict]:
    """Which combos does this cart contain? Biggest saving first; a plate counts once."""
    left = {x["item_id"]: x["qty"] for x in lines}
    price = {x["item_id"]: x["price"] for x in lines}
    found = []
    for c in combos:
        if all(i in left for i in c["item_ids"]):
            saving = sum(price[i] for i in c["item_ids"]) - c["price"]
            if saving > 0:  # a last-plates price may already be cheaper
                found.append((saving, c))
    used = []
    for saving, c in sorted(found, key=lambda x: (-x[0], x[1]["_id"])):
        times = min(left[i] for i in c["item_ids"])
        if times:
            for i in c["item_ids"]:
                left[i] -= times
            used.append({"name": c["name"], "times": times, "saving": saving * times})
    return used
