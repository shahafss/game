# Implementation Plan: Admin Panel for Player Currencies and Items

**Branch**: `024-admin-panel` (from `dev` at dfb06f2, which includes the starter-weapons change) | **Date**: 2026-11-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/024-admin-panel/spec.md`

## Summary

Admins are the account ids in a new server variable `ADMIN_ACCOUNT_IDS`. A new server module `server/src/admin/` adds four routes under `/admin`: a status check any signed-in player may call, and three admin-only routes (find a player, apply a change, read the history) behind an `AdminGuard` that checks the list on every request before any validation or lookup, so a non-admin learns nothing (FR-001, FR-004).

One **admin change** is one request: currency grants and removals (gold, diamonds, six materials), item grants (catalog item, rarity, level 0–15, copies) and item removals, plus a required reason. It runs in one transaction that locks the target player's row, is idempotent by `requestId` (`IdempotencyService`, kind `admin`), checks removals against the locked balance (refusing the whole change and reporting the owned amount), writes every part through `LedgerService.record` with the new reason `admin`, the acting admin's id in a new `ledger_entries.admin_account_id` column and the reason text in `details.note`, and increases the player's `version` once. Items are created with the same `createItem` as drops and marked `source = 'admin'`; removing a worn item deletes its row, which also takes it off. The history groups the admin ledger rows by `request_id`, newest first, 20 per page.

The client gets `src/api/admin.ts`, a `useAdmin` composable and a full-screen `AdminView` opened from a button on the Account screen that appears only when `/admin/status` says the caller is an admin. Shared limits live in `src/data/admin.config.ts`; shared types in `src/types/admin.ts`.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css` (client); NestJS 11 + Drizzle ORM + class-validator (server). No new dependency.

**Storage**: Postgres. One migration `0010` (after the starter-weapons `0009`, which lands first; research R15): `admin` in three check constraints (`items.source`, `ledger_entries.reason`, `action_requests.kind`), column `ledger_entries.admin_account_id`, check `ledger_entries_admin_check`, index `ledger_entries_account_reason_idx` ([data-model.md](data-model.md))

**Testing**: Vitest (client, happy-dom; server, PGlite), `test:pg` (Docker Postgres) for concurrency, Cypress (390×844) with stubbed admin routes

**Target Platform**: mobile-first web client (Netlify) + single Railway server

**Project Type**: web game (client + independent server project)

**Performance Goals**: admin routes are rare, by hand; the history query uses the new index; the panel's lists (≈ 100 items) render without virtualization (CLAUDE.md small lists); derived lists in `computed`

**Constraints**: every change atomic and idempotent (FR-015); nothing below zero and nothing above the integer column limit; no Phaser change; no bridge event; no email or note in logs (FR-018)

**Scale/Scope**: about 100 players, one admin. Server: 1 new module (6 files), 1 migration, edits to config, schema, ledger, rate limits, app module. Shared: 2 new files (`src/types/admin.ts`, `src/data/admin.config.ts`), `src/types/api.ts` error codes. Client: 1 api file, 1 composable, 1 view (+ 1–2 sub-components if it grows past ~400 lines), 1 messages file, edits to `AccountView` and `App.tsx`. Docs: README env var, `server/.env.example`.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | No Phaser or bridge change. `src/types/admin.ts` (types) and `src/data/admin.config.ts` (constants, imports only `@/data/materials.config` and types) are pure and reach the server through `sync-shared.mjs`. `AdminView` uses `useAdmin`, never `@/api` directly. | ✅ |
| II Server-owned state | Every balance and item change is made by the server inside a locked transaction; the client only sends a change request and shows the answer. The player's client sees the change through its next state load (version +1). Item stats come from the server's `createItem`. | ✅ |
| III Test-first | Every task starts with a failing test: config parsing, guard on every route, find, each currency and item rule, idempotency, ledger balance, history, concurrency on real Postgres, composable, view, E2E flow. Server tasks pass `verify:server`. | ✅ |
| IV Style | TSX `defineComponent`, no directives, emotion objects at the bottom, `rem`, no `any`, `import type`. | ✅ |
| V Mobile/perf | One-column layout at 390 px, touch targets ≥ 2.75rem, overlay animation with `translate3d`; draft summaries and filtered catalog lists in `computed`. No hot-path code. | ✅ |
| VI Simplicity | Reuses `LedgerService`, `IdempotencyService`, `PlayerStateService.lock/bumpVersion`, `createItem`, `AccountThrottlerGuard`. One new module, no new table (history is the ledger). The admin panel is not dev-only UI: it is gated by the server's admin check, not `import.meta.env.DEV` (it must work in production). | ✅ |
| VII Security | Admin-only by a guard on every request; non-admins get one identical 403 before any lookup (FR-004); atomic and idempotent; per-account rate limits for every caller, admin or not (the throttler runs before `AdminGuard`); who (`admin_account_id`, required by a check constraint) and why (`details.note`, 1–500) on every admin ledger row; no secrets in the repo (the allowlist is an env var of ids, not a secret); no email, token or note in logs. | ✅ |
| VIII Fair economy | Every change is an append-only ledger row with reason `admin`; balances stay explainable (SC-002). The panel sells nothing and converts nothing. Admin changes are corrections by the operator, not a purchase path. | ✅ |
| IX Portable run logic | No gameplay rule changes. An active run keeps its loadout snapshot; removal never touches the run's rules. | ✅ |

