# Research: Admin Panel (feature 024)

Decisions for the plan. Each has the decision, why, and what else was considered. Code references are to the state of `master` at 756811d.

## R1 Admin allowlist in the config

**Decision**: a new optional variable `ADMIN_ACCOUNT_IDS`, a comma-separated list of account ids (UUIDs). `loadConfig` (`server/src/config/config.ts`) trims each entry, drops empty ones, lowercases them and refuses to start when an entry is not a UUID (`Environment variable ADMIN_ACCOUNT_IDS must list account ids (UUIDs)`). Missing or empty gives `adminAccountIds: []`, so no one is an admin (FR-002). The list is read once at startup; changing it needs a restart (FR-002). The value is never logged.

**Why**: the user's clarify answer (env allowlist, normal sign-in). Refusing a malformed id at startup catches a typo (an email pasted instead of an id) before it silently gives no one access.

**Alternatives**: an `accounts.is_admin` column (rejected: FR-002 says nothing about admin rights is stored with the account); a separate admin password (rejected by the clarify answer).

## R2 One guard for every admin route

**Decision**: `AdminGuard` (`server/src/admin/admin.guard.ts`) runs after `AccessTokenGuard` and `AccountThrottlerGuard`: `@UseGuards(AccessTokenGuard, AccountThrottlerGuard, AdminGuard)` on the admin controller class. The throttler comes first so non-admin callers are rate-limited per account too (Constitution VII); a 429 says nothing about the target, so FR-004 holds. It checks `request.currentSession.accountId` against the config list on every request (FR-001). A non-admin gets `403 ADMIN_ONLY` ("Admins only."), with the same body on every admin route. A caller without a valid token gets `401` from `AccessTokenGuard`, as everywhere else.

Nest runs guards before pipes, so a non-admin's request is refused before its body, path id or query is validated or looked up: the answer is the same whether the target account exists, whether the body is valid, and whether the item exists (FR-004). The one route a non-admin can call is `GET /admin/status` (R3), which sits on its own controller without `AdminGuard` and tells only the caller's own status.

A revoked session (signed out) fails in `AccessTokenGuard`; an admin removed from the list fails in `AdminGuard` after the restart (spec edge case "loses admin rights while the panel is open").

