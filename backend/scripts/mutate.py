# ruff: noqa: E501 - one mutation per line reads best
"""Do the tests really protect us? Break one protection at a time and expect a failure.

python scripts/mutate.py        (slow: it runs tests once per broken version)
"""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent

# (file, what to break, what to put there, which tests should notice)
BREAKS = [
    ("core/counters.py", '"n": {"$lte": limit - qty}', '"n": {"$gte": 0}', "orders"),
    ("services/checkout.py", '{"$inc": {"checkouts": 1}}', '{"$setOnInsert": {"z": 1}}', "orders"),
    ("services/checkout.py", "if twin := await already(session):", "if twin := []:", "orders"),
    ("services/orders.py", '"status": order["status"]},', "},", "orders"),
    ("services/orders.py", '"code_attempts": {"$lt": MAX_CODE_ATTEMPTS}', '"x": None', "orders"),
    ("services/orders.py", '"ready_at": {"$lt": late}', '"paid": False', "orders"),
    ("services/orders.py", 'return {"canteen_id": actor.canteen_id}', "return {}", "orders"),
    ("services/orders.py", 'order["customer_id"] == actor.id and', "", "orders"),
    ("core/roles.py", "or actor.canteen_id != canteen_id", "", "catalog"),
    ("services/sessions.py", '"user_id": claims["sub"], "ended_at": None', '"x": None', "auth"),
    ("services/sessions.py", 'await end(ctx, {"_id": sid}, "reuse")', "pass", "auth"),
    ("services/sessions.py", '"hash": used, "ended_at": None, "expires', '"expires', "auth"),
    ("services/accounts.py", "ctx.limiter.hit(account, 10, 900)", "pass", "auth"),
    ("services/accounts.py", "find_one_and_delete(", "find_one(", "auth"),
    ("services/accounts.py", "TTL[purpose],", 'TTL["invite"],', "auth"),
    ("core/security.py", 'if not isinstance(claims["exp"], int) or', "if False and", "auth"),
    ("core/middleware.py", "not in self.origins:", "is None:", "platform"),
    ("services/staff.py", "if actor.role == Role.MANAGER and (", "if False and (", "staff"),
    ("services/staff.py", "await sessions.end_all(", "_ = (", "staff"),
    ("services/staff.py", "re.escape(search)", "search", "staff"),
    ("services/realtime.py", 'environ.get("HTTP_ORIGIN") not in', '"x" in', "realtime"),
    ("services/realtime.py", "await self.sio.disconnect(sid)", "pass", "realtime"),
    ("services/prices.py", "left[i] -= times", "pass", "savings"),
    ("services/prices.py", 'deal["until"] > now', "True", "savings"),
    ("services/checkout.py", "total != expected", "False", "savings"),
    ("services/insights.py", 'return item["food_type"] in DIET', "return True or DIET", "savings"),
    ("services/insights.py", "if n < MIN_TOGETHER:", "if False:", "savings"),
    ("services/staff.py", "if k not in PRIVATE", "", "savings"),
    ("services/reports.py", '"status": COLLECTED, "created_at"', '"created_at"', "orders"),
    ("services/orders.py", '"rated": {"$ne": True}', '"x": None', "extras"),
    ("services/checkout.py", "f\"kitchen:{c['_id']}\"", '"kitchen:" + uuid4().hex', "orders"),
    ("services/checkout.py", 'if wait + p["cook_minutes"] > c', "if False and c", "orders"),
    (
        "services/gateway.py",
        "return hmac.compare_digest(self.sign(",
        "return True or (",
        "payments",
    ),
    (
        "services/payments.py",
        '{"_id": p["_id"], "status": "created"}',
        '{"_id": p["_id"]}',
        "payments",
    ),
    ("services/payments.py", '"paid": True, "refund": None}', '"paid": True}', "payments"),
    ("services/payments.py", '{"refund.tried_at": {"$lt": now - RETRY_AFTER}}', "{}", "payments"),
    ("services/orders.py", 'unpaid = {"status": PAYING,', 'unpaid = {"status": "x",', "payments"),
    ("services/statuses.py", "KITCHEN = [PLACED,", "KITCHEN = [PAYING, PLACED,", "payments"),
    ("routers/payments.py", "if not gateway.webhook_ok(", "if False and (", "payments"),
    ("services/queue.py", "if len(v) >= MIN_SAMPLES", "if v", "estimates"),
    ("services/queue.py", "if 0 < took < 120:", "if 0 < took:", "estimates"),
    (
        "services/queue.py",
        'low, high = mid + math.floor(learnt["early"]), mid + math.ceil(learnt["late"])',
        "low, high = mid, mid + 3",
        "estimates",
    ),
    (
        "services/orders.py",
        'if any(r["item_id"] not in bought for r in ratings):',
        "if False:",
        "extras",
    ),
]


def main() -> None:
    survived = []
    only = sys.argv[1] if len(sys.argv) > 1 else ""
    chosen = [b for b in BREAKS if only in b[0] + b[1]]
    for name, old, new, tests in chosen:
        path = ROOT / "app" / name
        original = path.read_bytes()
        text = original.decode()
        if text.count(old) < 1:
            sys.exit(f"{name}: can't find {old!r}. Update this script.")
        try:
            path.write_bytes(text.replace(old, new, 1).encode())
            command = [sys.executable, "-m", "pytest", "-q", "-x", f"tests/test_{tests}.py"]
            failed = subprocess.run(command, cwd=ROOT, capture_output=True).returncode != 0
        finally:
            path.write_bytes(original)
        print(("caught  " if failed else "MISSED  ") + f"{name}: {old}", flush=True)
        if not failed:
            survived.append(old)
    print(f"{len(chosen) - len(survived)}/{len(chosen)} caught")
    sys.exit(bool(survived))


if __name__ == "__main__":
    main()
