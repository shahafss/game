# Data Model: Enhancement Stones and the Blacksmith Redesign (feature 011)

## Shared rules (`src/data`, pure, synced to the server by `sync-shared.mjs`)

| Name | File | Shape | Notes |
|---|---|---|---|
| `ItemOptionKind` | `src/types/item.ts` | `"atkPct" \| "hpPct" \| "defPct" \| "attackSpeedPct" \| "moveSpeedPct" \| "pickupRadiusPct" \| "critChance" \| "critDmg" \| "lifesteal" \| "freezeChance" \| "goldBonus" \| "skillCooldown"` | 12 kinds (FR-004). |
| `ItemOption` | `src/types/item.ts` | `{ kind: ItemOptionKind; value: number }` | `value` in the table's units: percent, or points for crit. |
| `Item.options` | `src/types/item.ts` | `options?: readonly ItemOption[]` | Absent or `[]` = not enhanced; 1–3 entries, distinct kinds. |
| `ItemOptionDefinition` | `itemOptions.config.ts` | `{ kind; group: "stat" \| "effect"; min; max; step; cap; label }` | |
| `ITEM_OPTIONS` | `itemOptions.config.ts` | `readonly ItemOptionDefinition[]`, 12 rows | Exactly the FR-004 table (below). |
| `OPTION_COUNT_CHANCES` | `itemOptions.config.ts` | `[0.65, 0.27, 0.08]` | Chances of 1, 2, 3 options. |
| `ENHANCEABLE_SLOTS` | `itemOptions.config.ts` | `= CLASS_SET_SLOTS` | weapon, armor, helmet, gloves, boots. |
| `formatItemOption(option)` | `itemOptions.config.ts` | `string` | Player-facing line, e.g. "+7% Attack". |
| `isEnhanceable(item)` / `hasOptions(item)` | `itemOptions.rules.ts` | `boolean` | |
| `rollItemOptions(rng)` | `itemOptions.rules.ts` | `{ options: ItemOption[]; rolls: number[] }` | Draws `1 + 2 × count` (research R2). |
| `ItemOptionTotals` | `itemOptions.rules.ts` | `Record<ItemOptionKind, number>` | Summed over equipped items, each capped. |
| `computeItemOptionTotals(inventory, equipped)` | `itemOptions.rules.ts` | `ItemOptionTotals` | |
| `applyItemOptionsToStats(stats, totals)` | `itemOptions.rules.ts` | `CharacterStats` | Stat % multiply; crit points add as /100; only the stats an option changes are rounded to 2 decimals (a hero without options keeps exact numbers). |
| `RunEffects` | `src/types/character.ts` | `{ lifesteal; freezeChance; goldBonus; skillCooldownReduction }` | Fractions (0.008 = 0.8%). |
| `NO_RUN_EFFECTS` | `src/types/character.ts` | all 0 | Default for old `runs.loadout` rows. |
| `computeRunEffects(totals)` | `itemOptions.rules.ts` | `RunEffects` | |
| `lifestealHeal(damage, lifesteal)` | `itemOptions.rules.ts` | `number` | `damage × lifesteal`, unrounded. |
| `rollFreeze(rng, chance)` | `itemOptions.rules.ts` | `boolean` | Draws only when `chance > 0`. |
| `FREEZE_DURATION_MS` | `itemOptions.config.ts` | `1500` | FR-012. |
| `effectiveSkillCooldownMs(baseMs, reduction)` | `itemOptions.rules.ts` | `number` | `round(baseMs × (1 − reduction))`. |
| `applyGoldBonus(gold, bonus)` | `itemOptions.rules.ts` | `number` | `round(gold × (1 + bonus))`. |
| `StatsContext.ignoreItemOptions` | `characterStats.rules.ts` | `boolean?` | For the breakdown's `fromOptions` column. |
| `computeCharacterStats` | `characterStats.rules.ts` | unchanged signature | Applies options last (research R3). |
| `goldForKill(goldValue, wave, goldBonus = 0)` | `loot.rules.ts` | `number` | Same result as today when the bonus is 0. |
| `STONE_BASE_CHANCE` | `loot.config.ts` | `0.000046` | Research R5. |
| `STONE_ARCHETYPE_MULTIPLIER` | `loot.config.ts` | `{ grunt: 1, runner: 1, brute: 3, caster: 3, elite: 20, boss: 300 }` | FR-008. |
| `STONE_WAVE_GROWTH` / `STONE_STAGE_GROWTH` | `loot.config.ts` | `1.02` / `1.05` | Research R5; FR-008 (accepted 2026-10-21). |
| `PURITY_CHANCE_DIVISOR` | `loot.config.ts` | `5` | FR-007. |
| `stoneDropChance(archetype, wave, stageNumber)` | `loot.rules.ts` | `number` | Base × multiplier × growth. |
| `purityDropChance(archetype, wave, stageNumber)` | `loot.rules.ts` | `number` | `stoneDropChance / 5`. |
| `ChestRoll` | `loot.rules.ts` | `+ enhancementStones: number; purityStones: number` | 0 or 1 each; boss chests only. |
| `rollChestLoot(wave, isBoss, rng, stageNumber)` | `loot.rules.ts` | `ChestRoll` | Stone then Purity drawn after the scroll draw (R7). |
| `stageNumberOf(stageId)` | `stages.config.ts` | `number` | 1-based position in `STAGES`. |
| `maxStoneDrops` / `maxPurityDrops` | `runLimits.ts` | `(stageId, difficulty, upToWave) → number` | Research R6. |
| `RUN_STREAM_NAMES` | `runRandom.ts` | `+ "stoneDrops", "effects"` | New streams optional on restore (R13). |
| `DismantleRefund` | `upgrade.rules.ts` | `{ gold; diamonds }` | `rareScrolls` removed (FR-019a). |
| `dismantle(item)` | `upgrade.rules.ts` | `DismantleRefund` | The scroll roll parameter is removed. |
| removed | `upgrade.config.ts` | `DISMANTLE_RARE_SCROLL_CHANCE`, `isDismantleScrollEligible` | FR-019a. |

