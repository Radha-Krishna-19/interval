"""Dates and opening hours, in the college's own timezone."""

from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo


def local_date(now: datetime, tz: ZoneInfo) -> str:
    return now.astimezone(tz).date().isoformat()


def midnight(ctx, day: date) -> datetime:
    """Where a local day starts, as UTC."""
    return datetime.combine(day, time(), ctx.settings.tz).astimezone(UTC)


def is_open(canteen: dict, now: datetime, tz: ZoneInfo) -> bool:
    local = now.astimezone(tz)
    if local.date().isoformat() in canteen["holidays"]:
        return False
    clock = local.strftime("%H:%M")
    return any(
        h["day"] == local.weekday() and h["open"] <= clock < h["close"] for h in canteen["hours"]
    )
