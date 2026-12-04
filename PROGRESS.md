# Progress — Aban (phase 4 delivery)

Updated: 2026-12-05

## Verified
- Backend tests: 81/81 pass (`site/backend`, PostgreSQL `aban_test`), including G11 tickets and the 79-route permission matrix.
- Frontend build: passes; JS chunk 616.20 kB (size warning only).

## Phase 4 done and committed
- 4.1 dashboard, 4.2 inventory, 4.10 pricing, 4.3 bulk/Excel — earlier commits.
- 4.4 roles and staff permissions — `5630a4c`.
- 4.5 audit log and document printing — `b95b57d`.
- 4.6 support tickets and chat — `c826064` (10 files; migration `010_tickets`, customer + admin UI, G11 test).
- Phase 4 docs updated for 4.4–4.6 with test/build results.

## Remaining
- Card 4.7 (shipping cost/providers): WIP committed as `9c104be` — provider layer, `/api/shipping/quote`, checkout preview. Build passes; backend tests not run yet. Remaining work listed in `HANDOFF.md`.
- Cards 4.8 (shipment tracking), 4.9 (multi-warehouse).
- Card 4.11 (payment gateways): blocked pending official employer account/keys.
- Code-split the 616 kB JS bundle (Vite chunk warning).
- `kit.jsx` `w-full` CSS conflict (later class wins over `w-48`/`w-56`).
- Browser UI smoke check for 4.6 ticket pages; real SMS not tested.
