"""Passwords, signed access tokens, random tokens and pickup codes."""

import asyncio
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta

import bcrypt
import jwt

ACCESS_TTL = timedelta(minutes=15)
# Compared against when the account doesn't exist, so "no such user" takes as long
# as "wrong password" and timing can't reveal who has an account.
_DUMMY_HASH = bcrypt.hashpw(b"no-such-user", bcrypt.gensalt(12))


def _key(secret: str, purpose: str) -> bytes:
    """A separate key per purpose, so one kind of token can't be used as another."""
    return hmac.new(secret.encode(), purpose.encode(), hashlib.sha256).digest()


async def hash_password(password: str, rounds: int = 12) -> str:
    # bcrypt is slow on purpose; a thread keeps the server answering others meanwhile.
    raw = await asyncio.to_thread(bcrypt.hashpw, password.encode(), bcrypt.gensalt(rounds))
    return raw.decode()


async def check_password(password: str, hashed: str | None) -> bool:
    stored = hashed.encode() if hashed else _DUMMY_HASH
    raw = password.encode()
    if len(raw) > 72:  # bcrypt 5 raises above 72 bytes; such a password was never accepted
        return False
    ok = await asyncio.to_thread(bcrypt.checkpw, raw, stored)
    return ok and hashed is not None


def new_token() -> str:
    return secrets.token_urlsafe(32)


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def make_access_token(secret: str, user_id: str, session_id: str, now: datetime) -> str:
    # No role inside: the role is read from the database on every request, so a
    # demoted or disabled user loses access at once.
    claims = {"sub": user_id, "sid": session_id, "iat": now, "exp": now + ACCESS_TTL}
    return jwt.encode(claims, _key(secret, "access"), algorithm="HS256")


def read_access_token(secret: str, token: str, now: datetime) -> dict | None:
    try:
        claims = jwt.decode(
            token,
            _key(secret, "access"),
            algorithms=["HS256"],  # fixed list: never trust the token's own "alg"
            options={
                "require": ["sub", "sid", "iat", "exp"],
                "verify_exp": False,
                "verify_iat": False,
            },
        )
    except jwt.InvalidTokenError:
        return None
    # Checked here against OUR clock so tests can move time.
    if not isinstance(claims["exp"], int) or claims["exp"] <= now.timestamp():
        return None
    return claims


def pickup_code(secret: str, order_id: str) -> str:
    """6 digits derived from the order id + secret: nothing to store, nothing to leak."""
    digest = hmac.new(_key(secret, "pickup"), order_id.encode(), hashlib.sha256).digest()
    return f"{int.from_bytes(digest[:8], 'big') % 1_000_000:06d}"


def codes_match(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())  # same time whether right or wrong
