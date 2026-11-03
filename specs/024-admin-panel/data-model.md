# Data Model: Admin Panel (feature 024)

No new table. One migration (`0010`, the next number after the starter-weapons migration that lands first (research R15); generated with `npm --prefix server run db:generate` from the schema change) adds a column, an index and new check values. Player data may be wiped (sole player), but nothing here needs it: every change is additive.

## Schema changes (`server/src/db/schema.ts`)

### `items`

| Change | Detail |
|---|---|
| `ItemSource` | now `import type { ItemSource } from "@/types/item"` (`"gear_drop" \| "chest" \| "dev" \| "starter" \| "admin"`), so the server column and the admin view share one list |
| `items_source_check` | `source IN ('gear_drop','chest','dev','starter','admin')` (`starter` comes from the starter-weapons change) |

An admin-granted item: `source = 'admin'`, `level` 0–15 (existing `items_level_check`), `options = []`, `drop_options = []`, `equipped_hero_id = NULL`, `invested_diamonds = 0`, `base_stats` and `weapon_type` from `createItem` (research R11).

### `ledger_entries`

| Change | Detail |
|---|---|
| `LedgerReason` | adds `"admin"` |
| `ledger_entries_reason_check` | adds `'admin'` |
| new column `admin_account_id` | `uuid`, nullable, **no foreign key** (the record outlives the admin's account, like `item_id` and `run_id`) |
| new check `ledger_entries_admin_check` | `reason <> 'admin' OR (admin_account_id IS NOT NULL AND request_id IS NOT NULL)` |
| new index `ledger_entries_account_reason_idx` | `(account_id, reason, id)`, for the history query (research R8) |

Rows of one admin change (research R6), all with `reason = 'admin'`, the same `request_id`, the same `admin_account_id`, and `details.note` = the admin's reason:

| Row | Deltas | `item_id` / `item_change` | `details` |
|---|---|---|---|
| currencies (0 or 1 per change) | signed `gold_delta`, `diamonds_delta`, `material_deltas` | null | `{ note }` |
| removed item (one per item) | 0 | item id / `removed` | `{ note, baseId, rarity, level, equippedHeroId }` |
| granted copy (one per copy) | 0 | new item id / `created` | `{ note, baseId, rarity, level }` |

Rows are only inserted, never updated or deleted (Constitution VIII, US4-2).

### `action_requests`

| Change | Detail |
|---|---|
| `ActionRequestKind` | adds `"admin"` |
| `action_requests_kind_check` | adds `'admin'` |

An admin change's idempotency row is keyed `(target account id, requestId)` with kind `admin`; its `result` is the `AdminPlayerView` answer. Same 7-day retention as other rows.

### Config (`server/src/config/config.ts`)

`AppConfig.adminAccountIds: readonly string[]`, from `ADMIN_ACCOUNT_IDS` (research R1). Lowercased UUIDs; `[]` when missing or empty.

## Shared types (`src/types/admin.ts`, new, type-only)

```ts
type AdminCurrency = "gold" | "diamonds" | MaterialId
type AdminDirection = "grant" | "remove"

interface AdminStatusResponse { isAdmin: boolean }

interface AdminFindRequest { query: string }

// From src/types/item.ts (the one list; server/src/db/schema.ts uses it for items.source):
// type ItemSource = "gear_drop" | "chest" | "dev" | "starter" | "admin"

interface AdminItemDto extends Item {
  equippedHeroId: string | null
  source: ItemSource
}

interface AdminPlayerView {
  account: { id: string; kind: AccountKind; email: string | null }
  gold: number
  diamonds: number
  /** All six material ids, zeros included. */
  materials: Record<MaterialId, number>
  items: AdminItemDto[]
  version: number
}

interface AdminCurrencyChange { currency: AdminCurrency; direction: AdminDirection; amount: number }
interface AdminItemGrant { baseId: string; rarity: Rarity; level: number; copies: number }

interface AdminChangeRequest {
  requestId: string
  note: string
  currencies?: AdminCurrencyChange[]
  grantItems?: AdminItemGrant[]
  removeItemIds?: string[]
}

interface AdminItemRef { itemId: string; baseId: string; rarity: Rarity; level: number }

interface AdminChangeDto {
  requestId: string
  /** ISO 8601 */
  at: string
  adminAccountId: string
  note: string
  /** Signed amounts; only currencies the change touched. */
  currencies: Partial<Record<AdminCurrency, number>>
  itemsGranted: AdminItemRef[]
  itemsRemoved: AdminItemRef[]
}

interface AdminHistoryResponse { changes: AdminChangeDto[]; nextBefore: number | null }
```

`src/types/api.ts`: `ApiErrorCode` adds `ADMIN_ONLY`, `PLAYER_NOT_FOUND`, `BALANCE_TOO_LOW`, `BALANCE_TOO_HIGH`; `ApiErrorDetailsByCode` adds `BALANCE_TOO_LOW: { currency: AdminCurrency; owned: number; requested: number }` and `BALANCE_TOO_HIGH: { currency: AdminCurrency; owned: number; max: number }` (so `ApiErrorDetails`, `apiErrorWithDetails` on the server and `errorDetails` on the client cover them). The comments on `ApiErrorDetailsByCode` and `ApiErrorBody.details` are updated to name the new codes. The client's `KNOWN_ERROR_CODES` in `src/api/http.ts` lists the four new codes (its `Record<ApiErrorCode, true>` type requires it).

## Shared limits (`src/data/admin.config.ts`, new, pure)

```ts
ADMIN_MAX_AMOUNT: Record<AdminCurrency, number>  // gold 1_000_000, diamonds 10_000, each material 1_000
ADMIN_MAX_COPIES = 10
ADMIN_MAX_GRANT_LINES = 10
ADMIN_MAX_REMOVALS = 50
ADMIN_NOTE_MAX_LENGTH = 500
MAX_STORED_BALANCE = 2_147_483_647                 // Postgres integer
ADMIN_CURRENCIES: readonly AdminCurrency[]         // gold, diamonds, then MATERIAL_IDS order
```

## Validation rules

| Rule | Where | Refusal |
|---|---|---|
| caller is an admin | `AdminGuard`, every admin route | 403 `ADMIN_ONLY` |
| `query` is a UUID or contains `@`, ≤ 320 characters | DTO + service | 400 `VALIDATION_FAILED` |
| target account exists | service, its own `FOR UPDATE` read of `player_states` | 404 `PLAYER_NOT_FOUND` |
| `requestId` is a UUID | DTO | 400 |
| `note` trimmed length 1–500 | DTO (`@Transform` trim) | 400 |
| at least one currency, grant or removal | service | 400 |
| currency known, direction known, each currency once | DTO + service | 400 |
| amount whole, ≥ 1 | DTO | 400 |
| amount ≤ `ADMIN_MAX_AMOUNT[currency]` | service (it knows the currency) | 400 |
| `baseId` in `ITEM_CATALOG`, rarity in `RARITIES`, level 0–15, copies 1–10, ≤ 10 lines | DTO + service | 400 |
| `removeItemIds` UUIDs, unique, ≤ 50 | DTO + service | 400 |
| each removed item belongs to the target | service, under the lock | 409 `ITEM_NOT_FOUND` |
| removal ≤ locked balance | service, under the lock | 409 `BALANCE_TOO_LOW` + details |
| balance + grant ≤ `MAX_STORED_BALANCE` | service, under the lock | 409 `BALANCE_TOO_HIGH` + details |
| `:accountId` is a UUID | `accountIdPipe` (like `runIdPipe`) | 400 `VALIDATION_FAILED`, `fields.accountId` |
| `before` cursor a positive integer | controller pipe | 400 `VALIDATION_FAILED`, `fields.before` |

## State transitions

- **Player version**: +1 per applied admin change (FR-016); a repeat (same `requestId`) changes nothing.
- **Item**: granted → (normal life: equip, upgrade, enhance, dismantle) → removed by admin, or dismantled by the player. A removed item's row is deleted; its ledger rows stay.
