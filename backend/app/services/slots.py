"""Pickup times for today: 11:30, 11:40, ... in the organisation's own timezone."""

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo


def local_date(now: datetime, tz: ZoneInfo) -> str:
    return now.astimezone(tz).date().isoformat()


def midnight(ctx, day: date) -> datetime:
    """Where a local day starts, as UTC."""
    return datetime.combine(day, time(), ctx.settings.tz).astimezone(UTC)


def upcoming(canteen: dict, now: datetime, tz: ZoneInfo) -> list[datetime]:
    """Bookable slot starts (UTC). How full each one is gets checked separately."""
    today = now.astimezone(tz).date()
    if today.isoformat() in canteen["holidays"]:
        return []

    def at(clock: str) -> datetime:
        return datetime.combine(today, time.fromisoformat(clock), tz).astimezone(UTC)

    step = timedelta(minutes=canteen["slot_minutes"])
    earliest = now + timedelta(minutes=canteen["lead_minutes"])  # time to cook
    found = []
    for h in canteen["hours"]:
        if h["day"] != today.weekday():
            continue
        start, close = at(h["open"]), at(h["close"])
        while start + step <= close:  # the whole slot must fit before closing
            if start >= earliest:
                found.append(start)
            start += step
    return sorted(found)


def is_open(canteen: dict, now: datetime, tz: ZoneInfo) -> bool:
    local = now.astimezone(tz)
    if local.date().isoformat() in canteen["holidays"]:
        return False
    clock = local.strftime("%H:%M")
    return any(
        h["day"] == local.weekday() and h["open"] <= clock < h["close"] for h in canteen["hours"]
    )
