"""Watches every HTTP request: counts it, times it, and writes one log line.

Sits OUTSIDE the Guard so it also sees the requests the Guard refuses (bad origin,
too large). The log line holds no personal data: no email, no user id, no address,
no query string. A request id ties it to the one the browser got back.
"""

import logging
import time

log = logging.getLogger("interval.request")
QUIET = {"/api/health", "/api/metrics"}  # probes hit these every few seconds


def route_label(scope) -> str:
    """The route's template, so /api/orders/abc and /api/orders/xyz are ONE series."""
    route = scope.get("route")
    path = scope["path"]
    if route is not None and hasattr(route, "path"):
        # The route knows its path WITHOUT the "/api" it was included under (measured, not assumed).
        template = route.path
        return (
            "/api" + template
            if path.startswith("/api") and not template.startswith("/api")
            else template
        )
    if path.startswith("/api"):
        return "unmatched"  # not a real route: a typo, or someone probing
    return "website"


class Observe:
    def __init__(self, app, metrics):
        self.app, self.metrics = app, metrics

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = time.perf_counter()
        status, request_id = 500, ""  # 500 unless something answers: a crash is an error

        async def watch(message):
            nonlocal status, request_id
            if message["type"] == "http.response.start":
                status = message["status"]
                for k, v in message["headers"]:
                    if k == b"x-request-id":
                        request_id = v.decode()
            await send(message)

        try:
            await self.app(scope, receive, watch)
        finally:
            took = time.perf_counter() - started
            route = route_label(scope)
            self.metrics.requests.labels(scope["method"], route, str(status)).inc()
            self.metrics.latency.labels(route).observe(took)
            if scope["path"] not in QUIET:
                log.info(
                    "request",
                    extra={
                        "fields": {
                            "request_id": request_id,
                            "method": scope["method"],
                            "route": route,
                            "status": status,
                            "ms": round(took * 1000, 1),
                        }
                    },
                )
