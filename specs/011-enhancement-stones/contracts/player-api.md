# Contract changes: player and run API (feature 011)

Changes to [specs/007-server-owned-state/contracts/player-api.md](../../007-server-owned-state/contracts/player-api.md) and [specs/010-upgrades-plus-15/contracts/player-api.md](../../010-upgrades-plus-15/contracts/player-api.md). Everything not listed stays as it is. Types live in `src/types/api.ts`, `src/types/item.ts` and `src/types/character.ts` (shared with the server).

## `Item` (every place an item travels: state, claims, results, loadout)

```ts
options?: ItemOption[] // absent or [] = not enhanced; 1–3 entries with distinct kinds
```

The server sends `options` only when the item has some.

## `PlayerStateDto`

```ts
enhancementStones: number // >= 0
purityStones: number      // >= 0
```

## `HeroLoadout` (`StartRunResponse.loadout`, resume, `cmd:sync-loadout`)

```ts
effects: RunEffects // { lifesteal, freezeChance, goldBonus, skillCooldownReduction }, fractions
```

The server computes it at run start with the same pure functions as the client (research R3). `stats` already includes the stat and crit options.

## `POST /player/actions` — `enhanceItem` (new)

Request: `{ type: "enhanceItem", itemId }`. One locked transaction, idempotent by `requestId`, rate-limited and refused while a run is active on another device (`RUN_ACTIVE`), like every action.

Server order; nothing is drawn or written on a refusal:

1. Item exists and belongs to the account → else `409 ITEM_NOT_FOUND`.
2. Not locked by the active run → else `409 ITEM_IN_RUN`.
3. Slot is weapon, armor, helmet, gloves or boots → else `409 ITEM_NOT_ENHANCEABLE`.
4. Item has no options → else `409 ITEM_ALREADY_ENHANCED`.
5. `enhancementStones >= 1` → else `409 NOT_ENOUGH_STONES`.
6. `rollItemOptions(ROLL_SOURCE)`; one `enhance` ledger entry (`enhancementStonesDelta: -1`, `itemChange: "enhanced"`, details `{ options, rolls }`); write `items.options`.

Result:

```ts
{ kind: "enhance"; options: ItemOption[] }
```

## `POST /player/actions` — `resetItemOptions` (new)

Request: `{ type: "resetItemOptions", itemId }`. Same transaction rules.

1. `ITEM_NOT_FOUND`, 2. `ITEM_IN_RUN`, 3. `ITEM_NOT_ENHANCEABLE`, as above.
4. Item has options → else `409 ITEM_NOT_ENHANCED`.
5. `purityStones >= 1` → else `409 NOT_ENOUGH_PURITY_STONES`.
6. One `reset_options` ledger entry (`purityStonesDelta: -1`, `itemChange: "options_reset"`, details `{ removed }`); set `items.options = []`.

Result:

```ts
{ kind: "resetOptions" }
```

## `POST /player/actions` — `dismantleItem` (changed, FR-019a)

No roll is drawn. Result:

```ts
{ kind: "dismantle"; refund: { gold: number; diamonds: number } } // rareScrolls removed
```

## `POST /player/actions` — `upgradeItem`

Unchanged. The item's `options` are never written by an upgrade (FR-013).

## New error codes (`ApiErrorCode`, `src/data/playerMessages.ts`)

| Code | Player-facing message |
|---|---|
| `ITEM_NOT_ENHANCEABLE` | "Jewelry can't be enhanced." |
| `ITEM_ALREADY_ENHANCED` | "This item already has options. Reset it with a Purity Stone first." |
| `ITEM_NOT_ENHANCED` | "This item has no options to reset." |
| `NOT_ENOUGH_STONES` | "You need an Enhancement Stone." |
| `NOT_ENOUGH_PURITY_STONES` | "You need a Purity Stone." |

## `POST /runs/:runId/claims`

`RunClaim.kind` (and `RunClaimDto`'s `@IsIn`) gains `"stone"` and `"purity"`. Index counts per kind.

Checks for the new kinds, after the existing common checks (wave within the stage, reachable in the time played, at most the survived waves of an ended run):

- `stone`: `index < maxStoneDrops(stageId, difficulty, wave)` → else refused, flagged `claim_over_limit` / `stone_index_over_limit`.
- `purity`: `index < maxPurityDrops(stageId, difficulty, wave)` → else `purity_index_over_limit`.
- A boss wave's own enemies are the boss only, so a `stone`/`purity` claim at a boss wave counts no kills for that wave (the limit's flat allowance still covers it).

Grant: one stone of the kind, no roll. Chest claims additionally grant `enhancementStones`/`purityStones` from `rollChestLoot` (drawn last) and apply the run's `goldBonus` to the chest's gold.

```ts
interface RunClaimResponse {
  items: Item[]
  gold: number              // chest gold after the run's more-gold bonus
  diamonds: number
  rareScrolls: number
  enhancementStones: number // 0 or 1
  purityStones: number      // 0 or 1
  repeat: boolean
}
```

## `POST /runs/:runId/end`

The kill-gold limit becomes `floor(maxKillGold(stage, difficulty, survivedWaves) × (1 + loadout.effects.goldBonus))`, with the run's stored loadout (old rows: bonus 0). Nothing else changes.

## `RunResultDto.loot`

```ts
enhancementStones: number // summed over the run's claims (old rows: 0)
purityStones: number
```

## Dev endpoints (development builds only)

- `POST /dev/player/grant`: + `enhancementStones?`, `purityStones?` (0–`DEV_MAX_AMOUNT`); each `items[]` entry + `options?: ItemOption[]` (known kinds, distinct, `0 < value <= cap`; the item's slot must be enhanceable).
- `POST /dev/player/reset`: also zeroes both stones.
