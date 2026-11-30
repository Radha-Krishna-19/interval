"""A local MongoDB for development (replica set, so transactions work).

    python scripts/local_db.py        leave it running; Ctrl+C stops it

Needs a mongod program: put it at backend/.tools/mongod(.exe), or on PATH, or set
MONGOD. With Docker instead:  docker run -p 27019:27017 mongo:8 --replSet rs0
"""

import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

from pymongo import MongoClient
from pymongo.errors import OperationFailure, PyMongoError

ROOT = Path(__file__).parent.parent


def find_mongod() -> str | None:
    local = ROOT / ".tools" / ("mongod.exe" if os.name == "nt" else "mongod")
    return os.environ.get("MONGOD") or (str(local) if local.exists() else shutil.which("mongod"))


def start(port: int, folder: Path) -> tuple[subprocess.Popen, str]:
    mongod = find_mongod()
    if not mongod:
        sys.exit("No mongod found. See the top of scripts/local_db.py.")
    folder.mkdir(parents=True, exist_ok=True)
    command = [mongod, "--port", str(port), "--dbpath", str(folder), "--replSet", "rs0"]
    command += ["--bind_ip", "127.0.0.1"]  # never reachable from the network
    process = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    direct = MongoClient("127.0.0.1", port, directConnection=True, serverSelectionTimeoutMS=20_000)
    try:
        members = [{"_id": 0, "host": f"127.0.0.1:{port}"}]
        direct.admin.command("replSetInitiate", {"_id": "rs0", "members": members})
    except OperationFailure as e:
        if e.code != 23:  # 23 = already initialized: this is not the first start
            raise
    for _ in range(100):  # wait until it accepts writes
        try:
            if direct.admin.command("hello").get("isWritablePrimary"):
                break
        except PyMongoError:
            pass
        time.sleep(0.1)
    direct.close()
    return process, f"mongodb://127.0.0.1:{port}/?replicaSet=rs0"


if __name__ == "__main__":
    running, url = start(27019, ROOT / ".data" / "mongo")
    print(f"MongoDB running.  MONGO_URL={url}\nCtrl+C to stop.")
    try:
        running.wait()
    except KeyboardInterrupt:
        running.terminate()
