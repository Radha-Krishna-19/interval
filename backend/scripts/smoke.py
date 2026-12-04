"""Run the REAL server with demo data and place a real order, start to finish.

python -m scripts.smoke        (uses its own temporary database)
"""

import asyncio
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

import httpx
import socketio

from .local_db import ROOT, start

ORIGIN = "http://localhost:3000"
PASSWORD = "demo-canteen-123"


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


async def run(base: str) -> None:
    async def login(email):
        c = httpx.AsyncClient(base_url=f"{base}/api", headers={"origin": ORIGIN})
        r = await c.post("/auth/login", json={"email": email, "password": PASSWORD})
        print("login", email, r.status_code)
        r.raise_for_status()
        return c

    student = await login("student@demo.example.com")
    crew = await login("crew.sopanam@demo.example.com")
    admin = await login("admin@demo.example.com")
    all_day = [{"day": d, "open": "00:00", "close": "23:59"} for d in range(7)]
    change = {"hours": all_day}
    (await admin.patch("/canteens/sopanam", json=change)).raise_for_status()

    heard = []
    live = socketio.AsyncClient()
    live.on("order_changed", lambda m: heard.append(m["status"]))
    headers = {"Origin": ORIGIN, "Cookie": f"iv_access={student.cookies['iv_access']}"}
    await live.connect(
        base, headers=headers, transports=["websocket"], socketio_path="/api/socket.io"
    )

    dish = (await student.get("/canteens/sopanam/menu")).json()["items"][0]
    kitchen = (await student.get("/canteens/sopanam/kitchen")).json()
    print("kitchen queue:", kitchen)
    part = {
        "canteen_id": "sopanam",
        "items": [{"item_id": dish["id"], "qty": 2}],
    }
    key = {"idempotency-key": uuid.uuid4().hex}
    cheat = {"orders": [{**part, "total_amount": 1}]}
    r = await student.post("/orders/checkout", json=cheat, headers=key)
    print("pay 1 rupee attack:", r.status_code, r.json()["error"]["code"])
    r = await student.post("/orders/checkout", json={"orders": [part]}, headers=key)
    r.raise_for_status()
    order, pay = r.json()["orders"][0], r.json()["payment"]
    print("checkout", order["total"], "=", dish["price"], "x 2, status", order["status"])
    signed = (await student.post(f"/payments/{pay['id']}/test-pay")).json()
    r = await student.post(f"/payments/{pay['id']}/confirm", json=signed)
    r.raise_for_status()
    print("paid (test mode):", r.json()["orders"][0]["status"])
    for to in ("PREPARING", "READY"):
        (await crew.post(f"/orders/{order['id']}/advance", json={"to": to})).raise_for_status()
    code = (await student.get(f"/orders/{order['id']}")).json()["order"]["pickup_code"]
    r = await crew.post(f"/orders/{order['id']}/collect", json={"code": code})
    print("collect", r.json()["order"]["status"], "paid:", r.json()["order"]["paid"])
    await asyncio.sleep(0.5)
    print("heard live:", heard)
    await live.disconnect()
    for c in (student, crew, admin):
        await c.aclose()


def main() -> None:
    folder, port = Path(tempfile.mkdtemp(prefix="iv-smoke-")), free_port()
    mongo, url = start(free_port(), folder)
    env = {
        **os.environ,
        "ENV": "development",
        "MONGO_URL": url,
        "DB_NAME": "smoke",
        "SECRET_KEY": secrets.token_urlsafe(48),
        "EMAIL_DOMAINS": "demo.example.com=student",
        "WEB_ORIGINS": ORIGIN,
    }
    server = None
    try:
        seed = [sys.executable, "-m", "app.cli", "seed"]
        subprocess.run(seed, cwd=ROOT, env=env, check=True)
        command = [sys.executable, "-m", "uvicorn", "app.main:create", "--factory"]
        command += ["--port", str(port), "--log-level", "warning"]
        server = subprocess.Popen(command, cwd=ROOT, env=env)
        base = f"http://127.0.0.1:{port}"
        for _ in range(100):
            try:
                if httpx.get(f"{base}/api/health").status_code == 200:
                    break
            except httpx.TransportError:
                time.sleep(0.2)
        asyncio.run(run(base))
    finally:
        for process in (server, mongo):  # only the ones started here
            if process:
                process.terminate()
                process.wait()
        shutil.rmtree(folder, ignore_errors=True)


if __name__ == "__main__":
    main()
