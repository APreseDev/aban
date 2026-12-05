# Handoff — Aban store (phase 4)

This file is for a coding agent taking over this repository.
پروژهٔ فروشگاه «آبان»؛ فاز ۴ (کارت‌های ۴.۱ تا ۴.۱۰) تکمیل و تست شده است. کارت ۴.۱۱ (دو درگاه پرداخت) عمداً خارج از این تحویل است.

Repo: `https://github.com/APreseDev/aban` · branch `main`.

## Stack
- `site/project` — React 19 + Vite SPA, Persian RTL, Tailwind-like utility classes (`src/components/kit.jsx`).
- `site/backend` — Node ESM + Postgres (no ORM; `db.prepare(...)`), custom migration list in `src/schema.js`.
- Docs: `site/docs/PHASE-4-STATUS.md` (per-card detail), `site/docs/PROVIDERS.md`, `EXECUTION_REPORT.md`, `PROGRESS.md`.

## How to verify
```bash
# database (docker compose, creates aban + aban_test)
cd site/backend && npm run db:up

# backend tests (needs TEST_DATABASE_URL; tests drop and rebuild their own schemas)
cd site/backend
TEST_DATABASE_URL=postgres://aban:aban@localhost:5432/aban_test npm test

# frontend build
cd site/project && npm run build
```
Last verified: **85/85 tests pass**, build main chunk 474.8 kB + admin chunk 167.3 kB (phase 5: blog/articles 5.3, analytics settings 5.4, admin chunk split — see `site/docs/PHASE-5-STATUS.md`).

Important: create the Postgres database with a Unicode-aware locale. With `LC_CTYPE=C`, `pg_trgm` produces no trigrams for Persian letters and fuzzy search silently returns nothing. On this Windows host the test DB was created with `ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'fa_IR'` (see `site/backend/.env`); in Docker the default `en_US.utf8` is fine.

## Card status (phase 4)
| Card | State |
|---|---|
| 4.1 dashboard, 4.2 inventory, 4.10 pricing, 4.3 bulk/Excel | done and committed |
| 4.4 roles, 4.5 audit/print, 4.6 tickets+chat | done and committed |
| 4.7 shipping cost + providers, 4.8 shipment tracking | done and committed |
| 4.9 multi-warehouse | done and committed (additive `012_warehouses`; 85-route permission matrix; 84/84 tests) |
| 4.11 payment gateways | out of scope here; real connection blocked: needs the employer's official gateway accounts/keys |

## Card 4.9 in one paragraph
`warehouse_stock` is a per-warehouse ledger that must always sum to `products.stock` / `product_variants.stock`. `src/warehouses.js` applies every stock change inside the same transaction (`applyWarehouseDelta`), repairs legacy/seed data (`syncWarehouseLedger`, also called at server startup) with a single aggregate consistency check, and cleans orphan ledger rows. Increases go to the default warehouse; decreases consume warehouses by `sort`. Transfers only move the ledger and never change the total. Six admin routes are mapped to `warehouse.read`/`warehouse.manage` (only the `warehouse` role and super admin). The admin UI is in `Inventory.jsx` and supports products and variants.

## Rules of the project
- Persian (fa-IR) UI text; RTL; prices in Toman, digits may be Persian — reuse `utils/format.js`.
- Migrations are **additive only**; never drop/alter existing columns or data.
- New API route ⇒ add it to `ROUTE_PERMISSIONS` in `permissions.js` (the test asserts the full matrix) and to `api.test.js`.
- Providers must degrade gracefully: a broken external service must never block order placement.
- Fake providers must stay behind `ALLOW_FAKE_PROVIDERS` in production (already enforced) — do not weaken it.
- Secrets/keys go in env (`.env.example`), never in code or tests.
- Do not commit `dist/`, `node_modules/`, logs, or local `.env`.

## Next steps
- Phase 5 (5.3 blog, 5.4 analytics, bundle split) done. Next: real GA ID / domain / hosting from the employer; card 4.11 payment gateways (sandbox/abstraction parts until real accounts/keys arrive).
- Real shipping/tracking contracts (post/tipax/barbari) — blocked on employer credentials.
- Bundle code-split (632 kB chunk), `kit.jsx` `w-full`/`w-48` conflict, browser UI smoke test of 4.6–4.9 pages.