### The option table (`ITEM_OPTIONS`, FR-004)

| kind | group | min | max | step | cap | label |
|---|---|---|---|---|---|---|
| `atkPct` | stat | 4 | 10 | 1 | 30 | Attack |
| `hpPct` | stat | 4 | 10 | 1 | 30 | Max HP |
| `defPct` | stat | 4 | 10 | 1 | 30 | Defense |
| `attackSpeedPct` | stat | 2 | 6 | 1 | 20 | Attack speed |
| `moveSpeedPct` | stat | 2 | 5 | 1 | 15 | Move speed |
| `pickupRadiusPct` | stat | 5 | 15 | 1 | 40 | Pickup radius |
| `critChance` | effect | 1 | 3 | 1 | 10 | Crit chance (points) |
| `critDmg` | effect | 5 | 15 | 1 | 50 | Crit damage (points) |
| `lifesteal` | effect | 0.5 | 1.5 | 0.1 | 5 | Lifesteal (% of damage dealt) |
| `freezeChance` | effect | 2 | 5 | 1 | 15 | Freeze on hit (% chance, 1.5 s, bosses immune) |
| `goldBonus` | effect | 5 | 15 | 1 | 40 | More gold (% of run gold) |
| `skillCooldown` | effect | 3 | 8 | 1 | 25 | Skill cooldown (% shorter) |

## Server storage (migration `0003`, `npm --prefix server run db:generate`)

| Table | Change | Constraint |
|---|---|---|
| `player_states` | + `enhancement_stones integer NOT NULL DEFAULT 0`, + `purity_stones integer NOT NULL DEFAULT 0` | `player_states_enhancement_stones_check`, `player_states_purity_stones_check`: `>= 0` |
| `items` | + `options jsonb NOT NULL DEFAULT '[]'` (`ItemOption[]`) | — |
| `ledger_entries` | + `enhancement_stones_delta integer NOT NULL DEFAULT 0`, + `purity_stones_delta integer NOT NULL DEFAULT 0` | `item_change` check + `enhanced`, `options_reset`; `reason` check + `enhance`, `reset_options` |
| `run_claims` | kind check + `stone`, `purity`; `granted` jsonb + optional `enhancementStones`, `purityStones` | Missing = 0 (rows before 011). |
| `runs.loadout` (jsonb `HeroLoadout`) | + `effects: RunEffects` | Missing = `NO_RUN_EFFECTS` (rows before 011). |

Existing items keep `options = []`. Existing balances are untouched.

## Ledger entries written by this feature

| Event | `reason` | Deltas | `itemChange` | `details` |
|---|---|---|---|---|
| Enhance | `enhance` | `enhancementStones −1` | `enhanced` | `{ options, rolls }` |
| Reset | `reset_options` | `purityStones −1` | `options_reset` | `{ removed }` (the options lost) |
| Stone picked up | `run_loot` | `enhancementStones +1` or `purityStones +1` | — | `{ kind, index, wave }` |
| Boss chest | `run_loot` | as today `+ enhancementStones`, `+ purityStones` (0 or 1 each); gold after the more-gold bonus | — | `{ kind, index, wave }` |
| Dismantle | `dismantle` | `+gold`, `+diamonds` (no scroll) | `dismantled` | `{ baseId, rarity, level, options? }` |
| Dev grant / reset | `dev` | any, including both stones | — | as today |

## Client state (`useGameState`)

- `GameStateContainer`, `GameStateSnapshot` and `PlayerStateDto` gain `enhancementStones` and `purityStones`.
- `CurrencyDelta` gains `enhancementStones?` and `purityStones?`; `canAfford` checks them.
- `mergeRunGrant(items, gold, diamonds, rareScrolls, enhancementStones, purityStones)`.
- `GameStateSnapshot` gains `effects: RunEffects` = `computeRunEffects(computeItemOptionTotals(inventory, equipped))` for the selected hero; `useGameplaySync` forwards it in `cmd:sync-loadout` (the loadout `RunScene.readLoadout` uses).

## Run state (Phaser, saved for resume)

- `MidRunSnapshot`: + `nextStoneDropIndex`, `nextPurityDropIndex` (missing = 0).
- `LootSnapshot`: + `StoneLootSnapshot = { type: "stone"; material: "enhancementStone" | "purityStone"; dropIndex; wave; x; y }`.
- `RunLootSnapshot`: + `enhancementStones`, `purityStones` (missing = 0).
- `GearDropKind`: + `"stone"`, `"purity"`; a drop of these kinds carries no item.
- `RunClaim.kind`: + `"stone"`, `"purity"`.

## State transitions of an item's options

```text
eligible slot (weapon/armor/helmet/gloves/boots), options = []
  enhanceItem (−1 enhancement stone)        → options = 1..3 rolled
options ≠ []
  enhanceItem                               → refused ITEM_ALREADY_ENHANCED (FR-005)
  resetItemOptions (−1 Purity Stone)        → options = []
  upgradeItem (any outcome)                 → options unchanged (FR-013)
  equip on another hero                     → options unchanged, move with the item
  dismantleItem                             → item deleted; options gone; no stone or scroll
amulet / ring
  enhanceItem / resetItemOptions            → refused ITEM_NOT_ENHANCEABLE
```
