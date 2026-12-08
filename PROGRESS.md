# MT5 Demo Simulator — Project Progress

## Status
- Stage 1 (repo init, architecture, design system, frontend foundation): IN PROGRESS
- Stages 2-10: PENDING

## Architecture
Monorepo (pnpm workspaces):
- apps/web — React + Vite + Tailwind frontend (PWA)
- packages/backend — Node.js + TypeScript + Express + ws (WebSocket) trading engine
- packages/shared — shared TypeScript types, validation schemas, constants
- packages/db — database client abstraction + SQL migrations

## Key decisions
- Database: Supabase PostgreSQL target. Local working implementation uses SQLite
  (better-sqlite3) behind an adapter interface so the app runs without external
  credentials. PostgreSQL/Supabase adapter is wired via env vars and documented.
  RLS is enforced in the application layer (backend ownership checks); PostgreSQL
  RLS should be enabled in production.
- No real money. All trading simulated. No deposits/withdrawals/broker execution.
- No copied MetaQuotes code, logos, or protected assets. Original branding.

## Missing external dependencies (documented, not faked)
- Supabase URL/anon key / service role — not present; SQLite used locally.
- Real market data provider credentials — not present; documented adapter interface,
  simulated generator is the working price source.

## Stages
See docs/stages.md for stage-by-stage completion notes.
