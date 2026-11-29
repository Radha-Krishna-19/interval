# Interval

**Canteen pre-ordering that fits food into the break between classes.** Save your free gaps, order during class, and collect with a code instead of queueing.

<p>
  <img src="docs/demo.gif" width="300" alt="Adding a dosa, spinning to a pickup time, the ticket turning yellow when food is ready, and the pickup code" />
</p>

![The opening page: two classes slide apart and food appears in the gap](docs/landing.png)

> Not deployed yet. It runs locally with one command per part, or as one Docker image. The demo data (canteens, prices, past orders) is made up.

## What it proves

| | Measured by |
|---|---|
| The last dosa is sold once, and a pickup time never overfills, under simultaneous requests | tests against a real MongoDB replica set |
| 297 server tests, 29 website tests, 10 full browser journeys | `pytest`, `vitest`, Playwright, all in CI |
| 33 protections are broken on purpose, one at a time, and a test must fail for each | `backend/scripts/mutate.py` |
| No WCAG violations found by axe on the student, kitchen, manager and public screens it visits, light and dark | `frontend/e2e/story.spec.js` |
| A reply lost on the network never orders twice | a browser test drops the reply on purpose |

## What it does

- **Students:** menu with diet and allergy rules, a pickup-time wheel that starts inside your own break, live ticket, pickup code, order again, ratings, monthly budget, weekly protein.
- **Savings for both sides:** combos, last plates (cheaper near closing, so less is thrown away), "often ordered together" and better swaps. Ideas respect allergies, diet and budget, can be switched off, and stop once you already have the good deal.
- **Kitchen:** a live ticket board for a tablet, undo, code keypad, "what to cook next", stock and counter sales, pause.
- **Managers:** menu, hours, crew, sales with CSV, combo ideas, tomorrow's stock forecast.
- **Admins:** every canteen, staff and roles. **TV screen:** token numbers only.

![The kitchen board](docs/kitchen.png)

## How it works

```mermaid
flowchart LR
  subgraph Browser
    S[Student phone] & K[Kitchen tablet] & M[Manager desktop]
  end
  S & K & M -- "HTTPS, httpOnly cookies" --> G[Guard: origin, size, headers]
  G --> R[FastAPI routes + Pydantic]
  R --> V[Services: the rules]
  V --> D[(MongoDB, transactions)]
  V -- "only which order changed" --> W[Socket.IO]
  W --> S & K
  V -. "optional, off by default" .-> A[Meal helper model]
```

- **One address for website and API.** No CORS at all, strict same-site cookies, and one thing to deploy.
- **Counters, not "read then subtract".** Stock and pickup places are taken with one conditional update, inside one transaction with the order.
- **The browser never sends a price.** It may send the total the person saw, which can only *stop* an order whose price just changed.
- **Live messages carry no contents.** They say which order changed; the app then asks the API, where the permission rules are.
- **Pairings are plain statistics** (support, confidence, lift) on the canteen's own collected orders. Pairs seen fewer than 5 times are ignored.
- **The optional model is not trusted.** It sees only dishes the person can eat and buy, answers with numbers from that list, gets no identity, and falls back to fixed rules.

Rules and security decisions: [SPEC.md](SPEC.md).

## Tech

Python 3.11, FastAPI, Pydantic, PyMongo async, MongoDB 8, python-socketio, PyJWT, bcrypt. React 19, React Router, Vite, plain CSS, no animation or component library. pytest, Vitest, Playwright, axe, GitHub Actions, Docker.

## Run it

Needs Python 3.11+, Node 22+ and MongoDB 8 (`mongod` on PATH, or at `backend/.tools/mongod.exe`).

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r backend\requirements-dev.txt
copy backend\.env.example backend\.env
```

In `backend\.env` set a `SECRET_KEY` (the file says how), `EMAIL_DOMAINS=demo.example.com=student`, `WEB_DIR=../frontend/dist` and `WEB_ORIGINS=http://localhost:8000`.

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
cd backend;  pytest;  ruff check .;  python -m scripts.smoke
cd frontend; npm test; npm run lint; npm run build; npm run e2e
```

Docker: `docker build -t interval .`, then run it with the variables from `backend/.env.example`.

## Folders

```
backend/app/core       settings, security, counters, middleware, roles
backend/app/services   the rules: checkout, orders, sessions, deals, insights, ai
backend/app/routers    HTTP in, HTTP out
frontend/src/lib       cart, login, live updates, time, motion
frontend/src/ui        dishes, ticket, pickup wheel, buttons, sheets
frontend/src/pages     one file per screen
```

## Limits

- Pay at the counter only. No online payment.
- One server process: rate limits and live connections live in its memory.
- Notifications need the app to be open in a tab.
- Pairings and forecasts need a few weeks of real orders; they say so instead of guessing.
- Fixed-rule meal tips are general, not medical advice.

## Credits

Interval grew out of [Campus Bites](https://github.com/Radha-Krishna-19/Campus-Bites), a three-person college project. The canteens, dishes and meal-tip rules come from it. The typeface is [Anek Latin](https://github.com/EkType/Anek) (OFL), included in `frontend/src/fonts`.
