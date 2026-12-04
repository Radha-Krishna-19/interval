"""Everything a service needs, passed in explicitly so tests can swap any part."""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from .config import Settings
from .metrics import Metrics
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
    gateway: Any = None  # the payment gateway; tests may put a fake one here
    cache: dict = field(default_factory=dict)
    metrics: Metrics = field(default_factory=Metrics)
