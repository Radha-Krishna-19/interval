"""python -m app.cli create-admin you@college.edu     (the first admin; password is asked)
python -m app.cli seed                               (demo data; refused in production)"""

import argparse
import asyncio
import getpass
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path
from uuid import uuid4

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import create_engine

from . import demo
from .core.config import Settings
from .core.context import utc_now
from .core.db import connect, ensure_indexes
from .core.security import hash_password
from .ops import dashboard as ops_dashboard
from .ops import incident
from .ops import reports as ops_reports
from .ops.backup import backup as backup_to
from .ops.backup import prune, restore
from .ops.backup import read as read_backup
from .ops.sync import copy_from_mongo, create_tables
from .schemas import CanteenIn, Email, MenuItemIn, Password
from .services.catalog import storable

SEED = Path(__file__).parent.parent / "seed.json"
DEMO_PASSWORD = "demo-canteen-123"  # demo accounts only: `seed` refuses to run in production


async def new_user(email, name, role, password, canteen_id=None, group=None) -> dict:
    return {
        "_id": f"user_{uuid4().hex}",
        "email": email,
        "name": name,
        "role": role,
        "group": group,
        "roll_number": email.split("@")[0].upper() if group == "student" else None,
        "canteen_id": canteen_id,
        "password_hash": await hash_password(password),
        "active": True,
        "no_shows": 0,
        "checkouts": 0,
        "created_at": utc_now(),
    }


async def create_admin(db, email: str, password: str) -> str:
    email = TypeAdapter(Email).validate_python(email)
    password = TypeAdapter(Password).validate_python(password)
    await ensure_indexes(db)
    if await db.users.find_one({"email": email}):
        return "That email already has an account."
    await db.users.insert_one(await new_user(email, "Administrator", "admin", password))
    return f"Admin {email} created."


async def seed(db, settings: Settings) -> str:
    if settings.is_production:
        return "Refused: demo data must never go into production."
    if await db.canteens.find_one({}):
        return "There are canteens already, so nothing was changed."
    await ensure_indexes(db)
    data = json.loads(SEED.read_text(encoding="utf-8"))
    for c in data["canteens"]:
        doc = storable(CanteenIn(**c).model_dump())  # same checks as the API
        await db.canteens.insert_one(
            {"_id": doc.pop("id"), **doc, "active": True, "created_at": utc_now()}
        )
    for i in data["menu_items"]:
        canteen_id = i.pop("canteen_id")
        doc = storable(MenuItemIn(**i).model_dump())
        await db.menu_items.insert_one(
            {
                "_id": f"item_{uuid4().hex}",
                "canteen_id": canteen_id,
                **doc,
                "archived": False,
                "created_at": utc_now(),
            }
        )
    people = [("admin@demo.example.com", "Demo Admin", "admin", None, None)]
    for c in data["canteens"]:
        people += [
            (
                f"manager.{c['id']}@demo.example.com",
                f"{c['name']} Manager",
                "manager",
                c["id"],
                None,
            ),
            (f"crew.{c['id']}@demo.example.com", f"{c['name']} Crew", "crew", c["id"], None),
        ]
    people.append(("student@demo.example.com", "Demo Student", "customer", None, "student"))
    for email, name, role, canteen_id, group in people:
        user = await new_user(email, name, role, DEMO_PASSWORD, canteen_id, group)
        await db.users.insert_one(user)
    await demo.history(db, settings)
    return f"Seeded. Sign in as any of these with {DEMO_PASSWORD}:\n" + "\n".join(
        f"  {p[2]:<9} {p[0]}" for p in people
    )


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("create-admin").add_argument("email")
    commands.add_parser("seed")
    commands.add_parser("ops-sync")
    ticket = commands.add_parser("incident", help="draft a ticket from Prometheus' firing alerts")
    ticket.add_argument("alerts_json", type=Path, help="saved output of Prometheus /api/v1/alerts")
    save = commands.add_parser("backup")
    save.add_argument("folder", type=Path)
    save.add_argument("--keep-days", type=int, default=14)
    check = commands.add_parser("backup-check")
    check.add_argument("file", type=Path)
    back = commands.add_parser("restore")
    back.add_argument("file", type=Path)
    back.add_argument("--into", required=True, help="name of a NEW, empty database")
    page = commands.add_parser("ops-dashboard", help="write a one-file HTML dashboard")
    page.add_argument("out", type=Path)
    page.add_argument("--days", type=int, default=30)
    report = commands.add_parser("ops-report")
    report.add_argument("name", choices=sorted(ops_reports.REPORTS))
    report.add_argument("--days", type=int, default=30)
    args = parser.parse_args()
    if args.command == "incident":  # needs no database, so it runs before connecting
        payload = json.loads(args.alerts_json.read_text())
        made = incident.triage(incident.parse_alerts(payload))
        print(incident.render(made) if made else "Nothing is firing.")
        return
    settings = Settings()
    client = connect(settings.mongo_url)
    db = client[settings.db_name]
    try:
        if args.command == "seed":
            print(await seed(db, settings))
        elif args.command == "backup":
            made = await backup_to(db, args.folder)
            gone = prune(args.folder, args.keep_days)
            print(f"wrote {made.name}; removed {len(gone)} old backup(s)")
        elif args.command == "backup-check":
            manifest, _ = read_backup(args.file)
            print(json.dumps({k: v["documents"] for k, v in manifest["collections"].items()}))
        elif args.command == "restore":
            done = await restore(client[args.into], args.file)
            print(f"restored into {args.into}: {done}")
        elif args.command == "ops-sync":
            engine = create_engine(settings.ops_database_url)
            create_tables(engine)
            copied = await copy_from_mongo(db, engine, settings.tz)
            print(f"{copied} finished orders copied to the operations database")
        elif args.command == "ops-dashboard":
            engine = create_engine(settings.ops_database_url)
            today = datetime.now(settings.tz).date()
            html = ops_dashboard.build(engine, today - timedelta(days=args.days), today)
            args.out.write_text(html, encoding="utf-8")
            print(f"wrote {args.out}")
        elif args.command == "ops-report":
            engine = create_engine(settings.ops_database_url)
            today = datetime.now(settings.tz).date()
            for row in ops_reports.run(args.name, engine, today - timedelta(days=args.days), today):
                print(json.dumps(row, default=str))
        else:
            # Asked, not an argument: arguments stay in the terminal history.
            print(await create_admin(db, args.email, getpass.getpass("Password: ")))
    except ValidationError as e:
        sys.exit("; ".join(x["msg"] for x in e.errors()))
    finally:
        await client.close()


if __name__ == "__main__":
    asyncio.run(main())
