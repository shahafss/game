# Data Model: Ranked Upgrade Scrolls and Materials as Inventory Items (feature 012)

## Shared types and rules (`src/types`, `src/data`, pure, synced to the server by `sync-shared.mjs`)

| Name | File | Shape | Notes |
|---|---|---|---|
| `ScrollRank` | `src/types/material.ts` (NEW) | `"low" \| "medium" \| "high" \| "highest"` | FR-001 |
| `MaterialId` | `src/types/material.ts` | `"scroll_low" \| "scroll_medium" \| "scroll_high" \| "scroll_highest" \| "enhancement_stone" \| "purity_stone"` | Same strings in DB and ledger (R1). |
| `MaterialCounts` | `src/types/material.ts` | `Partial<Record<MaterialId, number>>` | Missing = 0. Signed in ledger deltas, ≥ 0 elsewhere. |
| `MaterialStack` | `src/types/material.ts` | `{ material: MaterialId; count: number; key: string }` | `count` 1–5; `key` = `${material}#${position}`. |
| `MaterialDefinition` | `materials.config.ts` (NEW) | `{ id; kind: "scroll" \| "stone"; rank?: ScrollRank; name; icon; description; uses; sources }` | Player-facing texts (FR-011). |
| `MATERIALS` | `materials.config.ts` | `readonly MaterialDefinition[]`, 6 rows | Display order (FR-010): Low, Medium, High, Highest, Enhancement Stone, Purity Stone. |
| `MATERIAL_IDS` | `materials.config.ts` | `readonly MaterialId[]` | Same order; the DB check uses the same list. |
| `SCROLL_RANK_BY_RARITY` | `materials.config.ts` | `{ common: "low", uncommon: "low", rare: "medium", epic: "high", legendary: "highest" }` | FR-001 |
| `MATERIAL_STACK_SIZE` | `materials.config.ts` | `5` | FR-009 |
| `scrollMaterialFor(rarity)` | `materials.rules.ts` (NEW) | `MaterialId` | `scroll_${SCROLL_RANK_BY_RARITY[rarity]}` |
| `toMaterialStacks(counts)` | `materials.rules.ts` | `MaterialStack[]` | Per material in `MATERIALS` order: ⌊n/5⌋ stacks of 5, then n mod 5 if > 0 (R2). |
| `addMaterials(a, b)` | `materials.rules.ts` | `MaterialCounts` | Sum; keys with 0 dropped. |
| `UpgradeStep.scrolls` | `upgrade.config.ts` | `1 \| 2 \| 3` | Replaces `rareScrolls`: +1–5 → 1, +6–10 → 2, +11–15 → 3 (FR-003). |
| `UpgradeCost` | `upgrade.rules.ts` | `{ gold; diamonds; scrolls; scrollMaterial: MaterialId }` | `rareScrolls` removed (R5). |
| `DropMaterialKind` | `src/types/material.ts` | `"scroll" \| "stone" \| "purity"` | Drop model kinds; a scroll's rank is drawn separately (R8). |
| `MATERIAL_BUDGET_STAGE_1` | `materialDrops.config.ts` (NEW) | `{ scroll: 0.18, stone: 0.11, purity: 0.022 }` | Expected drops of a full normal stage-1 run (R7, R18). |
| `MATERIAL_CURVE_LEVELLING` | `materialDrops.config.ts` | `20` | `stageCurve` (R7). |
| `HARD_MATERIAL_MULTIPLIER` | `materialDrops.config.ts` | `1.5` | Hard budget per run (R7). |
| `MATERIAL_ARCHETYPE_WEIGHT` | `materialDrops.config.ts` | `{ grunt: 1, runner: 1, brute: 3, caster: 3, elite: 20, boss: 2000 }` | Boss weight = its chest's share (answer A). |
| `MATERIAL_WAVE_GROWTH` | `materialDrops.config.ts` | `1.02` | 011's growth per wave. |
| `PURITY_CHANCE_DIVISOR` | moved from `loot.config.ts` | `5` | Purity budget = stone / 5 (documents the 0.022). |
| `SCROLL_RANK_ODDS_STAGE_1` / `SCROLL_RANK_ODDS_LIMIT` / `SCROLL_RANK_LEVELLING` | `materialDrops.config.ts` | `{ low: 0.85, medium: 0.11, high: 0.035, highest: 0.005 }` / `{ 0.40, 0.30, 0.20, 0.10 }` / `20` | FR-005b (R8). |
| `MATERIAL_FACTOR_FULL_STAGES` / `MATERIAL_FACTOR_STEP` / `MATERIAL_FACTOR_FLOOR` | `materialDrops.config.ts` | `2` / `0.75` / `0.1` | FR-005c (R17). |
| `stageCurve(stageNumber)` | `materialDrops.rules.ts` (NEW) | `number` | `(1 − e^(−s/20)) / (1 − e^(−1/20))`; 1 on stage 1, ≈ 20.5 limit. |
| `materialBudget(kind, stageNumber, difficulty)` | `materialDrops.rules.ts` | `number` | R7. |
| `stageWaveTable(stageId, difficulty)` | `materialDrops.rules.ts` | `WaveDefinition[]` | Waves 1..`waveCount` via `effectiveWaveDefinition`. |
| `materialDropScales(stageNumber, waves, difficulty, factor)` | `materialDrops.rules.ts` | `MaterialDropScales = Record<DropMaterialKind, number>` | Budget × factor ÷ expected weight of `waves`; built once per run. |
| `materialDropChance(scales, kind, archetype, wave)` | `materialDrops.rules.ts` | `number` in [0, 1] | `min(1, scale × weight × 1.02^(wave−1))`; per non-boss kill, and the boss chest's draw. |
| `scrollRankOdds(stageNumber)` | `materialDrops.rules.ts` | `Record<ScrollRank, number>` | Sums to 1 (R8). |
| `rollScrollRank(rng, stageNumber)` | `materialDrops.rules.ts` | `ScrollRank` | Exactly one draw, cumulative Low → Highest. |
| `materialFactor(stageNumber, highestUnlockedStageNumber)` | `materialDrops.rules.ts` | `number` in [0.1, 1] | R17. |
| `highestUnlockedStageNumber(unlocked)` | `materialDrops.rules.ts` | `number` | Largest `stageNumberOf` (1 for an empty list). |
| `STONE_BASE_CHANCE`, `STONE_ARCHETYPE_MULTIPLIER`, `STONE_WAVE_GROWTH`, `STONE_STAGE_GROWTH`, `RARE_SCROLL_CHEST_CHANCES`, `stoneDropChance`, `purityDropChance` | `loot.config.ts` / `loot.rules.ts` | removed | Replaced by the model above. |
| `ChestRoll` | `loot.rules.ts` | `rareScrolls` → `scrollRank: ScrollRank \| null`; `enhancementStones`, `purityStones` unchanged | Scroll hit for every boss chest at the old draw position; rank drawn last, only on a hit (R10). |
| `rollChestLoot(wave, isBoss, rng, scales, stageNumber)` | `loot.rules.ts` | `ChestRoll` | `scales` replace the stone chances; items/gold/diamonds draws unchanged. |
| `chestMaterials(roll)` | `loot.rules.ts` | `MaterialCounts` | Shared mapping for both chest callers. |
| `maxScrollDrops` / `maxStoneDrops` / `maxPurityDrops` `(stageId, difficulty, upToWave, factor)` | `runLimits.ts` | `number` | `maxMaterialDrops` fed by `materialDropScales` (R9). |
| `RUN_STREAM_NAMES` | `runRandom.ts` | `+ "scrollDrops"` | Optional on restore. |
| `CurrencyDelta` | `src/types/currency.ts` | `rareScrolls`, `enhancementStones`, `purityStones` removed | Materials travel as `MaterialCounts`. |
| `PlayerMessage` codes | `playerMessages.ts` | `NOT_ENOUGH_SCROLLS` text: "the rank this item needs" | No new code; the anvil names the rank. |

