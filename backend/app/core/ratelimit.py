"""Fixed-window rate limiter, in memory.

A whole campus can share ONE public IP address, so strict limits are per ACCOUNT;
per-IP limits stay generous. In-memory means one server process: running several
would need a shared store such as Redis.
"""

import time

from .errors import AppError


class RateLimiter:
    MAX_KEYS = 20_000

    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._hits: dict[str, tuple[int, float]] = {}  # key -> (count, window ends at)

    def hit(self, key: str, limit: int, window_s: int) -> None:
        """Count one attempt; raise 429 when the limit is passed."""
        now = self._clock()
        count, ends = self._hits.get(key, (0, 0.0))
        if now >= ends:
            count, ends = 0, now + window_s
        if count >= limit:
            raise AppError(
                429,
                "TOO_MANY_ATTEMPTS",
                "Too many attempts. Please wait and try again.",
                headers={"Retry-After": str(int(ends - now) + 1)},
            )
        if len(self._hits) >= self.MAX_KEYS:
            self._drop_old(now)
        self._hits[key] = (count + 1, ends)

    def refund(self, key: str) -> None:
        """Give an attempt back (a correct password shouldn't count as a guess)."""
        if key in self._hits:
            count, ends = self._hits[key]
            self._hits[key] = (max(0, count - 1), ends)

    def _drop_old(self, now: float) -> None:
        self._hits = {k: v for k, v in self._hits.items() if v[1] > now}
        if len(self._hits) >= self.MAX_KEYS:  # still full: drop the ones ending soonest
            keep = sorted(self._hits.items(), key=lambda kv: kv[1][1])[self.MAX_KEYS // 2 :]
            self._hits = dict(keep)
