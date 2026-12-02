"""Authenticator-app codes: TOTP, RFC 6238 (the 6-digit codes Google Authenticator shows).

Both sides share a random secret once (the QR code). After that, each side computes
    code = HMAC-SHA1(secret, number of 30-second steps since 1970) -> 6 digits
on its own, so the code changes every 30 seconds and never travels until it's typed.
"""

import base64
import hashlib
import hmac
import secrets
import struct
from urllib.parse import quote

STEP = 30  # seconds per code
DIGITS = 6


def new_secret() -> str:
    """160 random bits, base32 (the alphabet authenticator apps expect)."""
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def _key(secret: str) -> bytes:
    return base64.b32decode(secret + "=" * (-len(secret) % 8))


def code_for_step(secret: str, step: int) -> str:
    mac = hmac.new(_key(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    offset = mac[-1] & 0x0F  # "dynamic truncation": the last nibble picks 4 bytes
    number = struct.unpack(">I", mac[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10**DIGITS).zfill(DIGITS)


def step_of(timestamp: float) -> int:
    return int(timestamp) // STEP


def match(secret: str, code: str, timestamp: float, drift: int = 1) -> int | None:
    """The step the code belongs to, or None.

    drift=1 also accepts the previous and next code: phone clocks are often a few
    seconds off, and a code typed at second 29 arrives in the next step.
    """
    now = step_of(timestamp)
    for step in range(now - drift, now + drift + 1):
        if hmac.compare_digest(code_for_step(secret, step), code):  # constant time
            return step
    return None


def uri(secret: str, account: str, issuer: str) -> str:
    """What the QR code holds; authenticator apps read this format."""
    label = quote(f"{issuer}:{account}")
    return f"otpauth://totp/{label}?secret={secret}&issuer={quote(issuer)}&digits={DIGITS}&period={STEP}"
