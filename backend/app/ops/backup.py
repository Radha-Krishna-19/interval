"""Backups of the real data (MongoDB), and proof that they can be restored.

A backup is one .tar.gz holding, per collection, a .bson file (documents written one after
another: the same format `mongodump` uses) and a manifest with counts and checksums.
The SQL operations database is not backed up: it is a copy that `ops-sync` rebuilds.
"""

import gzip
import hashlib
import io
import json
import tarfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import bson
import bson.json_util

SKIP = {"counters"}  # daily stock counters expire by themselves; restoring them is wrong
PREFIX = "interval-backup-"


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _add(tar: tarfile.TarFile, name: str, data: bytes) -> None:
    info = tarfile.TarInfo(name)
    info.size = len(data)
    tar.addfile(info, io.BytesIO(data))


def _write_archive(folder: Path, now: datetime, parts: dict[str, tuple[bytes, int, list]]) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    manifest: dict = {"made_at": now.isoformat(), "collections": {}}
    target = folder / f"{PREFIX}{now:%Y%m%d-%H%M%S}.tar.gz"
    partial = target.with_suffix(".partial")
    with tarfile.open(partial, "w:gz") as tar:
        for name, (data, count, indexes) in parts.items():
            manifest["collections"][name] = {
                "documents": count,
                "sha256": _sha(data),
                "indexes": json.loads(bson.json_util.dumps(indexes)),
            }
            _add(tar, f"{name}.bson", data)
        _add(tar, "manifest.json", json.dumps(manifest, indent=1).encode())
    partial.rename(target)  # a half-written file never looks like a finished backup
    return target


async def backup(db, folder: Path, now: datetime | None = None) -> Path:
    """Write a backup file into `folder` and return its path."""
    now = now or datetime.now(UTC)
    parts = {}
    for name in sorted(await db.list_collection_names()):
        if name.startswith("system.") or name in SKIP:
            continue
        docs = [bson.encode(d) async for d in db[name].find({})]
        indexes = [
            {k: v for k, v in i.items() if k not in ("v", "ns")}
            for i in await (await db[name].list_indexes()).to_list(None)
            if i["name"] != "_id_"
        ]
        parts[name] = (b"".join(docs), len(docs), indexes)
    return _write_archive(folder, now, parts)


def read(path: Path) -> tuple[dict, dict[str, bytes]]:
    """Open a backup and check every checksum. Raises ValueError if anything is wrong."""
    try:
        with tarfile.open(path, "r:gz") as tar:
            files = {m.name: tar.extractfile(m).read() for m in tar.getmembers() if m.isfile()}
        manifest = json.loads(files.pop("manifest.json"))
    except (OSError, KeyError, EOFError, tarfile.TarError, gzip.BadGzipFile) as e:
        raise ValueError(f"not a usable backup: {e}") from e
    for name, info in manifest["collections"].items():
        data = files.get(f"{name}.bson", b"")
        if _sha(data) != info["sha256"]:
            raise ValueError(f"{name}: the file is damaged (checksum differs)")
        if len(bson.decode_all(data)) != info["documents"]:
            raise ValueError(f"{name}: document count differs")
    return manifest, files


async def restore(db, path: Path) -> dict[str, int]:
    """Load a backup into `db`, which must be empty. Returns documents restored per collection."""
    manifest, files = read(path)  # checked BEFORE anything is written
    if [n for n in await db.list_collection_names() if not n.startswith("system.")]:
        raise ValueError("the target database is not empty; restore into a new one")
    restored = {}
    for name, info in manifest["collections"].items():
        docs = bson.decode_all(files[f"{name}.bson"])
        if docs:
            await db[name].insert_many(docs)
        for index in bson.json_util.loads(json.dumps(info["indexes"])):
            keys = list(index.pop("key").items())
            await db[name].create_index(keys, **index)
        restored[name] = len(docs)
    return restored


def prune(folder: Path, keep_days: int, now: datetime | None = None) -> list[Path]:
    """Delete backups older than `keep_days`, but never the newest one."""
    now = now or datetime.now(UTC)
    files = sorted(folder.glob(f"{PREFIX}*.tar.gz"))
    removed = []
    for old in files[:-1]:
        stamp = datetime.strptime(old.name[len(PREFIX) : -len(".tar.gz")], "%Y%m%d-%H%M%S")
        if now - stamp.replace(tzinfo=UTC) > timedelta(days=keep_days):
            old.unlink()
            removed.append(old)
    return removed
