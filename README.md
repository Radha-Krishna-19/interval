# Interval

**Order and pay for canteen food from your phone, see the real queue, and collect with a code instead of standing in line.** For any organisation's canteens (colleges, offices, hospitals); the first installation is Amrita Vishwa Vidyapeetham, Coimbatore.

<p>
  <img src="docs/demo.gif" width="300" alt="Adding a dish, paying in test mode, the token turning yellow when food is ready, and the pickup code" />
</p>

![The opening page](docs/landing.png)

> Not deployed yet. Payments run in **test mode only**: no real money moves. It runs locally with one command per part, or as one Docker image. The demo data (prices, past orders) is made up.

## Why it exists

A 20-minute break (or a 30-minute lunch shift), one canteen, three hundred people. The first version (Campus Bites) let students book a pickup time. In practice everyone booked the bell time, the kitchen could not cook 80 orders in ten minutes, and people paid at the counter anyway, so nothing was faster. Interval keeps what worked and replaces what didn't:

| What failed | What Interval does instead |
|---|---|
| Everyone books the same pickup slot | No slots. Orders join a first-come queue and get an honest **range** ("ready in 8–12 min") from the cooking still ahead, how many orders the kitchen cooks at once, and **how long each dish really took lately**. The range width comes from how wrong past promises were, the ticket warns early if the kitchen falls behind, and managers see how often food was ready inside its range |
| The kitchen drowns at the bell | **Overload guard:** past the manager's wait limit (default 25 min), new orders are refused with the current wait, so nobody pays for food they can't eat in their break |
| Food cooked for people who never come | **Pay in the app first.** The kitchen only sees paid orders. Not collected 30 min after ready: no refund, and students are told before paying |
| Queues at the counter to pay | Paid already. The crew only checks a 6-digit code |
| Cancelling meant arguing for money back | Cancel before cooking, or the canteen cancels: refunded in full, automatically, exactly once |

## What it proves

| | Measured by |
|---|---|
| The last dosa is sold once, and the kitchen limit is never passed, under simultaneous requests | tests against a real MongoDB replica set |
| A browser can't fake "paid": only a valid gateway signature (or a signed webhook) moves an order | `tests/test_payments.py` |
| A refund is sent exactly once, even with double taps, retries and a gateway that fails | claim + lease, tested with a failing fake gateway |
| 320 server tests, 26 website tests, 10 full browser journeys | `pytest`, `vitest`, Playwright, all in CI |
| 43 protections are broken on purpose, one at a time, and a test must fail for each | `backend/scripts/mutate.py` |
| No WCAG violations found by axe on the student, kitchen, manager and public screens it visits, light and dark | `frontend/e2e/story.spec.js` |
| A reply lost on the network never orders twice | a browser test drops the reply on purpose |

## What it does

- **Students:** menu with a diet filter and the live queue ("2 orders ahead, about 4 min"), pay in the app, a printed-token ticket with an honest ready time and a *running late* flag, pickup code, refunds, order again, ratings, spending against a monthly budget.
- **Savings for both sides:** combos and last plates (cheaper near closing, so less is thrown away), "often ordered together" from real orders. Ideas respect diet and budget and stop once you already have the good deal.
- **Kitchen:** a dark, high-contrast board for a tablet, due times and lateness, the wait students are being promised, undo, code keypad, "what to cook next", stock and counter sales, pause.
- **Managers:** menu (with a free-text note such as "Contains peanuts"), opening hours, kitchen pace, crew, sales with refunds and no-shows shown apart, CSV, combo ideas, tomorrow's stock forecast.
- **Admins:** every canteen, staff and roles. **TV screen:** token numbers only.

![The kitchen board](docs/kitchen.png)

## How it works