Post-design re-check: unchanged, all ✅. No Complexity Tracking entry.

## Project Structure

### Documentation (this feature)

```text
specs/024-admin-panel/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── admin-api.md
│   └── admin-ui.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/types/
├── admin.ts                    # NEW: AdminCurrency, AdminPlayerView, AdminChangeRequest, AdminChangeDto, …
├── item.ts                     # ItemSource moves here from server/src/db/schema.ts, + "admin"
└── api.ts                      # ApiErrorCode + ADMIN_ONLY, PLAYER_NOT_FOUND, BALANCE_TOO_LOW, BALANCE_TOO_HIGH; details
src/data/
├── admin.config.ts             # NEW: per-change maximums, MAX_STORED_BALANCE, ADMIN_CURRENCIES
└── adminMessages.ts            # NEW: panel texts, error code → text
src/api/admin.ts                # NEW: getAdminStatus, findPlayer, applyAdminChange, getAdminHistory
src/api/http.ts                 # KNOWN_ERROR_CODES + the four new codes
src/composables/useAdmin.ts     # NEW: status, open/close, view, draft requestId, history pages, errors
src/components/meta/
├── AdminView.tsx               # NEW: find, player, change form, confirm, history
├── AccountView.tsx             # "Admin panel" button when isAdmin
└── (AdminChangeForm.tsx, AdminHistoryList.tsx if AdminView grows past ~400 lines)
src/App.tsx                     # renders AdminView outside a run
server/src/
├── admin/
│   ├── admin.module.ts         # NEW
│   ├── admin.guard.ts          # NEW: AdminGuard (403 ADMIN_ONLY)
│   ├── admin.controller.ts     # NEW: AdminStatusController (/admin/status) + AdminController (/admin/players/…)
│   ├── admin.dto.ts            # NEW: class-validator DTOs from the shared limits
│   ├── account-id.pipe.ts      # NEW: `:accountId` UUID check (like runs/run-id.pipe.ts)
│   └── admin.service.ts        # NEW: find, applyChange, history, view
├── config/config.ts            # adminAccountIds from ADMIN_ACCOUNT_IDS
├── db/schema.ts                # ItemSource/LedgerReason/ActionRequestKind + admin; admin_account_id; check; index
├── player-core/ledger.service.ts   # LedgerEntryInput.adminAccountId → column
├── common/account-throttler.guard.ts  # adminStatus, adminFind, adminChange, adminHistory limits
└── app.module.ts               # imports AdminModule (always, not only with dev tools)
server/drizzle/0010_*.sql       # generated on top of the starter-weapons 0009
server/.env.example, README.md  # ADMIN_ACCOUNT_IDS
server/test/admin*.spec.ts, server/test/config.spec.ts, server/test/schema.spec.ts
server/test/helpers/{fixtures,testApp,runs}.ts, server/test-pg/helpers/pgApp.ts   # admin with a known id; shared run helpers
server/test-pg/adminConcurrency.spec.ts
tests/unit/composables/useAdmin.spec.ts, tests/unit/components/AdminView.spec.ts, tests/unit/api/admin.spec.ts
cypress/e2e/admin-panel.cy.ts
```

**Structure Decision**: the existing layout. A new server module next to `dev/` (it is the production counterpart of the dev tools); client files in the usual `src/api`, `src/composables`, `src/components/meta`, `src/data`, `src/types`.

## Design notes

- Decisions R1–R15: [research.md](research.md). Routes, answers and errors: [contracts/admin-api.md](contracts/admin-api.md). Screen, test ids and texts: [contracts/admin-ui.md](contracts/admin-ui.md).
- **Own lock for the target** (R5): `PlayerStateService.lock` answers a missing row with `401 SESSION_INVALID`, which would sign the admin out. The admin service runs its own `SELECT … FOR UPDATE` on the target's `player_states` and answers `404 PLAYER_NOT_FOUND` when it is missing.
- **Guard order** (R2): `AccessTokenGuard`, `AccountThrottlerGuard`, `AdminGuard`, so non-admins are rate-limited per account too (Constitution VII).
- **Idempotency key** (R5): `(target account, requestId)`, kind `admin`. The target's row lock serializes two copies of one request, which is what `IdempotencyService` relies on.
- **Why an explicit balance check** (R5): the ledger refuses negative balances with `NOT_ENOUGH_*` codes that don't say how much the player owns; FR-009 wants the owned amount, so the service checks under the lock first and the ledger guard stays as the backstop.
- **Own account**: an admin may change their own account (spec edge case); the same rules and records apply, and the client reloads the admin's own state after such a change.
- **Starter weapons first** (R15, user decision 2026-11-03): the starter-weapons change must be in this branch before Phase C; this feature keeps its `starter` source and builds its migration `0010` on top.
- **Only changes are recorded** (R14, user decision 2026-11-03): lookups and history reads leave no record.
- **Tests need an admin with a known id**: account ids are random, so T003 lets the test helpers create an account with a given id and pass `adminAccountIds` in the test config (tasks.md "Server test setup").
- **Client state on account switch**: `useAdmin` is reset wherever `useAuth` clears game state, so a stale admin flag or player view never survives a sign-out.
- **AppModule**: `AdminModule` is always imported (unlike `DevModule`); with an empty list every admin route answers 403.

## Complexity Tracking

No deviations.
