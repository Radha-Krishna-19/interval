# Interval

Pre-order from your organisation's canteens, skip the queue, collect with a code.
It started at Amrita Vishwa Vidyapeetham with the **Sopanam**, **MBA** and **Samudra**
canteens, and is built so any college or office can run its own copy.

> **Status.** The server is built and tested. The screens are being built on top of it.
> Nothing is deployed yet.

Interval grew out of [Campus Bites](https://github.com/Radha-Krishna-19/Campus-Bites), a
three-person college project. The server here is a rewrite; the canteens, dishes and the
meal-tip rules come from that project.

## The backend

FastAPI, MongoDB (transactions), Socket.IO. What it guarantees, each with tests against a real database:

| Promise | How |
|---|---|
| The last dosa is sold once, a slot never overfills | one atomic "take N if N are left" counter |
| A double-tap never orders twice | idempotency key + unique index + transaction |
| Nobody sets their own price | the request can't contain one |
| Crew can't touch another canteen | checked on the server, answered with 404 |
| Signing out works at once, even for a copied token | the session is checked on every request |
| A pickup code can't be guessed | 5 attempts, claimed before they are compared |

`backend/scripts/mutate.py` breaks 23 protections one by one and checks that a test fails each time.
Rules and security decisions: [SPEC.md](SPEC.md).

```
backend/app/
  core/       settings, database, security, counters, middleware, roles
  services/   the rules: accounts, sessions, catalog, checkout, orders, reports, realtime
  routers/    HTTP in, HTTP out
  schemas.py  every request body
```

## Run the backend

Python 3.11+ and MongoDB 8 as a replica set. `scripts/local_db.py` starts one if `mongod` is
installed or placed in `backend/.tools/`.

```powershell
cd backend
python -m venv ..\.venv
..\.venv\Scripts\activate
pip install -r requirements-dev.txt
copy .env.example .env        # then fill in SECRET_KEY
python scripts/local_db.py    # in its own terminal
python -m app.cli seed        # demo canteens and accounts (never in production)
uvicorn app.main:create --factory --reload
```

API docs: http://127.0.0.1:8000/api/docs (development only).
A real installation starts with `python -m app.cli create-admin you@college.edu`.

```powershell
pytest                        # tests (start their own database)
ruff check .                  # lint
python -m scripts.smoke       # the real server, one real order, start to finish
```
