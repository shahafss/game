# Data Model: Upgrades to +15 (feature 010)

## Shared rules (`src/data`, pure, synced to the server)

| Name | File | Shape | Notes |
|---|---|---|---|
| `UpgradeStep` | `upgrade.config.ts` | `{ targetLevel: number; successChance: number; gold: number; diamonds: number; rareScrolls: number; levelDropChance: number }` | Chances in [0, 1]. |
| `UPGRADE_STEPS` | `upgrade.config.ts` | `readonly UpgradeStep[]`, 15 rows, `targetLevel` 1…15 | Exactly spec FR-002. Replaces `UPGRADE_BRACKETS`. |
| `getUpgradeStep(currentLevel)` | `upgrade.config.ts` | `UpgradeStep \| null` | `null` at `MAX_ITEM_LEVEL` or out of range. |
| `UpgradeRollResult` | `upgrade.rules.ts` | `{ item: Item; success: boolean; leveledDown: boolean; spent: UpgradeCost }` | `UpgradeCost = { gold; diamonds; rareScrolls }`. |
| `applyUpgradeRoll(item, successRoll, dropRoll)` | `upgrade.rules.ts` | → `UpgradeRollResult` | Throws at the cap. `investedDiamonds += spent.diamonds`. |
| `DismantleRefund` | `upgrade.rules.ts` | `{ gold; diamonds; rareScrolls }` | `rareScrolls` is 0 or 1. |
| `dismantle(item, scrollRoll)` | `upgrade.rules.ts` | → `DismantleRefund` | Scroll when (level ≥ 8 or legendary) and `scrollRoll < 0.25`. |
| `isDismantleScrollEligible(item)` | `upgrade.config.ts` | `boolean` | So the server draws a roll only when it can matter. |
| `RARE_SCROLL_CHEST_CHANCES` | `loot.config.ts` | `[{ fromWave: 30, chance: 0.6 }, { fromWave: 20, chance: 0.3 }]` | Boss chests only. The first match wins; below wave 20, none. |
| `ChestRoll` | `loot.rules.ts` | `+ rareScrolls: number` | Drawn after diamonds (research R5). |
| `heroAuraStep(levels)` | `heroAura.rules.ts` | `(readonly (number \| null)[]) → 11 \| 12 \| 13 \| 14 \| 15 \| null` | One entry per `CLASS_SET_SLOTS` slot; `null` = empty. |
| `heroAuraStepFor(inventory, equipped)` | `heroAura.rules.ts` | → same | Resolves the 5 class slots, then calls `heroAuraStep`. |

`MAX_ITEM_LEVEL` (`src/types/item.ts`) changes from 10 to 15. `Item` is otherwise unchanged.

## Server storage (migration `0002`)

| Table | Change | Constraint |
|---|---|---|
| `player_states` | + `rare_scrolls integer NOT NULL DEFAULT 0` | `player_states_rare_scrolls_check`: `>= 0` |
| `items` | `items_level_check` → `level BETWEEN 0 AND 15` | — |
| `ledger_entries` | + `rare_scrolls_delta integer NOT NULL DEFAULT 0` | — |
| `run_claims.granted` (jsonb `RunClaimGrant`) | + optional `rareScrolls` | A missing value reads as 0 (rows written before 010). |

No other table changes. Existing levels, invested diamonds and balances are untouched (FR-012).

## Ledger entries written by this feature

| Event | `reason` | Deltas | `itemChange` | `details` |
|---|---|---|---|---|
| Upgrade attempt | `upgrade` | `-gold`, `-diamonds`, `-rareScrolls` (the step's cost) | `upgraded` / `upgrade_failed` / `downgraded` | `{ fromLevel, toLevel, successRoll, dropRoll }` |
| Dismantle | `dismantle` | `+gold`, `+diamonds`, `+rareScrolls` (0 or 1) | `dismantled` | `{ baseId, rarity, level, scrollRoll? }` |
| Boss chest | `run_loot` | `+gold`, `+diamonds`, `+rareScrolls` | — | `{ kind, index, wave }` |
| Dev grant / reset | `dev` | any, including `rareScrolls` | — | as today |

## Client state (`useGameState`)

- `GameStateContainer` and `GameStateSnapshot` gain `rareScrolls: number`, filled from `PlayerStateDto.rareScrolls`.
- `canAfford(delta)` takes `{ gold?, diamonds?, rareScrolls? }` (`CurrencyDelta` in `src/types/currency.ts` gains `rareScrolls?`).
- `mergeRunGrant(items, gold, diamonds, rareScrolls)`.

## State transitions of an item's level

```text
level L (0 ≤ L < 15), step = UPGRADE_STEPS[L]   (target L+1)
  successRoll < step.successChance                  → L+1
  failure, step.levelDropChance = 0 (targets ≤ +7)  → L
  failure, dropRoll < step.levelDropChance          → L-1   (only for targets ≥ +8, so L ≥ 7, so L-1 ≥ 6)
  failure, otherwise                                → L
level 15 → no step, no attempt
```
