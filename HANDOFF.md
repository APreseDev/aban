# Handoff — Aban store (phase 4)

This file is for a cloud coding agent (e.g. Claude Code on the web) taking over this repository.
پروژهٔ فروشگاه «آبان»؛ فاز ۴ در حال تکمیل است. کارت ۴.۷ نیمه‌کاره است و از همین‌جا باید ادامه پیدا کند.

Repo: `https://github.com/APreseDev/aban` · branch `main` · HEAD at handoff: `9c104be`

## Stack
- `site/project` — React 19 + Vite SPA, Persian RTL, Tailwind-like utility classes (`src/components/kit.jsx`).
- `site/backend` — Node ESM + Postgres (no ORM; `db.prepare(...)`), custom migration list in `src/schema.js`.
- Docs: `site/docs/PHASE-4-STATUS.md` (per-card detail), `site/docs/PROVIDERS.md`, `EXECUTION_REPORT.md`, `PROGRESS.md`.

## How to verify
```bash
# database (docker compose, creates aban + aban_test)
cd site/backend && npm run db:up

# backend tests (needs TEST_DATABASE_URL; tests drop and rebuild the test schema)
cd site/backend
TEST_DATABASE_URL=postgres://aban:aban@localhost:5432/aban_test npm test

# frontend build
cd site/project && npm run build
```
Last verified before card 4.7: **81/81 tests**, build 616.20 kB (size warning only).
Card 4.7 (`9c104be`) added tests and endpoint code but **has not been test-run yet**; build passes at 617.70 kB.

## Card status (phase 4)
| Card | State |
|---|---|
| 4.1 dashboard, 4.2 inventory, 4.10 pricing, 4.3 bulk/Excel, 4.4 roles, 4.5 audit/print, 4.6 tickets+chat | done and committed |
| 4.7 shipping cost + providers | **in progress** (`9c104be`) — see below |
| 4.8 shipment tracking | not started |
| 4.9 multi-warehouse | not started |
| 4.11 payment gateways | blocked: needs the employer's official gateway accounts/keys |

## What card 4.7 already has
- `site/backend/src/shipping.js` — `quoteShipping()` / `shippingCostFor()`, methods `post|tipax|barbari|pickup`, free-shipping threshold, fallback to the shop's flat fee when the provider fails, pickup always 0.
- `site/backend/src/providers/shipping/` — provider contract `{ name, test, label, quote({subtotal, province, city, baseFee}) }`, `fake` provider; registered in `providers/index.js`, `loader.js` (`SHIPPING_PROVIDER` env), `config.js`.
- `POST /api/shipping/quote` (rate limited `shipQuote`) + checkout preview in `Cart.jsx`; order creation and proforma now take shipping from the provider instead of `pricing.js#shippingFor`.
- Labels for `tipax`/`barbari` in admin/shop order views; `api.test.js` gained shipping tests.

## What 4.7 still needs
1. Run `npm test` and fix failures (route-permission matrix may need the new route row; test count will exceed 81).
2. Decide the real rate source: per-province/city table vs. live API. No real post/tipax/barbari credentials exist yet, so keep `fake` as default and document the required env keys in `site/docs/PROVIDERS.md`.
3. Admin UI: show/override shipping methods and see `fallback` state; make sure `site/project/src/admin/Settings*` covers the shipping fee/free-shipping fields already used.
4. Update `site/docs/PHASE-4-STATUS.md`, `EXECUTION_REPORT.md`, `PROGRESS.md`, then commit card 4.7 as done (single focused commit, code + docs).

## Rules of the project
- Persian (fa-IR) UI text; RTL; prices in Toman, digits may be Persian — reuse `utils/format.js`.
- Migrations are **additive only**; never drop/alter existing columns or data.
- New API route ⇒ add it to `ROUTE_PERMISSIONS` in `permissions.js` (the test asserts the full matrix) and to `api.test.js`.
- Providers must degrade gracefully: a broken external service must never block order placement.
- Fake providers must stay behind `ALLOW_FAKE_PROVIDERS` in production (already enforced) — do not weaken it.
- Secrets/keys go in env (`.env.example`), never in code or tests.
- Do not commit `dist/`, `node_modules/`, logs, or local `.env`.

## Next steps after 4.7
4.8 tracking codes + status timeline, 4.9 warehouses/stock split, bundle code-split (617 kB chunk), `kit.jsx` `w-full`/`w-48` conflict, UI smoke test of ticket pages.