```mermaid
flowchart LR
  subgraph Browser
    S[Student phone] & K[Kitchen tablet] & M[Manager desktop]
  end
  S & K & M -- "HTTPS, httpOnly cookies" --> G[Guard: origin, size, headers]
  P[Payment gateway] -- "signed webhook" --> G
  G --> R[FastAPI routes + Pydantic]
  R --> V[Services: the rules]
  V --> D[(MongoDB, transactions)]
  V -- "create order, refund" --> P
  V -- "only which order changed" --> W[Socket.IO]
  W --> S & K
```

- **One copy per organisation.** Its name, time zone, who may join (email domains) and its canteens are settings, so a hospital or an office runs its own copy with no code changes.
- **One address for website and API.** No CORS at all, strict same-site cookies, and one thing to deploy.
- **Counters, not "read then subtract".** Stock is taken with one conditional update, inside one transaction with the order.
- **The overload guard can't be raced.** Every checkout at a canteen writes one shared document first, so two "last" orders conflict and one is retried after seeing the other.
- **No network call inside a transaction.** Orders and the payment are committed first; the gateway is asked afterwards, and if it is down the food is released at once.
- **The browser never sends a price or a time.** It may send the total the person saw, which can only *stop* an order whose price just changed.
- **Live messages carry no contents.** They say which order changed; the app then asks the API, where the permission rules are.
- **Pairings are plain statistics** (support, confidence, lift) on the canteen's own collected orders. Pairs seen fewer than 5 times are ignored.

Rules and security decisions: [SPEC.md](SPEC.md).

## Tech

Python 3.11, FastAPI, Pydantic, PyMongo async, MongoDB 8, python-socketio, PyJWT, bcrypt, httpx. React 19, React Router, Vite, plain CSS, no animation or component library. pytest, Vitest, Playwright, axe, GitHub Actions, Docker. Razorpay (test keys only) or the built-in test gateway.

## Run it

Needs Python 3.11+, Node 22+ and MongoDB 8 (`mongod` on PATH, or at `backend/.tools/mongod.exe`).

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r backend\requirements-dev.txt
copy backend\.env.example backend\.env
```

In `backend\.env` set a `SECRET_KEY` (the file says how), `EMAIL_DOMAINS=demo.example.com=student`, `WEB_DIR=../frontend/dist` and `WEB_ORIGINS=http://localhost:8000`. `PAYMENTS=test` needs no keys.

```powershell
cd frontend
npm ci
npm run build
```

```powershell
cd backend
python scripts/local_db.py                  # leave running, use another terminal below
python -m app.cli seed                      # prints the demo accounts
uvicorn app.main:create --factory
```

Open http://localhost:8000. For a real installation skip `seed` and run `python -m app.cli create-admin you@college.edu`.

Tests:

```powershell
cd backend;  pytest;  ruff check .;  python -m scripts.smoke;  python scripts/mutate.py
cd frontend; npm test; npm run lint; npm run build; npm run e2e
```

Docker: `docker build -t interval .`, then run it with the variables from `backend/.env.example`.

## Folders

```
backend/app/core       settings, security, counters, middleware, roles
backend/app/services   the rules: checkout, queue, payments, gateway, orders, sessions, deals, insights
backend/app/routers    HTTP in, HTTP out
frontend/src/lib       cart, login, live updates, time, motion
frontend/src/ui        dishes, token, pay, buttons, sheets
frontend/src/pages     one file per screen
```

## Limits

- Test mode only. Real money needs the canteen's own Razorpay account (business KYC).
- One server process: rate limits and live connections live in its memory.
- Notifications need the app to be open in a tab.
- The ready range learns only from crew taps (start cooking, ready). A crew that taps late teaches it late times; taps over 2 hours are ignored.
- Pairings and forecasts need a few weeks of real orders; they say so instead of guessing.

## Credits

Interval grew out of [Campus Bites](https://github.com/Radha-Krishna-19/Campus-Bites), a three-person college project. The canteens and dishes come from it. The typeface is [Anek Latin](https://github.com/EkType/Anek) (OFL), included in `frontend/src/fonts`.
