# Progress — Aban (phase 4 delivery)

Updated: 2026-12-05

## Verified
- Backend tests: **85/85 pass** (`site/backend`, PostgreSQL 16; test DB on `127.0.0.1:5433` with `LC_CTYPE='fa_IR'`), including the 89-route permission matrix, `shipping 4.7`, `tracking 4.8`, `warehouses 4.9` and `G12` (blog + analytics, phase 5).
- Frontend build: passes; JS chunk 632.96 kB (size warning only).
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

## Remaining
- Card 4.11 (payment gateways): implementable parts (dual-gateway abstraction, selection, idempotency, sandbox/real separation) — **real connection blocked** pending the employer's official gateway accounts/keys.
- Real shipping + courier tracking connection (post/tipax/barbari): **blocked** — no contract/credentials; only the `fake` simulator exists and is labelled as such everywhere.
- Code-split the 632 kB JS bundle (Vite chunk warning).
- ~~`kit.jsx` `w-full` CSS conflict~~ — fixed (2026-12-05): default `w-full` is dropped when another width class is given (`kit.jsx` `withWidth`).
- Browser UI smoke check for 4.6–4.9 pages; real SMS not tested.
