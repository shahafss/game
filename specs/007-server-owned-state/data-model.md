# Data Model: Server-Owned Player State (feature 007)

Server tables are added to `server/src/db/schema.ts` (Drizzle) with a new generated migration. As in feature 006, timestamps have no database defaults: services write every value from `CLOCK`. Every table references `accounts(id) ON DELETE CASCADE` (R15).

Spec terms map to these tables: the spec's "change record" is `ledger_entries`, and its "refusal record" is `review_flags`.

## Server tables

### `player_states` (one row per account)

| Column | Type | Rules |
|---|---|---|
| `account_id` | uuid PK, FK → accounts | Created in the same transaction as the account (guest or register) |
| `gold` | integer | `CHECK (gold >= 0)` |
| `diamonds` | integer | `CHECK (diamonds >= 0)` |
| `passive_points` | integer | `CHECK (passive_points >= 0)` |
| `highest_wave` | integer | `>= 0`; only increases |
| `selected_hero_id` | text | One of the heroes in `heroes.config.ts` |
| `selected_stage_id` | text | Must be in `unlocked_stages` |
| `selected_difficulty` | text | `'normal' \| 'hard'` (the `Difficulty` type) |
| `unlocked_stages` | jsonb `StageId[]` | Starts as `[stage_1]`; only grows; changed only by the stage rules |
| `hero_progression` | jsonb `Record<heroId, { xp }>` | The level is always derived from XP (`heroLevelFromXp`) and never stored |
| `skill_tree` | jsonb `Record<heroId, Record<nodeId, true>>` | Changed only by `unlockSkillNode` |
| `progressed_at` | timestamptz, nullable | Set by `LedgerService` on the first ledger change other than `account_created` (earned or spent anything; starting a run alone doesn't count); drives `hasProgress`; only the dev reset (`/dev/player/reset`) clears it (user decision 2026-10-18) |
| `version` | bigint, `NOT NULL DEFAULT 0` | Increased by 1 in every successful write transaction (every successful action, including no-ops, plus run start, claims, end, abandon, expiry and dev). The row is locked `FOR UPDATE` first, so versions follow the server's real order. A repeated `requestId` changes nothing and doesn't increase it; it returns the stored result with the current state (contracts/player-api.md "Repeats"). |
| `updated_at` | timestamptz | Set on every change |

**Starting state** (FR-020): the values from today's `createEmptySave()`. That's 0 currencies and 0 passive points, `DEFAULT_HERO_ID`, `stage_1` unlocked and selected, `normal` difficulty, empty maps. It comes with one ledger entry, reason `account_created`, with zero deltas.

### `items`

| Column | Type | Rules |
|---|---|---|
| `id` | uuid PK | Created by the server (`randomUUID`); it's the client's `ItemId` |
| `account_id` | uuid FK | Owner |
| `base_id` | text | Must exist in `items.catalog.ts` |
| `slot` | text | The base's slot |
| `rarity` | text | `Rarity` |
| `level` | integer | `0..MAX_ITEM_LEVEL` (CHECK) |
| `invested_diamonds` | integer | `>= 0` |
| `base_stats` | jsonb `StatBlock` | Computed by `createItem` at creation |
| `weapon_type` | text, nullable | From the base |
| `equipped_hero_id` | text, nullable | The hero wearing it, or null |
| `created_at` | timestamptz | |
| `source` | text | `'gear_drop' \| 'chest' \| 'dev'` |

**Indexes:** `(account_id)`, and a **partial unique index** on `(account_id, equipped_hero_id, slot) WHERE equipped_hero_id IS NOT NULL`. So a hero has at most one item per slot, and an item is equipped by at most one hero by construction.

### `runs`

| Column | Type | Rules |
|---|---|---|
| `id` | uuid PK | |
| `account_id` | uuid FK | |
| `status` | text | `'active' \| 'ended' \| 'abandoned'` |
| `end_reason` | text, nullable | `'victory' \| 'death' \| 'surrender' \| 'abandoned' \| 'expired'` |
| `hero_id` | text | Selected hero at start |
| `loadout` | jsonb | Snapshot of equipped items (ids, base, rarity, level, stats) at start; never changes |
| `stage_id` | text | Unlocked at start |
| `difficulty` | text | |
| `seed` | text | 32 hex characters (128 bits), made by the server |
| `device_key` | uuid | From the starting install's `X-Device-Key` header (R6) |
| `dev` | boolean, not null | `true` only for dev runs, which are accepted only while the dev module is active (R13); dev runs skip the plausibility limits |
| `started_at` | timestamptz | |
| `last_activity_at` | timestamptz | Updated by claims, pings and resume |
| `ended_at` | timestamptz, nullable | |
| `result` | jsonb, nullable | `RunResultDto` as granted |

**Indexes:** a **partial unique index** on `(account_id) WHERE status = 'active'` (one active run per account, FR-014), and an index on `(status, last_activity_at)` for the expiry sweep.

**Status transitions** (allowed; anything else is refused):

```text
active ──end(victory|death|surrender)──▶ ended
active ──abandon (other device)─────────▶ abandoned (end_reason 'abandoned')
active ──24 h without activity──────────▶ abandoned (end_reason 'expired')
```

### `run_claims`

| Column | Type | Rules |
|---|---|---|
| `run_id` | uuid FK → runs (cascade) | |
| `kind` | text | `'gear' \| 'elite' \| 'chest'` (CHECK) |
| `claim_key` | integer | The drop index within that kind: regular, elite and chest drops each have their own counter (R3) |
| `wave` | integer | The wave the drop came from: for a chest, the wave the boss died in |
| `account_id` | uuid FK | Denormalized, for deletion and queries |
| `granted` | jsonb | `{ itemIds, gold, diamonds }` |
| `created_at` | timestamptz | |

**Primary key:** `(run_id, kind, claim_key)`, which makes claims idempotent (R6). A repeat returns the stored `granted` value.

### `ledger_entries` (append-only)

| Column | Type | Rules |
|---|---|---|
| `id` | bigserial PK | |
| `account_id` | uuid FK | |
| `gold_delta` | integer | May be 0 |
| `diamonds_delta` | integer | |
| `passive_points_delta` | integer | |
| `item_id` | uuid, nullable | No FK, so the record survives a dismantle |
| `item_change` | text, nullable | `'created' \| 'upgraded' \| 'downgraded' \| 'upgrade_failed' \| 'dismantled' \| 'removed'` (`removed` only by dev reset) |
| `reason` | text | `'account_created' \| 'run_loot' \| 'run_end' \| 'run_surrender' \| 'upgrade' \| 'dismantle' \| 'skill_node' \| 'dev'` |
| `run_id` | uuid, nullable | **No FK** (like `item_id`), so deleting runs (dev reset) never touches the ledger |
| `request_id` | uuid, nullable | The action's `requestId` |
| `details` | jsonb, nullable | For example `{ fromLevel, toLevel, roll }` or `{ capped: true }` |
| `created_at` | timestamptz | |

**Invariants** (checked by `assertLedgerBalanced`):
- `player_states.gold = Σ gold_delta`, and the same for diamonds and passive points.
- Live items = items `created` minus items `dismantled` or `removed`.
- No row is ever updated or deleted except by account deletion.

### `action_requests`

| Column | Type | Rules |
|---|---|---|
| `account_id` | uuid FK | |
| `request_id` | uuid | Made by the game for each attempt; reused on retry |
| `kind` | text | `'action' \| 'run_start' \| 'run_end' \| 'run_abandon'` |
| `result` | jsonb | The stored result, returned again on a repeat |
| `created_at` | timestamptz | Rows older than 7 days are deleted |

**Primary key:** `(account_id, request_id)`.

### `review_flags`

| Column | Type | Rules |
|---|---|---|
| `id` | bigserial PK | |
| `account_id` | uuid FK | |
| `run_id` | uuid, nullable | **No FK** (same reason) |
| `reason` | text | `'claim_over_limit' \| 'claim_rule' \| 'end_over_limit' \| 'end_rule' \| 'duration'` |
| `details` | jsonb | What was claimed, what was granted, and the limits |
| `created_at` | timestamptz | |

Written in the same transaction as the cut-back grant. Reviewing them is a later feature (moderation tools).

## Shared types (`src/types/api.ts`, used by both sides)

- **`PlayerStateDto`** `{ gold, diamonds, passivePoints, highestWave, selectedHeroId, selectedStageId, selectedDifficulty, unlockedStages, heroProgression: Record<heroId, { xp, level }>, skillTree, inventory: Item[], heroEquipment: Record<heroId, Partial<Record<EquipSlot, ItemId>>>, activeRunRef: { runId, sameDevice, lockedItemIds: ItemId[] } | null, hasProgress: boolean, version: number }`. `lockedItemIds` are the items the active run's claims granted that still exist (from `run_claims.granted`); they can't be equipped, upgraded or dismantled while the run is active (FR-010a). `version` is `player_states.version`; the client applies a state only when its version is higher than the last one it applied. These are API names. `hasProgress` mirrors the account's flag, so every state response keeps the client's copy current (FR-019a). `applyServerState` maps them onto the client's existing `state` fields (for example `selectedStageId` → `state.selectedStage`), so components keep the names they use today (R8). The name `activeRunRef` avoids a clash with the client's `state.activeRun` snapshot.
- **`PlayerAction`**, a union:
  - `{ type: "equip", itemId, heroId }` (moves the item from another hero if needed; replaces the hero's current item in that slot)
  - `{ type: "unequip", heroId, slot }`
  - `{ type: "selectHero", heroId }`
  - `{ type: "selectStage", stageId }`
  - `{ type: "selectDifficulty", difficulty }`
  - `{ type: "unlockSkillNode", heroId, nodeId }`
  - `{ type: "upgradeItem", itemId }`
  - `{ type: "dismantleItem", itemId }`
- **`ActionResultDto`**: for an upgrade, `{ kind: "upgrade", success, previousLevel, newLevel, leveledDown, diamondsSpent }`; for a dismantle, `{ kind: "dismantle", refund }`; otherwise `{ kind: "ok" }`.
- **`StartRunRequest`** `{ requestId, stageId, difficulty, dev?: boolean }`. **`StartRunResponse`** `{ runId, seed, loadout: HeroLoadout, state: PlayerStateDto }`.
- **`RunClaim`** `{ kind: "gear" | "elite" | "chest", index, wave }`. **`RunClaimResponse`** `{ items: Item[], gold, diamonds, repeat }`. A chest claim returns all of the chest's items, gold and diamonds (R6). `repeat: true` means the grant was already made by an earlier copy of this claim, so the client must not add it again.
- **`EndRunRequest`** `{ requestId, outcome, survivedWaves, killGold }`. **`RunResultDto`** `{ outcome, survivedWaves, heroXp, killGold, passivePointsEarned, levelBefore, levelAfter, newlyUnlockedStageIds, loot: { items: Item[], gold, diamonds }, capped }`. `loot` is everything the run's claims granted (server ids).
- **`AccountDto`** (from 006; it's the `account` in `AccountResponse` and `TokenPairResponse`) gains `hasProgress: boolean`.
- **Error details (2026-10-18, R17):** `ApiErrorDetailsByCode` gains `RUN_NOT_ACTIVE: { reason?: RunEndReason }`; `RunEndReason` (`RunEndOutcome | "abandoned" | "expired"`) moves from `server/src/db/schema.ts` to `src/types/api.ts` next to `RunEndOutcome`, and the server imports it through `@/types`.
- **New error codes** in `ApiErrorCode`: `RUN_ACTIVE`, `RUN_NOT_RESUMABLE`, `RUN_NOT_ACTIVE`, `RUN_OTHER_DEVICE`, `CLAIM_REFUSED`, `NOT_ENOUGH_DIAMONDS`, `NOT_ENOUGH_POINTS`, `ITEM_NOT_FOUND`, `ITEM_IN_RUN`, `NODE_LOCKED`, `STAGE_LOCKED`, `MAX_LEVEL`, `INVALID_ACTION`.

## Client local records (`usePersistence`)

| Key | Type | Notes |
|---|---|---|
| `gem-survivor.auth.v1` | `AuthRecordV1` | `welcomeSeen` removed; `guestReminderSeen: boolean` added (default `false`) |
| `gem-survivor.tokens.v1` | `TokenSetV1` | Gains `accountId: string \| null` (FR-023), saved atomically with the tokens; a set without a valid one loads as `null` (unknown) and gains it on its next refresh (TokenStore) |
| `gem-survivor.pending-logout.v1` | Unchanged | |
| `gem-survivor.device.v1` | `DeviceRecordV1 { version: 1, deviceKey }` | New. Created once; sent only as the `X-Device-Key` header; never used for identity |
| `gem-survivor.active-run.v1` | `ActiveRunRecordV1 { version: 1, accountId, runId, seed, status: "running" \| "ending", snapshot: MidRunSnapshot \| null, pendingClaims: RunClaim[], confirmedClaimKeys: string[], pendingEnd: EndRunRequest \| null }` | New. Written on every claim emission and at `run:ended` (not only by the heartbeat), so nothing collected is lost (FR-015a). A record with `status: "ending"` is never offered for resume; its `pendingEnd` is retried with the same `requestId`. It's deleted only after the server answered the end report (or refused it as expired). If `accountId` differs from the signed-in account, it's ignored and deleted |
| `gem-survivor.save.v1` | **Legacy** | Read only to decide whether to show `FreshStartNotice`, then deleted on dismissal |

## `MidRunSnapshot` changes

- **Adds** `rngState: Record<RunStreamName, RngState>`, `nextGearDropIndex`, `nextEliteDropIndex` and `nextChestIndex` (R3).
- **`GearLootSnapshot` adds** `dropKind: "gear" | "elite" | "chestSpill"`, `dropIndex` and `wave`. A `chestSpill` drop was already granted with its chest and is visual only.
- **`ChestLootSnapshot` adds** `chestIndex` and `wave` (the wave the boss died in).
- **Keeps** `collectedLoot` (feature 005): Phaser still records the loot it rolled, for the pause, resume and result lists. Its contents equal the server's grants, because both use the same seeded rolls. `collectedGold` stays too: it's the kill gold so far, used for surrender.
- `normalizeSave` is removed together with `SaveFileV1`. `ActiveRunRecordV1` gets its own small validator: a record that fails it is deleted, and nothing is resumed.

## Removed client types and modules

- `SaveFileV1`, `SAVE_VERSION`, `createEmptySave`, `isSaveFileV1`, `normalizeSave` (`src/types/save.ts` keeps `MidRunSnapshot` and related run types).
- `loadSave`, `persistSave`, `wipeSave`, `createDebouncedSaver`, `installSaveOnHide`, `flushSave` and `resetProgress`.
