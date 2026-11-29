"""Everything a service needs, passed in explicitly so tests can swap any part."""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from .config import Settings
from .ratelimit import RateLimiter


def utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass
class Ctx:
    settings: Settings
    db: Any
    client: Any
    mailer: Any
    now: Callable[[], datetime] = utc_now
    limiter: RateLimiter = field(default_factory=RateLimiter)
    realtime: Any = None
    cache: dict = field(default_factory=dict)
    ai_transport: Any = None  # tests put a fake model here
