# Contract changes: player and run API (feature 012)

Changes to the 007, 010 and 011 contracts ([011](../../011-enhancement-stones/contracts/player-api.md)). Everything not listed stays as it is. Types live in `src/types/api.ts`, `src/types/material.ts` and `src/types/currency.ts` (shared with the server).

## `MaterialCounts`

```ts
type MaterialId =
  | "scroll_low" | "scroll_medium" | "scroll_high" | "scroll_highest"
  | "enhancement_stone" | "purity_stone"
type MaterialCounts = Partial<Record<MaterialId, number>> // missing = 0; the server sends only non-zero keys
```

## `POST /runs` (start) and `POST /runs/:runId/resume`

```diff
  StartRunResponse { runId, seed, loadout, state
+   materialFactor: number } // research R17: 1, 0.75, 0.5625, … , floor 0.1; decided now from the locked player row and stored in runs.material_factor
  ResumeRunResponse { runId, seed
+   materialFactor: number } // the stored value; never recomputed
```

The factor scales every material chance of the run (kills and chests, all three kinds) on the client and the server, and every material limit.

## `PlayerStateDto`

```diff
- rareScrolls: number
- enhancementStones: number
- purityStones: number
+ materials: MaterialCounts // every count >= 0; stacks are derived by toMaterialStacks (research R2)
```

## `POST /player/actions` — `upgradeItem` (changed)

Server order; nothing is drawn or written on a refusal (010's order, with the scroll check now for every level):

1. Item exists and belongs to the account → else `409 ITEM_NOT_FOUND`.
2. Not locked by the active run → else `409 ITEM_IN_RUN`.
3. Below +15 → else `409 MAX_LEVEL`.
4. `gold >= step.gold` → else `409 NOT_ENOUGH_GOLD`.
5. `diamonds >= step.diamonds` → else `409 NOT_ENOUGH_DIAMONDS`.
6. `materials[scrollMaterialFor(item.rarity)] >= step.scrolls` → else `409 NOT_ENOUGH_SCROLLS` (message: "You need N <Rank> scroll(s)."). Scrolls of any other rank never count (FR-002).
7. Two rolls (success, level drop); one `upgrade` ledger entry with `goldDelta`, `diamondsDelta`, `materials: { [scrollMaterial]: -step.scrolls }`; write the item.

Result:

```diff
  { kind: "upgrade", success, previousLevel, newLevel, leveledDown,
-   spent: { gold, diamonds, rareScrolls } }
+   spent: { gold, diamonds, scrolls, scrollMaterial } }
```

A repeat of the same `requestId` returns the stored result and spends nothing (unchanged idempotency).

## `enhanceItem` / `resetItemOptions` (011, storage only)

Refusal order and codes unchanged. The stone checks read `materials.enhancement_stone` / `materials.purity_stone`; the ledger entry spends `materials: { enhancement_stone: -1 }` / `{ purity_stone: -1 }`.

## `dismantleItem`

Unchanged: gold and diamonds only, never materials (011 FR-019a).

## `POST /runs/:runId/claims`

```diff
- kind: "gear" | "elite" | "chest" | "stone" | "purity"
+ kind: "gear" | "elite" | "chest" | "stone" | "purity" | "scroll"
```

- `scroll`: one scroll picked up from a killed enemy; `index` = the run's k-th scroll drop. The server derives the rank with `rollScrollRank(createRng(deriveSeed(run.seed, "scroll:" + index)).next, stageNumberOf(run.stageId))`. Refused (`409 CLAIM_REFUSED`, review flag `claim_over_limit`, rule `scroll_index_over_limit`) when `index >= maxScrollDrops(stage, difficulty, wave, run.materialFactor)`; `stone`/`purity` limits use the same factor; the shared rules (wave reachable in time, within the stage, at most the survived waves of an ended run) apply as to every kind.
- `chest`: rolled with the run's drop scales (stage, difficulty, `material_factor`); every boss chest can hold a scroll; the roll's `scrollRank` (drawn last) and stones become `materials`.

Response:

```diff
  { items, gold, diamonds,
-   rareScrolls, enhancementStones, purityStones,
+   materials: MaterialCounts, // e.g. { scroll_medium: 1 } or { scroll_low: 1, enhancement_stone: 1 }
    repeat }
```

## `POST /runs/:runId/end` — `RunResultDto.loot`

```diff
  loot: { items, gold, diamonds,
-   rareScrolls, enhancementStones, purityStones }
+   materials: MaterialCounts } // summed over this run's claims written since 012
```

## Development tools (development builds only)

`POST /dev/player/grant`:

```diff
- rareScrolls?: number
- enhancementStones?: number
- purityStones?: number
+ materials?: MaterialCounts // each 0..DEV_MAX_AMOUNT; unknown keys → 400
```

`POST /dev/player/reset` zeroes every material (one `dev` ledger entry with the negated counts).

## Error codes

No new code. `NOT_ENOUGH_SCROLLS`'s player text (`playerMessages.ts`) becomes "You don't have enough scrolls of the rank this item needs."; the anvil names the rank itself (contracts/inventory-ui.md).
