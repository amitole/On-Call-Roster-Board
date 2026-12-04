[![CI](https://github.com/amitole/On-Call-Roster-Board/actions/workflows/ci.yml/badge.svg)](https://github.com/amitole/On-Call-Roster-Board/actions/workflows/ci.yml)

# On-Call Roster Board

A small full-stack app for managing team on-call shifts: team members with contact details, a paginated list of shifts, a card showing who is on call today, add / edit / delete for shifts, and adding / editing / removing team members (admins only).

Stack: React + TypeScript (Vite, TanStack Query) · Node.js + Express 5 + TypeScript · PostgreSQL 16 (`pg`, plain SQL) · Docker Compose · GitHub Actions.

## Quick start

Requirements: Docker with Docker Compose. Nothing else (no Node, no local Postgres).

```bash
git clone https://github.com/amitole/On-Call-Roster-Board.git oncall-roster
cd oncall-roster
cp .env.example .env
docker compose up --build
```

Open **http://localhost:8080** once the `client` container has started (the server waits for the database, runs the schema and the seed, then the client starts).

Demo accounts (password for both: `Passw0rd!`):

| Email | Role | Can do |
|---|---|---|
| `admin@oncall.dev` | admin | view everything, add / edit / delete shifts, add / edit / remove team members |
| `member@oncall.dev` | member | view only |

Ports used on the host: `8080` (app) and `5433` (Postgres, bound to `127.0.0.1` only and used for local dev and tests; mapped to 5433 so it does not clash with a local Postgres on 5432). If either is taken, set `APP_PORT` / `DB_PORT` in `.env` (e.g. `APP_PORT=8081`); if you change `DB_PORT`, change the port in `DATABASE_URL` / `TEST_DATABASE_URL` too.

To start over with a fresh database: `docker compose down -v`, then `docker compose up --build` again.

## What you should see

- **On call today**: a card with whoever covers today (two people on the day the demo data was seeded, as consecutive demo shifts overlap by a day). The seed only fills an empty database and never changes an existing roster, so on a volume seeded days ago today may show as uncovered; `docker compose down -v` starts fresh.
- **Shifts**: a paginated table (25 seeded shifts, past and future). Rows that include today are highlighted. Current and upcoming shifts come first, then past ones.
- **Team members**: a paginated table with title, email, phone and each member's next on-call date. Click a member's name to see all of their shifts in the shifts table (*Show all shifts* clears it). Admins see *Add member* (with role and an initial password the admin passes on), *Edit* (pencil icon: contact details and role; an admin can't change their own role) and *Remove* (trash icon) on every row except their own.
- **Uncovered days warning (admins)**: removing a member also deletes their shifts. If that leaves a day between today and the last scheduled shift with nobody on call, a warning above the board lists those days; it disappears once they're covered. Try removing someone with an upcoming shift.
- **Overlap is rejected**: as admin, click *Add shift*, pick one of the people in the "On call today" card and today's date. The form shows the server's 409 error: *This member already has a shift overlapping these dates*. A different member on the same dates is accepted.
- As `member@oncall.dev` the board is read-only: no *Add shift*, *Edit* or *Delete* buttons (and the API returns 403 if called directly). Members also get a **My shifts** section with only their own shifts, above *All shifts*.

## Design decisions

The assignment leaves several decisions open. These are the ones I made and why.

| Decision | Why |
|---|---|
| A shift is a range of whole days (`start_date`..`end_date`, inclusive, `DATE` columns) | On-call rotations are planned by day. No hours means no time-zone math per shift. |
| Overlap is blocked by a Postgres `EXCLUDE USING gist (member_id WITH =, daterange(start_date, end_date, '[]') WITH &&)` constraint | The database rejects the overlap atomically, so it holds under concurrent requests (a check-then-insert in code has a race). The API maps error `23P01` to 409. There is a test with two parallel requests. |
| PostgreSQL with `pg` and plain parameterized SQL, no ORM | The data is relational and small (2 tables). Prisma can't express `EXCLUDE`, so an ORM would mean ORM plus hand-written SQL anyway. Plain SQL keeps every query visible. |
| One `members` table for both team members and login, with `role` (`admin` / `member`) separate from `title` (job title) | There is no separate user concept in the assignment. `title` is what the board shows, `role` is authorization; mixing them would be confusing. |
| JWT (HS256, 8h) in an `httpOnly`, `sameSite=lax` cookie | JS in the page can't read the token, and there is no session store to share between instances. The token carries only the member id: every request re-reads the role from the DB (one primary-key lookup) so role changes and removals apply at once. Honest trade-off: since that lookup happens anyway, a server-side sessions table would cost the same and also give real logout; I kept JWT as the simpler setup for this scope. `secure` is controlled by `COOKIE_SECURE` (`false` in `.env.example` so login works over `http://localhost`). |
| Same origin for UI and API, no CORS | nginx serves the client and proxies `/api` and `/health` to the server; in development the Vite dev server proxies the same paths. No CORS config, and cookies just work. With `sameSite=lax`, a cross-site `fetch`/POST does not carry the cookie, and a cross-site HTML form can't send a JSON body, so no extra CSRF middleware. |
| "Today" is computed in SQL as `(now() AT TIME ZONE $APP_TIMEZONE)::date` (default `Asia/Jerusalem`) | "Today" doesn't depend on the container's clock zone or the viewer's browser. The API returns an `isToday` flag and the client highlights by it. |
| TanStack Query for all server state; the logged-in user is the `['me']` query; local `useState` for UI state | Caching, refetch after mutations and loading/error states without writing them by hand. No Redux / Zustand / auth Context needed. |
| `LIMIT`/`OFFSET` pagination, `pageSize` default 10, max 100 | Simple and correct at this size. The sort always ends with `id`, so pages are deterministic. The cap stops anyone from fetching the whole table. |
| `schema.sql` (idempotent, `IF NOT EXISTS`) run on server start, instead of a migrations tool | A handful of objects (2 tables, an extension, an index) don't justify a migrations framework. See limitations. |
| Express 5 | Rejected promises from async handlers reach the error middleware without wrappers, so DB errors (409 etc.) are mapped consistently. |
| One error shape: `{ "error": { "code", "message", "details?" } }` | One central handler maps zod errors (400), Postgres constraint errors and exclusion-check deadlocks (409 / 400), bad JSON (400), oversized body (413, also from nginx at 1 MB), 401 / 403 / 404, an unreachable database (503), and everything else to 500 without leaking a stack trace. |

Other security details: passwords hashed with `bcryptjs`; the same error message (and the same bcrypt cost, using a dummy hash) for unknown email and wrong password; login rate limit (10 attempts / 15 min per IP, with `trust proxy` so the limit is per client and not per nginx); `helmet`; 10 KB JSON body limit; all input (bodies, query, params) validated with `zod`, including real calendar dates (`2026-02-30` is rejected); environment variables validated at startup (the server refuses to start with a `JWT_SECRET` under 32 characters or an invalid `APP_TIMEZONE`). There is no shared demo `JWT_SECRET`: `.env.example` leaves it empty, and the server then generates a random one per start (logged as a warning), so nobody can forge tokens with a value published in the repo. The cost is that sessions end when the server restarts; set your own `JWT_SECRET` (`openssl rand -hex 32`) to keep them, or to run several instances. `/health` runs `SELECT 1` and returns 503 if the database is down. The server shuts down gracefully on `SIGTERM`.

## Assumptions

- **A conflict means the same member with overlapping dates.** Two different people on the same days is allowed (primary + backup; the assignment says "the person (or people)").
- **Past shifts can be created and edited**, to correct history.
- **Shift dates must be between 2000 and 2099, and a shift is at most 31 days.** This catches typos like `2062` for `2026`, which would otherwise block that member far in the future and show up as their next on-call date.
- **Members are view-only**; only admins write shifts. The UI hides the buttons, and the API enforces it with 403.
- **Admins manage the team.** There is no self sign-up: an admin adds a member with an initial password and hands it over. An admin can't remove themselves or change their own role, and role changes and removals run one at a time under a database lock that refuses to leave the team without an admin (two admins demoting each other at the same moment can't both succeed), so there is always at least one admin. Removing a member deletes their shifts (the alternative, blocking the removal, was rejected in favour of the uncovered-days warning).
- **"Uncovered" means a day from today up to the last scheduled shift** (capped at a year ahead) with no shift. Days after the last shift aren't reported, otherwise the warning would never go away.
- **One time zone for the whole team** (`APP_TIMEZONE`), not per user.
- **Demo data is only inserted when `SEED_ON_START=true`**, which only `docker-compose.yml` sets. Members and shifts are inserted only if the `members` table is empty, so restarts don't duplicate data.

## Known limitations / what I'd do at scale

- **Logout doesn't revoke the token.** Every request re-reads the member's role from the DB (one primary-key lookup), so a removed member loses access and a demoted admin loses write access immediately. But logout only clears the cookie: a copied token still works until it expires (8h). Fix: since every request already reads the DB, move to a sessions table (revoke = delete the row).
- **No password change.** Admins set the initial password; there is no change-password or reset flow yet (the next step would be forcing a change on first login).
- **Rate limiting is in memory, per instance.** With several instances, use a shared store (Redis).
- **`schema.sql` instead of migrations.** Fine for a fixed schema; a growing project needs a migrations tool (e.g. node-pg-migrate) with versioned, reversible changes.
- **Indexes.** "Who covers day X" (today card, uncovered days) uses a GiST index on `daterange(start_date, end_date)`, and the overlap constraint has its own index on `(member_id, daterange)`. The full shifts list orders by expressions on today's date (upcoming first, then past), which no index can serve, so Postgres sorts every row per page, plus a separate `count(*)`. At large volume: split it into two queries, upcoming (`end_date >= today ORDER BY start_date`) and past (`end_date < today ORDER BY start_date DESC`), each backed by a btree on `start_date` (shifts are at most 31 days, so `start_date >= today - 30` bounds the upcoming scan), with keyset instead of OFFSET pagination.
- **OFFSET pagination** gets slower on deep pages of large tables. At scale: keyset (cursor) pagination on the sort columns.
- **Migrate and seed run on server startup.** Both take a Postgres advisory lock, so several replicas starting together on a fresh database don't race. At scale they should still be a separate deploy step (a one-off job), not something every instance does on boot.
- No component or end-to-end UI tests: the client has unit tests for the API wrapper and date formatting, and the server, where the risk is, has the integration tests.

## Local development without Docker

You need Node 24 and a Postgres. The simplest is to run only the database in Docker:

```bash
cp .env.example .env          # if you haven't already
docker compose up -d --wait db   # Postgres on localhost:5433, waits until healthy

cd server
npm ci
SEED_ON_START=true npm run dev   # http://localhost:3000, runs schema + seed, then watches

# in another terminal
cd client
npm ci
npm run dev                   # http://localhost:5173, proxies /api and /health to :3000
```

The server reads `../.env` (the root `.env`). `DATABASE_URL` there points to `localhost:5433`; Compose overrides it for the containerized server.

## Running tests

Server integration tests (vitest + supertest) run against a real Postgres, in a separate `oncall_test` database that is created automatically, so they don't touch the demo data.

```bash
cp .env.example .env          # if you haven't already
docker compose up -d --wait db
cd server && npm ci && npm test
```

They cover login (success, failure, rate limit), 401 / 403 (including a removed member and a demoted admin losing access immediately), date validation and bounds, overlap → 409 (including two concurrent requests), "today", pagination, adding, editing and removing members, filtering shifts by member, uncovered days, "my shifts", the seed, and `/health`.

Client unit tests (vitest, no database needed) cover the API wrapper (JSON body, 204, mapping the error shape to `ApiError`) and date formatting:

```bash
cd client && npm ci && npm test
```

Lint, typecheck and build (also what CI runs, in both `server/` and `client/`): `npm run lint`, `npm run typecheck`, `npm run build`. CI also builds the Docker images, starts the full stack with `docker compose up --wait` and checks `/health` through nginx.

## API overview

All routes are under `/api` except `/health`. Dates are `YYYY-MM-DD` strings. Paginated responses look like `{ items, page, pageSize, total }`.

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/health` | public | `{status:"ok", db:"ok"}`, or 503 if the database is unreachable |
| POST | `/api/auth/login` | public, rate-limited | `{email, password}` → user, sets the `token` cookie |
| POST | `/api/auth/logout` | public | clears the cookie, 204 |
| GET | `/api/auth/me` | logged in | `{id, name, email, role}` |
| GET | `/api/shifts/today` | logged in | shifts that include today, with member details |
| GET | `/api/shifts?page=&pageSize=&memberId=` | logged in | all shifts (or one member's, with `memberId`) with member details and `isToday`; current/upcoming first, then past |
| GET | `/api/shifts/mine?page=&pageSize=` | logged in | the caller's own shifts, same order and shape |
| POST | `/api/shifts` | admin | `{memberId, startDate, endDate, note?}` → 201; 409 on overlap |
| PUT | `/api/shifts/:id` | admin | same body (the member can change too); 404 / 409 |
| DELETE | `/api/shifts/:id` | admin | 204; 404 if missing |
| GET | `/api/members?page=&pageSize=` | logged in | members (no password hash) with `nextOnCall` |
| GET | `/api/members/options` | logged in | `[{id, name}]` for the shift form's select |
| POST | `/api/members` | admin | `{name, email, phone?, title, role, password}` → 201; 409 `EMAIL_TAKEN` |
| PUT | `/api/members/:id` | admin | same body without `password` → 200; 409 `EMAIL_TAKEN`; 400 `CANNOT_CHANGE_OWN_ROLE`; 409 `LAST_ADMIN`; 404 |
| DELETE | `/api/members/:id` | admin | 204, also deletes their shifts; 400 `CANNOT_REMOVE_SELF`; 409 `LAST_ADMIN`; 404 |
| GET | `/api/shifts/gaps` | logged in | `[{startDate, endDate}]` ranges from today to the last shift with nobody on call |

## Project layout

```
.
├── docker-compose.yml        db (Postgres 16) + server + client (nginx)
├── .env.example
├── .github/workflows/ci.yml  lint, typecheck, tests and build for server and client, plus a docker compose smoke test
├── server/                   Express 5 + TypeScript
│   ├── Dockerfile
│   ├── src/
│   │   ├── index.ts          startup: migrate, optional seed, listen, graceful shutdown
│   │   ├── app.ts            wires middleware and routes, /health
│   │   ├── env.ts            environment validation (zod)
│   │   ├── validation.ts     shared zod schemas, pagination
│   │   ├── routes/           one file per resource: validate, run SQL, respond
│   │   │   ├── auth.ts         login (rate limited) / logout / me
│   │   │   ├── shifts.ts       shifts CRUD, today, gaps, mine
│   │   │   └── members.ts      members CRUD, last-admin guard
│   │   ├── middleware/
│   │   │   ├── auth.ts         requireAuth (re-reads role from DB), requireAdmin
│   │   │   └── errors.ts       HttpError + central error handler
│   │   └── db/
│   │       ├── pool.ts         pg pool, migrate(), "today" SQL
│   │       ├── schema.sql      tables, EXCLUDE constraint, date-range index
│   │       └── seed.ts         demo data (only into an empty database)
│   └── test/                 integration tests (vitest + supertest)
└── client/                   Vite + React + TypeScript
    ├── Dockerfile
    ├── nginx.conf            serves the build, proxies /api and /health
    └── src/
        ├── main.tsx          QueryClient: global refresh after writes, 401/403 handling
        ├── api.ts            typed fetch client + types (api.test.ts: its unit tests)
        ├── App.tsx           routes and auth guard (redirects to /login only on 401)
        ├── LoginPage.tsx
        ├── BoardPage.tsx
        ├── GapsWarning.tsx     admin warning: days with nobody on call
        ├── TodayCard.tsx
        ├── ShiftsTable.tsx     all shifts, or "my shifts" for members
        ├── ShiftForm.tsx
        ├── MembersTable.tsx    members; add / edit / remove for admins
        ├── MemberForm.tsx
        ├── Icons.tsx         inline SVG edit / delete icons
        └── Pagination.tsx
```

## How I used AI

I designed the solution and made the decisions (the data model, the overlap check as a database constraint, the cookie-based auth model, the state management approach and the same-origin proxy) in a planning conversation with Claude, where I also used it to challenge the design. The implementation was then done task by task by Claude agents, writing tests first, and each task was checked by a separate review agent. I reviewed all of the code and can explain every part of it.
