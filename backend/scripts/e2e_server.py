"""A throw-away copy of the whole product for browser tests: own database, demo data,
canteens open all day.      python -m scripts.e2e_server      (needs frontend/dist)
"""

import asyncio
import os
import secrets
import shutil
import sys
import tempfile
from pathlib import Path

import uvicorn

from .local_db import ROOT, start
from .smoke import free_port

PORT = 8123


def main() -> None:
    folder = Path(tempfile.mkdtemp(prefix="iv-e2e-"))
    mongo, url = None, os.environ.get("TEST_MONGO_URL")
    if not url:
        mongo, url = start(free_port(), folder)
    os.environ |= {
        "ENV": "test",
        "MONGO_URL": url,
        "DB_NAME": f"e2e_{secrets.token_hex(4)}",
        "SECRET_KEY": secrets.token_urlsafe(48),
        "ORG_NAME": "Test College",
        "EMAIL_DOMAINS": "demo.example.com=student",
        "WEB_ORIGINS": f"http://localhost:{PORT}",
        "WEB_DIR": str(ROOT.parent / "frontend" / "dist"),
        "AI_BASE_URL": "",
    }
    from app.cli import seed  # after the environment is set
    from app.core.config import Settings
    from app.core.db import connect
    from app.main import create

    async def prepare():
        settings = Settings(_env_file=None)
        client = connect(url)
        await seed(client[settings.db_name], settings)
        hours = [{"day": d, "open": "00:00", "close": "23:59"} for d in range(7)]
        change = {"hours": hours, "lead_minutes": 0, "slot_minutes": 5}
        await client[settings.db_name].canteens.update_many({}, {"$set": change})
        await client.close()

    try:
        asyncio.run(prepare())
        uvicorn.run(create(), port=PORT, log_level="warning")
    finally:
        if mongo:
            mongo.terminate()
            mongo.wait()
        shutil.rmtree(folder, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
