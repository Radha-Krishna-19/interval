"""A backup only counts if it can be restored: these tests do the whole round trip."""

import tarfile
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pymongo
import pytest

from app.core.db import connect
from app.ops import backup as b


async def fresh_name():
    return f"r_{uuid4().hex[:10]}"


async def test_round_trip_keeps_documents_and_indexes(w, tmp_path, mongo_url):
    await w.ctx.db.notes.insert_many([{"_id": "a", "n": 1}, {"_id": "b", "n": 2}])
    await w.ctx.db.notes.create_index("n", unique=True, name="unique_n")
    made = await b.backup(w.ctx.db, tmp_path)
    assert made.exists() and not list(tmp_path.glob("*.partial"))

    client = connect(mongo_url)
    name = await fresh_name()
    try:
        done = await b.restore(client[name], made)
        assert done["notes"] == 2 and done["canteens"] == 2
        assert await client[name].notes.find_one({"_id": "b"}) == {"_id": "b", "n": 2}
        with pytest.raises(pymongo.errors.DuplicateKeyError):  # the unique index came back too
            await client[name].notes.insert_one({"_id": "c", "n": 1})
    finally:
        await client.drop_database(name)
        await client.close()


async def test_a_damaged_backup_is_refused_before_anything_is_written(w, tmp_path, mongo_url):
    made = await b.backup(w.ctx.db, tmp_path)
    broken = tmp_path / "broken.tar.gz"
    with tarfile.open(made) as src, tarfile.open(broken, "w:gz") as out:
        for m in src.getmembers():
            data = src.extractfile(m).read()
            if m.name == "canteens.bson":
                data = data[:-5] + b"XXXXX"  # flip the last bytes
            m.size = len(data)
            import io

            out.addfile(m, io.BytesIO(data))
    with pytest.raises(ValueError, match="damaged"):
        b.read(broken)
    client = connect(mongo_url)
    name = await fresh_name()
    try:
        with pytest.raises(ValueError):
            await b.restore(client[name], broken)
        assert await client[name].list_collection_names() == []  # nothing half-restored
    finally:
        await client.close()


async def test_not_a_backup_at_all(tmp_path):
    junk = tmp_path / "x.tar.gz"
    junk.write_bytes(b"this is not a tar file")
    with pytest.raises(ValueError, match="not a usable backup"):
        b.read(junk)


async def test_restore_refuses_a_database_that_is_not_empty(w, tmp_path):
    made = await b.backup(w.ctx.db, tmp_path)
    with pytest.raises(ValueError, match="not empty"):
        await b.restore(w.ctx.db, made)  # would mix old and new data


async def test_counters_are_not_backed_up(w, tmp_path):
    await w.ctx.db.counters.insert_one({"_id": "stock", "n": 3})
    made = await b.backup(w.ctx.db, tmp_path)
    manifest, _ = b.read(made)
    assert "counters" not in manifest["collections"]


def test_pruning_keeps_recent_ones_and_always_the_newest(tmp_path):
    now = datetime(2026, 12, 3, tzinfo=UTC)
    names = [now - timedelta(days=d) for d in (40, 20, 3)]
    for when in names:
        (tmp_path / f"{b.PREFIX}{when:%Y%m%d-%H%M%S}.tar.gz").write_bytes(b"x")
    gone = b.prune(tmp_path, keep_days=14, now=now)
    assert len(gone) == 2 and len(list(tmp_path.glob("*.tar.gz"))) == 1
    # even when everything is old, the newest survives
    only = tmp_path / f"{b.PREFIX}20200101-000000.tar.gz"
    only.write_bytes(b"x")
    for f in tmp_path.glob("*.tar.gz"):
        if f != only:
            f.unlink()
    assert b.prune(tmp_path, keep_days=1, now=now) == [] and only.exists()
