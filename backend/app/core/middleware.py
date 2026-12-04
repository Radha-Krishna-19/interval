"""Checks that run before any route: CSRF origin, body size, security headers."""

import json
from secrets import token_hex

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
MAX_BODY = 100_000
CSP = b"content-security-policy"
# The website's pages: our own files only. No inline scripts, so injected ones don't run.
WEB_CSP = (
    b"default-src 'self'; img-src 'self' https: data:; object-src 'none'; "
    b"base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
)
# Razorpay's checkout runs its own script and frames. Added only when it is switched on.
RAZORPAY_CSP = (
    b"default-src 'self'; img-src 'self' https: data:; object-src 'none'; "
    b"script-src 'self' https://checkout.razorpay.com; "
    b"frame-src https://api.razorpay.com https://checkout.razorpay.com; "
    b"connect-src 'self' https://lumberjack.razorpay.com; "
    b"base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
)
# Server-to-server calls signed with a shared secret instead of a browser Origin.
SIGNED_PATHS = {"/api/payments/webhook"}
HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"cross-origin-opener-policy", b"same-origin"),
    (b"cross-origin-resource-policy", b"same-origin"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
    (CSP, b"default-src 'none'; frame-ancestors 'none'"),
    (b"cache-control", b"no-store"),
]


class _TooBig(Exception):
    pass


class Guard:
    """Plain ASGI middleware (wraps HTTP only; sockets do their own check)."""

    def __init__(self, app, origins: list[str], production: bool, razorpay: bool = False):
        self.app, self.origins, self.production = app, set(origins), production
        self.web_csp = RAZORPAY_CSP if razorpay else WEB_CSP

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {k: v for k, v in scope["headers"]}
        request_id = token_hex(8)

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                # The development-only docs page needs scripts; nothing else does.
                docs = not self.production and scope["path"] == "/api/docs"
                safe = dict(HEADERS)
                if docs:
                    del safe[CSP]
                if not scope["path"].startswith("/api"):
                    safe[CSP] = self.web_csp
                    if self.web_csp is RAZORPAY_CSP:  # its UPI/netbanking pop-ups report back
                        safe[b"cross-origin-opener-policy"] = b"same-origin-allow-popups"
                    # /assets/ names contain a hash of their content, so they never change.
                    forever = scope["path"].startswith("/assets/") and message["status"] == 200
                    cache = b"public, max-age=31536000, immutable" if forever else b"no-cache"
                    safe[b"cache-control"] = cache
                message["headers"] = [
                    *(h for h in message["headers"] if h[0].lower() != b"cache-control"),
                    *safe.items(),
                    (b"x-request-id", request_id.encode()),
                ]
                if self.production:
                    message["headers"].append(
                        (b"strict-transport-security", b"max-age=31536000; includeSubDomains")
                    )
            await send(message)

        # CSRF: a browser always sends Origin on these methods and other sites can't fake it.
        if scope["method"] not in SAFE_METHODS and scope["path"] not in SIGNED_PATHS:
            if headers.get(b"origin", b"").decode("latin-1") not in self.origins:
                return await _reply(
                    send_with_headers, 403, "BAD_ORIGIN", "Request from an unknown site"
                )

        length = headers.get(b"content-length", b"0")
        if not length.isdigit() or int(length) > MAX_BODY:
            return await _reply(send_with_headers, 413, "TOO_LARGE", "That request is too large")

        seen, too_big, replied = 0, False, False

        async def limited_receive():
            nonlocal seen, too_big
            message = await receive()
            seen += len(message.get("body", b""))
            if seen > MAX_BODY:  # chunked bodies have no Content-Length, so count as well
                too_big = True
                raise _TooBig
            return message

        async def checked_send(message):
            nonlocal replied
            if not too_big:
                return await send_with_headers(message)
            if not replied:  # whatever the app answers, the real reason is the size
                replied = True
                await _reply(send_with_headers, 413, "TOO_LARGE", "That request is too large")

        await self.app(scope, limited_receive, checked_send)


async def _reply(send, status, code, message):
    body = json.dumps({"error": {"code": code, "message": message}}).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [(b"content-type", b"application/json")],
        }
    )
    await send({"type": "http.response.body", "body": body})
