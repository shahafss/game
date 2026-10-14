# Data Model: Phaser → Vue Boundary Cleanup

**Feature**: 004-bridge-cleanup. No persistent (save) data changes: `SaveFileV1`,
`MidRunSnapshot` and `SAVE_VERSION` are untouched. Everything below is in-memory message or
view data.

## HeroLoadout (new, `src/types/events.ts`)

The hero data Phaser needs, sent by Vue on `cmd:sync-loadout`.

| Field | Type | Source (Vue) | Used by Phaser for |
| --- | --- | --- | --- |
| `heroId` | `string` | `snapshot.selectedHeroId` | `Player` archetype at `create()` |
| `stats` | `CharacterStats` | `snapshot.stats` (hero base + level + gear + passive tree) | `Player` stats at `create()`; `applyStats` while waiting for start |
| `inventory` | `readonly Item[]` | `snapshot.inventory` (already a copy) | `updateAppearance` |
| `equipped` | `Partial<Record<EquipSlot, ItemId>>` | `snapshot.equipped` (selected hero) | `updateAppearance` |

Rules: sent on install and on every `useGameState` notification (same frequency as today's
`subscribe`). Phaser never mutates it.

## Run outcome (`run:ended` payload, extended)

| Field | Type | Change |
| --- | --- | --- |
| `survivedWaves` | `number` | — |
| `victory` | `boolean` | — |
| `stageId` | `StageId \| null` | — |
| `rewards` | `RunRewards` (`currency`, `items`, `xp`) | `xp` now computed with `heroXpForRun` |
| `killGold` | `number` (≥ 0) | **new**: the gold the meta side must add at run end |

## RunResult (new, `src/composables/useGameplaySync.ts`)

The applied outcome, as displayed by `RunResultModal`. Replaces the modal's private
`RunSummary` + `newlyUnlockedStages` state.

| Field | Type | Notes |
| --- | --- | --- |
| `seq` | `number` | +1 per applied outcome |
| `survivedWaves` | `number` | |
| `victory` | `boolean` | |
| `items` | `Item[]` | `rewards.items` |
| `gold` | `number` | `rewards.currency.gold ?? 0` |
| `diamonds` | `number` | `rewards.currency.diamonds ?? 0` |
| `passivePointsEarned` | `number` | `computePassivePointsReward` (moved from the modal) |
| `levelUpTo` | `number \| null` | level after if > level before, else `null` (cap → `null`) |
| `newlyUnlockedStageNames` | `string[]` | as computed by the modal today |

## Shared pure helpers (moved / new)

| Helper | New home | Old home |
| --- | --- | --- |
| `createItem`, `CreateItemOptions`, `rollRarityStats` | `src/data/itemFactory.ts` | `useGameState.ts` |
| `computePassiveBonus` | `src/data/passiveSkills.config.ts` | `useCharacterStats.ts` |
| `heroXpForRun`, `HERO_XP_PER_WAVE`, `HERO_XP_VICTORY_BONUS` | `src/data/heroes.config.ts` | inline in `RunScene.endRun()` and `ResumeRunModal` |