## Server storage (migration `0004`, `npm --prefix server run db:generate`, then edited; R4)

| Table | Change | Constraint |
|---|---|---|
| `player_materials` (NEW) | `account_id uuid` FK `accounts(id)` on delete cascade, `material text`, `count integer NOT NULL` | PK `(account_id, material)`; `player_materials_count_check`: `count >= 0`; `player_materials_material_check`: `material IN (six ids)` |
| `player_states` | drop `rare_scrolls`, `enhancement_stones`, `purity_stones` and their three checks | after the reset entry |
| `runs` | + `material_factor double precision NOT NULL DEFAULT 1`, check `runs_material_factor_check`: `material_factor >= 0.1 AND material_factor <= 1` | Set at run start (R17); existing rows read 1. |
| `ledger_entries` | + `material_deltas jsonb NOT NULL DEFAULT '{}'` (`MaterialCounts`); `reason` check + `'materials_reset'` | old `rare_scrolls_delta`, `enhancement_stones_delta`, `purity_stones_delta` **kept** (history), never written again |
| `run_claims` | kind check + `'scroll'`; `granted` jsonb + `materials?: MaterialCounts` | Old rows' `rareScrolls`/`enhancementStones`/`purityStones` ignored (R14). |

Migration order: create `player_materials` → add `material_deltas` and the reason value → insert one `materials_reset` entry per account with a non-zero old balance (negated values in the old delta columns) → drop the three columns → extend the claim kind check → add `runs.material_factor` with its check.

