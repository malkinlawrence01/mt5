# MT5 Demo Simulator — Backend Deployment Guide

This document explains how to deploy the MT5 Demo Simulator backend on Render
with Supabase PostgreSQL, and connect it to the existing Vercel frontend.

## Architecture

```
Frontend (Vercel) ── HTTPS ──> Backend (Render) ── PostgreSQL (Supabase)
                              └── WebSocket (wss://) ──> Backend (Render)
```

The backend is a single Express + `ws` Node.js service. HTTP and WebSocket
share the same port (`$PORT` assigned by Render). The WebSocket path is `/ws`.

## Repository Structure

```
packages/backend/   Express API, WebSocket server, trading engine
packages/db/        Database abstraction (SQLite + PostgreSQL adapters)
packages/shared/    Shared TypeScript types and constants
apps/web/           React + Vite frontend (deployed separately on Vercel)
```

## Database Adapters

| Driver | Package | Use Case |
|--------|---------|----------|
| `sqlite` | `sql.js` | Local development only. Data stored in `./data/mt5-demo.sqlite`. **Not persistent on Render.** |
| `postgres` | `pg` | Production on Render. Connects to Supabase PostgreSQL via `DATABASE_URL`. |

**SQLite is the default** (`DB_DRIVER=sqlite`). It works out of the box with no external credentials.

**PostgreSQL is required for Render deployment** because Render's filesystem is ephemeral — SQLite data would be lost on every redeploy.

## Supabase PostgreSQL Setup

