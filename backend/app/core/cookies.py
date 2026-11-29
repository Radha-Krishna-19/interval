"""Both tokens live in httpOnly cookies: page scripts can't read them, so an injected
script can't steal them (localStorage can be read by any script)."""

from fastapi import Response

ACCESS, REFRESH = "iv_access", "iv_refresh"


def set_auth(res: Response, access: str, refresh: str, secure: bool) -> None:
    common = {"httponly": True, "secure": secure, "samesite": "strict"}
    res.set_cookie(ACCESS, access, max_age=15 * 60, path="/api", **common)
    # Narrow path: the long-lived token only travels to the auth routes.
    res.set_cookie(REFRESH, refresh, max_age=14 * 24 * 3600, path="/api/auth", **common)


def clear_auth(res: Response, secure: bool) -> None:
    common = {"httponly": True, "secure": secure, "samesite": "strict"}
    res.delete_cookie(ACCESS, path="/api", **common)
    res.delete_cookie(REFRESH, path="/api/auth", **common)
