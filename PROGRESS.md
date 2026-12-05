# Progress — Aban (phase 4 delivery)

Updated: 2026-12-05

## Verified
- Backend tests: **95/95 pass** (`site/backend`, PostgreSQL 16; test DB on `127.0.0.1:5433` with `LC_CTYPE='fa_IR'`), including the 105-route permission matrix and `G13`–`G22` (phases 5–7).
- Frontend build: passes; bundle code-split since phase 5 (main chunk ~499 kB + admin chunk ~189 kB, no size warning).
- Note: a test DB created with `LC_CTYPE=C` silently breaks Persian fuzzy search (`pg_trgm` returns zero trigrams). Create the test/production DB with a Unicode-aware locale (e.g. `en_US.utf8` in Docker, `fa_IR` on this Windows host); no code change was needed.

## Phase 4 done and committed
- 4.1 dashboard, 4.2 inventory, 4.10 pricing, 4.3 bulk/Excel — earlier commits.
- 4.4 roles and staff permissions — `5630a4c` / `15fec0c`.
- 4.5 audit log and document printing — `b95b57d`.
- 4.6 support tickets and chat — `c826064` (migration `010_tickets`, customer + admin UI, G11 test).
- 4.7 shipping cost and pluggable providers — `9c104be` (WIP) + `e3a091c` (test/docs finish; 82/82).
- 4.8 shipment tracking — `5162625` (migration `011_tracking`, tracking-code registration on order PATCH, shipped/delivered timestamps, timeline + tracking events UI, optional pluggable `track()`, 83/83).
- 4.9 multi-warehouse — the commit that follows this update: additive migration `012_warehouses` (`warehouses`, `warehouse_stock`, `warehouse_transfers`), ledger always equals total stock, allocation rules, transfers between warehouses with event log + audit, per-warehouse stock for products and variants, startup/lazy ledger repair, admin UI and 6 permission-mapped routes (85-route matrix), `warehouses 4.9` test, 84/84.

## Phase 5 done and committed (2026-12-05)
- 5.3 blog/articles — additive `012_articles`, public list/single, admin CRUD with `article.read/write` (content role, 89-route matrix), sitemap inclusion, public `/blog/` + `/blog/:slug/` pages, admin UI, `G12` test. See `site/docs/PHASE-5-STATUS.md`.
- 5.4 analytics — `gaMeasurementId` / `gscVerification` settings; gtag script and GSC meta load only with a valid value (off by default, no external requests without it).
- Bundle code-split — admin panel lazy chunk: main JS 641.6 kB → 474.8 kB (no size warning), admin chunk 167.3 kB.

## Phase 6 done and committed (2026-12-05)
- 6.1 loyalty points — `119b568` (ledger `013_loyalty`, earn on delivery, redeem capped server-side, refund/re-charge on cancel cycles, expiry, `G13`).
- 6.2 referral + tiered discount — `ae6dffe` (`014_referral`, stable codes, one-time reward on first delivered order, tiered subtotal discount, `G14`).
- 6.3 campaigns / flash sale — `aae0f9f` (`015_campaigns`, best active campaign applied before partner discount, public list + admin CRUD, banner + countdown, `G15`). Bundles (پیشنهاد خرید) deferred — needs real catalog data.
- 6.4 marketing SMS/email — `20df26b` (`016_marketing`, consent-first with unsubscribe page, audiences, templates, capped sends, pluggable providers, admin page, `G16`). Real provider: blocked on keys.
- 6.5 web push — `144eaa4` (`017_push`, opt-in subscribe/unsubscribe, pluggable push provider with `fake`, service-worker handlers, admin send, `G17`). Real delivery: blocked on VAPID keys.
- 6.6 PWA — `4a5a300` (versioned caches, network-first navigation with `/offline/` fallback, cache-first static, safe updates via `SKIP_WAITING`; install test on real devices pending HTTPS hosting).
- 6.7 wallet & gift cards — `49e78e5` (`018_wallet`, ledger-only balance with audited manual adjusts, atomic single-use gift cards with expiry, checkout wallet capped to balance/product total, admin routes 102-route matrix, `G18`).

See `site/docs/PHASE-6-STATUS.md` for per-card detail.

## Phase 7 done and committed (2026-12-05) — last phase of the roadmap
- 7.1 admin MFA — `e614943` (RFC 6238 TOTP without deps, hashed recovery codes, 5-fail/15-min lock, `019_mfa`, second-stage login, admin setting + UI, `G19`).
- 7.2 PostgreSQL backups — `74b4e14` (`scripts/backup.mjs` pg_dump -Fc with retention + `scripts/restore.mjs` guard; real round-trip restore verified vs `aban_dev`).
- 7.3 job queue — `ee9fdd9` (`020_jobs`, PostgreSQL-based queue with SKIP LOCKED claim + dedupe, exponential backoff, dead-letter, `JOBS_QUEUE=1`, campaign sends per-recipient, `G20`).
- 7.4 error monitoring — `c30a55a` (`021_error_log`, sensitive-key scrub, 500s/unhandledRejections/dead jobs logged, extended `/api/health`, admin Errors page, `G21`).
- 7.5 dark mode + i18n — `689a8b8` (`[data-theme="dark"]` palette, persisted theme, fa/en dictionaries with `t()` fallback, RTL preserved, header toggles).
- 7.6 tax system (سامانهٔ مؤدیان) — `20a776e` (`022_tax_invoices`, swappable provider contract `submitInvoice`, none/fake providers, invoice payload from order + seller settings, jobs-queue integration with idempotency, admin list route `tax.read`, `G22`). Official connection: **blocked** on employer access.

See `site/docs/PHASE-7-STATUS.md` for per-card detail and blocked items.

## Remaining
- Card 4.11 (payment gateways): implementable parts (dual-gateway abstraction, selection, idempotency, sandbox/real separation) — **real connection blocked** pending the employer's official gateway accounts/keys.
- Official سامانهٔ مؤدیان (tax) connection — **blocked** pending employer's official sandbox/access + seller identity data; then `TAX_PROVIDER=<official>` provider + real test (`20a776e` has the swappable design ready).
- Real shipping + courier tracking connection (post/tipax/barbari): **blocked** — no contract/credentials; only the `fake` simulator exists and is labelled as such everywhere.
- Real SMS/email provider keys, push VAPID keys: **blocked** — code paths and `fake` providers are ready; only `.env` values are missing.
- Backup scheduling on the real host (cron / Task Scheduler): blocked on hosting decision; scripts are ready and restore-verified.
- MFA QR code image: pending real HTTPS hosting (manual secret entry works today).
- PWA device test + dark-mode/i18n visual review: pending real HTTPS hosting.
- Real catalog/content import from the employer's product PDFs: deferred to end of project by the employer's request.
- Browser UI smoke check for 4.6–4.9 and the new phase 6 pages; real SMS/push delivery; PWA install test on real devices (needs HTTPS hosting).