1. Create a project at [supabase.com](https://supabase.com).
2. Go to **Settings → Database** to find your connection string.
3. Copy the connection string (looks like:
   `postgresql://postgres.<ref>.<region>.supabase.co:5432/postgres`).
4. Enable Row Level Security (RLS) on Supabase as defense in depth. The backend
   already enforces user/account ownership at the application layer.

## Environment Variables

### Render (Backend)

| Variable | Required | Example | Description |
|----------|----------|---------|-------------|
| `DB_DRIVER` | Yes | `postgres` | Set to `postgres` for production |
| `DATABASE_URL` | Yes | `postgresql://...` | Supabase connection string |
| `JWT_SECRET` | Yes | `<strong-random>` | Access token signing secret |
| `JWT_REFRESH_SECRET` | Yes | `<strong-random>` | Refresh token signing secret |
| `ADMIN_EMAIL` | No | `admin@mt5demo.local` | Seed admin email |
| `ADMIN_PASSWORD` | No | `<strong-password>` | Seed admin password |
| `DEMO_EMAIL` | No | `trader@mt5demo.local` | Seed demo user email |
| `DEMO_PASSWORD` | No | `<strong-password>` | Seed demo user password |
| `PORT` | No (Render sets `$PORT`) | `4000` | HTTP/WebSocket port |
| `NODE_ENV` | No | `production` | Enables JWT fallback warnings |

**Security:** `JWT_SECRET` and `JWT_REFRESH_SECRET` must be strong random values in production. The backend warns and continues if the development fallback is detected, but you must set real secrets.

### Vercel (Frontend)

| Variable | Required | Example | Description |
|----------|----------|---------|-------------|
| `VITE_API_BASE` | Yes | `https://mt5-backend-kyyq.onrender.com` | Backend HTTP base URL (no trailing slash and no `/api` suffix) |
| `VITE_WS_URL` | No | `wss://mt5-backend-kyyq.onrender.com/ws` | WebSocket URL (auto-derived from `VITE_API_BASE` if omitted) |

## Render Configuration

Create a **Web Service** on Render with these settings:

| Setting | Value |
|---------|-------|
| Runtime | Node |
| Root directory | `/` (monorepo root) or `packages/backend` if deploying standalone |
| Build command | `pnpm install --frozen-lockfile && pnpm --filter @mt5/shared build && pnpm --filter @mt5/db build && pnpm --filter @mt5/backend build` |
| Start command | `node packages/backend/dist/index.js` |
| Port | `$PORT` (auto-assigned by Render) |
| Health check path | `/health` |

### Monorepo Consideration

The backend depends on `@mt5/shared` and `@mt5/db` as workspace dependencies (`workspace:*`). If deploying `packages/backend` as a standalone Render service, you must either:

1. Deploy the entire monorepo (root directory = `/`), or
2. Publish `@mt5/shared` and `@mt5/db` to npm and install them as regular dependencies in `packages/backend`.

Option 1 (deploy entire monorepo) is simpler. The build command above works from the root.

## Migrations

The backend runs migrations automatically on startup via `db.runMigrations()`. All 13 migration SQL files are compatible with both SQLite and PostgreSQL. The PostgreSQL adapter also widens legacy timestamp columns to BIGINT because the application stores Unix milliseconds, which do not fit PostgreSQL's 32-bit INTEGER. No manual migration step is required.

Migration files:
- `001_create_users.sql` — users (auth identities)
- `002_create_profiles.sql` — user profiles
- `003_create_demo_accounts.sql` — demo trading accounts
- `004_create_instruments.sql` — tradeable instruments
- `005_create_market_providers.sql` — external feed providers
- `006_create_market_quotes.sql` — latest tick quotes
- `007_create_candles.sql` — historical OHLC candles
- `008_create_orders.sql` — orders (with idempotency key)
- `009_create_positions.sql` — open/closed positions
- `010_create_deals.sql` — executed trade history
- `011_create_account_ledger.sql` — balance mutations
- `012_create_trade_history.sql` — trade reporting snapshots
- `013_create_settings_notifications_audit.sql` — settings, notifications, audit logs

## Seed Data

On first startup, the backend seeds:
- 9 default instruments (EURUSD, GBPUSD, USDJPY, XAUUSD, SP500, NAS100, BTCUSD, ETHUSD, SYNTH_VOL75)
- Admin user (`ADMIN_EMAIL` / `ADMIN_PASSWORD`)
- Demo user (`DEMO_EMAIL` / `DEMO_PASSWORD`) with a demo account ($10,000 starting balance)

Seeding is idempotent — existing users and accounts are not recreated on restart.

## Local Development

### With SQLite (default, no external services)

```bash
cd /workspace/app
cp .env.example .env   # .env already exists with defaults
pnpm --filter backend dev
# or
cd packages/backend && npx tsx watch src/index.ts
```

Backend: `http://localhost:4000`  
WebSocket: `ws://localhost:4000/ws`

### With PostgreSQL (Supabase)

```bash
cd /workspace/app
export DB_DRIVER=postgres
export DATABASE_URL="postgresql://user:pass@host:5432/db"
export JWT_SECRET="your-secret"
export JWT_REFRESH_SECRET="your-refresh-secret"
cd packages/backend && npx tsx watch src/index.ts
```

## Production Build

```bash
cd /workspace/app/packages/backend
pnpm install
npx tsc
```

Output: `dist/index.js` (and supporting modules)

Start:
```bash
node dist/index.js
```

## Backend API Endpoints

### Auth
- `POST /auth/register` — Register
- `POST /auth/login` — Login (returns JWT access + refresh tokens)
- `POST /auth/refresh` — Refresh access token
- `GET /auth/me` — Current user (Bearer token)

### Accounts (auth required, owner-only)
- `GET /accounts` — List user's accounts
- `POST /accounts` — Create demo account
- `GET /accounts/:id` — Get account
- `PATCH /accounts/:id` — Update account

### Market Data (no auth required)
- `GET /instruments` — List instruments
- `GET /market/tick/:symbol` — Latest tick
- `GET /market/ticks` — Multi-symbol ticks
- `GET /market/candles` — Historical candles

### Trading (auth required, owner-only)
- `POST /orders` — Place market/pending order
- `GET /orders` — List orders
- `POST /orders/:id/cancel` — Cancel order
- `GET /positions` — List open positions
- `POST /positions/:id/modify` — Modify SL/TP
- `POST /positions/:id/close` — Close position

### Health
- `GET /health` — Database health check

## WebSocket

- Path: `/ws` (same port as HTTP)
- Client authenticates: `{ type: "auth", token: "<accessToken>" }`
- Subscribe: `{ type: "subscribe", symbols: ["EURUSD"] }`
- Receives: `tick`, `candle`, `account`, `position`, `order` messages

## Security

- All financial mutations run inside database transactions
- Order idempotency keys prevent duplicate execution
- Backend enforces user/account ownership (never trusts frontend for balances)
- JWT secrets required in production (dev fallbacks warn but are rejected in production mode)
- `DATABASE_URL`, passwords, and tokens are never logged

## Files Created or Modified

| File | Action |
|------|--------|
| `packages/db/package.json` | Added `pg` dependency, `@types/pg` devDependency, test script |
| `packages/db/src/postgres.ts` | **New** — PostgreSQL adapter implementing `Database` interface |
| `packages/db/src/postgres.test.ts` | **New** — Tests for pgPlaceholders, driver selection, constructor |
| `packages/db/src/index.ts` | Added `PostgresDatabase` export and postgres driver selection |
| `packages/db/src/sqlite.ts` | No changes (SQLite adapter preserved for local dev) |
| `packages/db/migrations/*.sql` | No changes (all 13 migrations are PostgreSQL-compatible) |
| `docs/DEPLOYMENT.md` | **New** — This document |

## Remaining Blockers

1. **PostgreSQL adapter not yet tested against a live PostgreSQL instance.** Tests use mocked pg. Before production deployment, run the backend against a test Supabase database to verify all queries work correctly.

2. **`@types/pg` type declarations.** The `pg` ESM module does not export `PoolClient` or `QueryResult` as named runtime exports, but they are available as types via `@types/pg`. Type-only imports are erased at compile time.

3. **Connection pooling on Render.** The `pg.Pool` is created with default settings. For high-traffic production, consider tuning `max` connections based on Render plan.

## Rollback

SQLite is fully preserved and continues to work for local development. To roll back, simply unset `DB_DRIVER` (or set it to `sqlite`) and the backend will use the local SQLite file.
