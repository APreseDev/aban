# Progress — Aban (phase 4 delivery)

Updated: 2026-12-05

## Verified
- Backend tests: **82/82 pass** (`site/backend`, PostgreSQL `aban_test`), including G11 tickets, the 79-route permission matrix and the new `shipping 4.7` test.
- Frontend build: passes; JS chunk 617.70 kB (size warning only).

## Phase 4 done and committed
- 4.1 dashboard, 4.2 inventory, 4.10 pricing, 4.3 bulk/Excel — earlier commits.
- 4.4 roles and staff permissions — `5630a4c` / `15fec0c`.
- 4.5 audit log and document printing — `b95b57d`.
- 4.6 support tickets and chat — `c826064` (10 files; migration `010_tickets`, customer + admin UI, G11 test).
- 4.7 shipping cost and pluggable providers — `9c104be` (WIP code) + the test/docs/finish-up commit that follows it: provider layer (`providers/shipping`, `SHIPPING_PROVIDER`), `POST /api/shipping/quote`, server-side cost in orders/proformas, checkout preview with test badge, admin settings status, 82/82 tests.
- Phase 4 docs updated for 4.4–4.7 with test/build results.

## Remaining
- Card 4.8 (shipment tracking): next.
- Card 4.9 (multi-warehouse): after 4.8 (backup/restore + security prerequisites first).
- Card 4.11 (payment gateways): implementable parts (dual-gateway abstraction, selection, idempotency, sandbox/real separation) — **real connection blocked** pending the employer's official gateway accounts/keys.
- Real shipping connection (post/tipax/barbari): **blocked** — no contract/credentials; only the `fake` simulator exists and is labelled as such.
- Code-split the 617 kB JS bundle (Vite chunk warning).
- `kit.jsx` `w-full` CSS conflict (later class wins over `w-48`/`w-56`).
- Browser UI smoke check for 4.6/4.7 pages; real SMS not tested.