**Alternatives**: a check inside each service method (rejected: easy to forget on a new route; the guard on the class covers every route); `404` for non-admins to hide the routes (rejected: the client's error handling is simpler with a distinct code, and the route list is public in the client bundle anyway).

## R3 How the client knows it may show the entry

**Decision**: `GET /admin/status` answers `{ isAdmin: boolean }` for the signed-in caller (200 for everyone signed in, per-account rate limit). The client calls it when the account screen opens and shows the "Admin panel" button only on `true` (FR-003). The answer is kept in memory only, never in the persisted auth record.

**Why**: `AccountDto` is persisted on the device (`usePersistence.normalizeAccount`) and built in several auth paths; adding a field there would touch the auth tests and keep a stale flag on the device. A separate call keeps the feature out of the auth code.

**Alternatives**: `AccountDto.isAdmin` (rejected, above); probing an admin route and reading 403 (rejected: every player would produce refusals in normal use).

## R4 Finding a player without putting the email in a URL

**Decision**: `POST /admin/players/find` with `{ query }`. A query that is a UUID looks up `accounts.id`; one that contains `@` is normalized like sign-in (`trim().toLowerCase()`, `normalizeEmail` in `server/src/auth/dto/credentials.dto.ts`) and looks up `accounts.email`; anything else is `400 VALIDATION_FAILED`. No match is `404 PLAYER_NOT_FOUND` (US1-2). Guests have no email, so they are found by id (spec edge case).

**Why**: a POST body keeps the email out of URLs, proxies' access logs and browser history (FR-018). The answer is the full player view (R7), so no second request is needed.

## R5 One change request for currencies and items

**Decision**: `POST /admin/players/:accountId/changes` carries `requestId` (UUID), `note` (the admin's reason, 1–500 characters after trimming), `currencies` (a list of `{ currency, direction, amount }`, each currency at most once) and `grantItems` (`{ baseId, rarity, level, copies }`) and `removeItemIds`. At least one currency, grant or removal is required. Amounts are whole numbers from 1 to the per-currency maximum (FR-008); the direction says grant or remove, so no amount is ever zero or negative on the wire.

The service, in one transaction (FR-015):

1. Checks the body against the game data (known `baseId`; no repeated currency; no repeated item id).
2. Locks the target's `player_states` row with the admin service's own `SELECT … FOR UPDATE` (the same query as `PlayerStateService.lock`); no row is `404 PLAYER_NOT_FOUND`. It does not call `PlayerStateService.lock`, which answers a missing row with `401 SESSION_INVALID` (meant for the caller's own account; the client would end the admin's own session). One locked read also closes the race with an account deleted between a lookup and the lock.
3. The lock orders the change with the player's own actions and runs (spec edge cases "two admins at once", "a player action at the same time").
4. Runs the rest inside `IdempotencyService.run(tx, targetAccountId, requestId, "admin", …)`, so a repeat returns the stored answer and applies nothing (FR-015, US2-6).
5. Checks every removal against the locked balance; the first one that is too large refuses the whole change with `409 BALANCE_TOO_LOW` and `details: { currency, owned, requested }` (FR-009, US2-4). Checks every grant against the storage limit (R9); too large is `409 BALANCE_TOO_HIGH` with `details: { currency, owned, max }`.
6. Checks every `removeItemIds` entry is an item of the target; any other is `409 ITEM_NOT_FOUND` (the status the player routes use for this code; US3-5).
7. Writes: one ledger entry with all currency deltas, then for each removed item its ledger entry and the row delete, then for each granted copy the item row and its ledger entry (R6).
8. Increases the target's `version` once (FR-016) and answers with the player view read in the same transaction.

Any refusal throws, so the transaction rolls back and the idempotency row is not stored (the same request can be sent again after a fix).

**Why**: the spec wants one change to combine parts and apply all or none (US2-3, US3-2); one request with one lock and one transaction is the existing pattern (`DevService.grant`, `ActionsService`). The ledger's own never-negative guard stays as the backstop; the explicit check in step 5 exists to report the owned amount, which the ledger's `NOT_ENOUGH_*` errors don't carry.

**Alternatives**: signed deltas (rejected: FR-008 says amounts are greater than zero; a direction field makes a typo'd minus sign impossible); separate grant and remove routes (rejected: US2-3 needs one atomic change).

## R6 Ledger rows for an admin change

**Decision**: reason `admin` (new `LedgerReason` value and check value). Every row of the change carries `request_id` = the admin's `requestId`, a new column `admin_account_id` (uuid, no foreign key, so the record outlives the admin's account like `item_id` and `run_id`) and `details.note` = the reason text. A check constraint makes `reason = 'admin'` require both `admin_account_id` and `request_id`, so an admin entry without who and which change can't be written (Constitution VII). Rows:

- currencies: one entry with `gold_delta`, `diamonds_delta` and `material_deltas` (signed), when any currency is in the change;
- each removed item: `item_change = 'removed'`, `details: { note, baseId, rarity, level, equippedHeroId }` (FR-012; the description outlives the row);
- each granted copy: `item_change = 'created'`, `details: { note, baseId, rarity, level }`.

`LedgerEntryInput` gets an optional `adminAccountId`. Balances stay the sum of ledger deltas (SC-002; `assertLedgerBalanced` in the server test helpers checks it).

**Alternatives**: the admin id inside `details` (rejected: a column lets the database require it); a separate `admin_changes` table (rejected: the ledger already groups by `request_id` and is append-only; a second table would be a second record to keep in step).

## R7 The player view

**Decision**: `AdminPlayerView` = `{ account: { id, kind, email }, gold, diamonds, materials, items, version }`. `materials` lists all six ids (zeros included) so the panel needs no defaulting. Each item is the normal `Item` DTO (`itemRowToDto`, which carries `options` and `dropOptions`) plus `equippedHeroId` (string or null) and `source`. The panel shows the options with `ItemOptionsList` (FR-006). The client shows names and slots from `ITEM_CATALOG` (`getItemBase`) and the hero name from the hero config. Read inside the request's transaction, or for `find` inside a read-only REPEATABLE READ transaction like `PlayerStateService.toDto`, so balances and items are one snapshot.

The view shows `email` to the admin (US1 needs it to confirm the account); it never goes into logs (FR-018).

## R8 Admin history

**Decision**: `GET /admin/players/:accountId/history?before=<cursor>` answers `{ changes: AdminChangeDto[], nextBefore: number | null }`, newest first, 20 changes per page (FR-017, US4). A change is the group of `reason = 'admin'` rows of the account with one `request_id`. The query groups by `request_id`, keeps groups with `HAVING max(id) < before` when a cursor is given (a group filter, never a row filter, so a change is never split across pages), orders by `max(id)` descending, takes 21 groups to know whether there is another page, then reads all rows of those groups. `nextBefore` is the smallest `max(id)` of the page when there is more. One account's admin changes never interleave in the ledger because each one holds the account's row lock, so the cursor is exact.

`AdminChangeDto` = `{ requestId, at, adminAccountId, note, currencies, itemsGranted, itemsRemoved }`: `currencies` holds the signed amounts per currency, items are `{ itemId, baseId, rarity, level }`. A new index `ledger_entries_account_reason_idx` on `(account_id, reason, id)` keeps the query off a full scan.

Ledger rows are never edited or deleted; an undo is a new opposite change (US4-2). Nothing in the feature writes UPDATE or DELETE on `ledger_entries`.

## R9 Per-change maximums and the storage limit

**Decision** (in `src/data/admin.config.ts`, shared by the client form and the server DTO):

| Field | Maximum per change | Why |
|---|---|---|
| gold | 1,000,000 | one item from +0 to +15 costs about 18,000 gold in total; a million covers any refund, and 10,000,000 (an extra zero) is refused |
| diamonds | 10,000 | +0 to +15 costs about 150 diamonds per item; a few hundred is a normal correction |
| each material | 1,000 | scrolls and stones drop one at a time |
| copies per granted item | 10 | |
| granted item lines | 10 | at most 100 new items per change |
| removed items | 50 | |
| note | 1–500 characters (trimmed) | FR-013 |

Balances are Postgres `integer` (`player_states.gold`, `.diamonds`, `player_materials.count`), so a grant that would take a balance above 2,147,483,647 (`MAX_STORED_BALANCE`) is refused before any write (spec edge case). Without the check Postgres would throw "integer out of range" and the answer would be a 500.

## R10 Rate limits

**Decision**: four named per-account limits in `ACCOUNT_RATE_LIMITS`: `adminStatus` 30/min, `adminFind` 60/min, `adminChange` 30/min, `adminHistory` 60/min (FR-005). The account is the admin (the caller), not the target. The per-IP backstop `PLAYER_API_IP_THROTTLE` applies too.

## R11 Items: source, equipped items, items in a run

**Decision**:

- `ItemSource` gets `admin` (type and `items_source_check`). The type moves to `src/types/item.ts` so the server schema and `AdminItemDto` share one list. Granted items use `createItem` from `src/data/itemFactory.ts`, the same function as drops (base stats scaled by the rarity multiplier; there is no random part), with `options: []`, `dropOptions: []`, `equippedHeroId: null` and `investedDiamonds: 0` (FR-010, FR-011).
- Removing a worn item deletes its row; the item is no longer in `heroEquipment` because equipping is the row's `equipped_hero_id` (FR-012, US3-4).
- An item in the active run's loadout: the run's `loadout` is a snapshot taken at start (`RunsService.snapshotLoadout`), so the run keeps its stats; the run end reads no item rows and never re-creates one (US3-6). An item the active run granted (`lockedItemIds`) can be removed too; `lockedItemIds` already filters ids whose rows are gone. A test covers both.
- Admin items follow every normal rule after the grant (spec assumption).

## R12 The client

**Decision**:

- `src/api/admin.ts`: one typed function per route (the `src/api/player.ts` pattern).
- `src/composables/useAdmin.ts`: status, open/close, the current player view, the history pages, `busy`, the last error, and `find`, `applyChange`, `loadHistory`, `loadOlderHistory`. One change attempt keeps its `requestId` until it gets an answer, so a retry after a lost answer reuses it (US2-6); while an attempt has no answer the draft is locked (Apply again, or Discard and find again), so a retried id never carries a different body; a new draft gets a new id. All admin state is reset when the signed-in account changes (the same moment `useAuth` clears game state), so a stale admin flag or player view never survives a sign-out. When the target is the admin's own account, a successful change also reloads the admin's own player state, so their lobby shows it at once.
- `src/components/meta/AdminView.tsx`: a full-screen overlay like `AccountView`, opened from a button on `AccountView` shown only when `isAdmin`. Sections: find, balances and items, a currency change form, an item grant form (catalog picker by slot, rarity, level 0–15, copies), item removal (tap items to mark them), the note field, a confirm step that lists every part of the change, and the history list with "Load older". If the screen is open without admin status it shows only "Admins only." (FR-003).
- `src/data/adminMessages.ts`: the panel's texts and the error-code-to-text map (the `playerMessages.ts` pattern).
- Rendered in `App.tsx` only outside a run (like `AccountView`). Touch targets ≥ 2.75rem, single column at 390 px wide (spec edge case "phone").

No Phaser code changes; no bridge event.

## R13 Tests and E2E

**Decision**: server specs on PGlite (`server/test/admin*.spec.ts`) cover access (every route as non-admin and signed out, empty list), config parsing, find, every currency rule, items, idempotency, ledger balance, version bump and history. Concurrent changes (two admin changes and an admin change against a player action, at the same moment) go in `server/test-pg/adminConcurrency.spec.ts` on real Postgres, where row locks really wait (SC-004).

The CI E2E server can't know the test account's id at startup (ids are random), so the Cypress spec `cypress/e2e/admin-panel.cy.ts` stubs the `/admin/*` answers with `cy.intercept` and checks the user flow (entry, find, change with confirm, refusal texts, history) on the 390×844 viewport, plus that a normal account (real server, empty list) sees no entry.

## R14 Logs, and what is recorded

**Decision** (user decision 2026-11-03, Phase B gate): only admin **changes** are recorded (in the ledger). Lookups (`find`) and history reads are not recorded or logged. The admin module has no `Logger` calls. The only server logs are the existing 5xx lines of `ApiErrorFilter`, which print the error, not the request. A test asserts that a find by email and a change don't log the email or the note (FR-018).

## R15 Overlap with the starter-weapons change

The uncommitted `grantStarterWeapons` change in the main checkout adds item source `starter`, its own migration `0009_previous_grandmaster.sql`, a `STARTER_WEAPONS` dependency of `PlayerStateService`, edits to `server/test/helpers/testApp.ts`, and 3 equipped items on every new account. This feature adds `admin` to the same check and its own migration, and also edits `testApp.ts` (T003). So admin tests never assume a new account owns no items: they compare the inventory and `heroEquipment` before and after the change, and use items they created. **User decision 2026-11-03 (Phase B gate): the starter-weapons change lands first.** So before Phase C starts, that change must be in this feature's branch (T001 checks it). This feature then builds on it: `ItemSource` (moved to `src/types/item.ts`) is `"gear_drop" | "chest" | "dev" | "starter" | "admin"`, `items_source_check` keeps `'starter'` and adds `'admin'`, this feature's migration is the next number after the starter migration (`0010_*.sql`, generated on top of it), and T003 edits `testApp.ts` as the starter change left it. The starter change itself stays out of this feature's scope (spec assumption).
