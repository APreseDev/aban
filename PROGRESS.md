# Progress — Aban (phase 4 delivery)

Updated: 2026-12-05

## Verified
- Backend tests: **83/83 pass** (`site/backend`, PostgreSQL `aban_test`), including the 79-route permission matrix, `shipping 4.7` and `tracking 4.8`.
- Frontend build: passes; JS chunk 617.70 kB (size warning only).

## Phase 4 done and committed
- 4.1 dashboard, 4.2 inventory, 4.10 pricing, 4.3 bulk/Excel — earlier commits.
- 4.4 roles and staff permissions — `5630a4c` / `15fec0c`.
- 4.5 audit log and document printing — `b95b57d`.
- 4.6 support tickets and chat — `c826064` (migration `010_tickets`, customer + admin UI, G11 test).
- 4.7 shipping cost and pluggable providers — `9c104be` (WIP) + `e3a091c` (test/docs finish; 82/82).
- 4.8 shipment tracking — the commit that follows this update: migration `011_tracking`, tracking-code registration on the existing order PATCH (no new route/permission), `shipped_at`/`delivered_at`, timeline + tracking events UI, pluggable optional `track()` on the shipping provider with honest `test` labelling and service-failure resilience, 83/83 tests.

## Remaining
- Card 4.9 (multi-warehouse + backup/restore prerequisites): next.
- Card 4.11 (payment gateways): implementable parts (dual-gateway abstraction, selection, idempotency, sandbox/real separation) — **real connection blocked** pending the employer's official gateway accounts/keys.
- Real shipping + courier tracking connection (post/tipax/barbari): **blocked** — no contract/credentials; only the `fake` simulator exists and is labelled as such everywhere.
- Code-split the 617 kB JS bundle (Vite chunk warning).
- `kit.jsx` `w-full` CSS conflict (later class wins over `w-48`/`w-56`).
- Browser UI smoke check for 4.6–4.8 pages; real SMS not tested.
