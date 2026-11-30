"""Open the app on your own phone (same Wi-Fi or the phone's hotspot):

    python -m scripts.phone          needs the database running and frontend/dist built

Development only: plain http, so use the demo accounts, never a real password.
"""

import os
import socket

import uvicorn


def address() -> str:
    """This computer's address on the local network. Nothing is sent: UDP only picks a route."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]


def main() -> None:
    from app.core.config import Settings

    if Settings().env != "development":
        raise SystemExit("Only for ENV=development.")
    ip = address()
    os.environ["WEB_ORIGINS"] = f"http://localhost:8000,http://{ip}:8000"
    os.environ.setdefault("WEB_DIR", "../frontend/dist")
    print(f"On your phone open:  http://{ip}:8000   (Ctrl+C stops it)")
    uvicorn.run("app.main:create", factory=True, host="0.0.0.0", port=8000, log_level="warning")


if __name__ == "__main__":
    main()