## Ledger entries written by this feature

| Event | `reason` | Deltas | `itemChange` | `details` |
|---|---|---|---|---|
| Upgrade attempt | `upgrade` | `−gold`, `−diamonds`, `materials: { scroll_<rank>: −1/−2/−3 }` | `upgraded` / `downgraded` / `upgrade_failed` | as 010 + `scrollMaterial` |
| Enhance | `enhance` | `materials: { enhancement_stone: −1 }` | `enhanced` | as 011 |
| Reset options | `reset_options` | `materials: { purity_stone: −1 }` | `options_reset` | as 011 |
| Scroll picked up | `run_loot` | `materials: { scroll_<rank>: +1 }` | — | `{ kind: "scroll", index, wave, material }` |
| Stone / Purity picked up | `run_loot` | `materials: { enhancement_stone \| purity_stone: +1 }` | — | as 011 |
| Boss chest | `run_loot` | gold, diamonds, `materials` from `chestMaterials` | — | as 011 |
| Migration reset | `materials_reset` | old delta columns = −old balances | — | `{ feature: "012" }` |
| Dev grant / reset | `dev` | any `materials` | — | as today |

## API shapes (details in [contracts/player-api.md](contracts/player-api.md))

- `PlayerStateDto`: `rareScrolls`, `enhancementStones`, `purityStones` → `materials: MaterialCounts`.
- `ActionResultDto` upgrade `spent`: `{ gold, diamonds, scrolls, scrollMaterial }`.
- `StartRunResponse` / `ResumeRunResponse`: + `materialFactor: number`.
- `RunClaim.kind`: + `"scroll"`. `RunClaimResponse` and `RunResultDto.loot`: the three numbers → `materials: MaterialCounts`.
- `DevGrantRequest`: the three numbers → `materials?: MaterialCounts`.

## Client state (`useGameState`)

- `state.materials: Record<MaterialId, number>` (all six keys) replaces the three counters; `applyServerState` fills it from `dto.materials` (missing = 0).
- `canAfford(delta, materials?)`; `mergeRunGrant(items, gold, diamonds, materials)`.
- `useInventory`: `tab: "gear" | "materials"` (default `gear`), `materialStacks` computed; `InventoryFilter`/`setFilter` removed.

## Run state (Phaser, saved for resume)

- `GearDropKind` + `"scroll"`; a scroll drop carries no item.
- `MidRunSnapshot` + `nextScrollDropIndex` (missing = 0).
- Active run record (`usePersistence`) + `materialFactor` (missing = 1); `cmd:start-run` payload + `materialFactor`; the run's `MaterialDropScales` built once at start (`buildRunRandomWiring`) and passed to `GearDropSystem` and `BossDirector`.
- `LootSnapshot` + `ScrollLootSnapshot = { type: "scroll"; dropIndex; wave; x; y }`.
- `RunLootSnapshot`: `enhancementStones`/`purityStones` → `materials: MaterialCounts` (an older snapshot's two numbers are mapped on restore).
- `run:loot-collected`: `enhancementStones?`/`purityStones?` → `materials?: MaterialCounts`.

## Stack rules (FR-009), as properties of `toMaterialStacks`

```text
count 0            → no stack
count 1..5         → [count]
count 12           → [5, 5, 2]
gain from 12 to 13 → [5, 5, 3]   (the partial stack grew)
spend 3 from 6     → [3]         ([5, 1] → the 1 empties first, then 2 from the 5)
at most one partial stack per material, always last
```
