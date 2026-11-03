# Data Model: Feature 014

Shared types live in `src/types`, rules in `src/data`; the server receives both through `sync-shared.mjs`.

## Item (`src/types/item.ts`)

| Field | Change | Rule |
|---|---|---|
| `options?: readonly ItemOption[]` | doc only: **stone options** | 0–3, distinct kinds, set by an Enhancement Stone, cleared by a Purity Stone |
| `dropOptions?: readonly ItemOption[]` | **new** | 0–3, distinct kinds, set once when a boss chest rolls the item; never changed; absent/empty = none |

Invariants (SC-002): no kind appears in both groups; each group ≤ 3; `dropOptions` only on enhanceable slots.

`ItemRoll` (`loot.rules.ts`): + `dropOptions?: ItemOption[]`. `CreateItemOptions` (`itemFactory.ts`): + `dropOptions?`.

**Server `items` table**: + `drop_options jsonb NOT NULL DEFAULT '[]'`. `itemRowToDto` maps it (omitted when empty).

## Hero progression

**Server `player_states.hero_progression`** (jsonb, `HeroProgressionRow`):

| Field | Type | Rule |
|---|---|---|
| `xp` | int ≥ 0 | unchanged meaning; level from `HERO_XP_TABLE` |
| `highestClearedStage` | int 0–50 | **new**; 0 = none; raised to the stage number on a server-accepted victory with this hero |

**`HeroProgressionDto`** (`src/types/api.ts`): `{ xp, level, passivePoints, highestClearedStage }`. `level` and `passivePoints` are derived by the server: `passivePoints = (level − 1) − Σ ranks in that hero's tree`, never negative (R7).

**Removed**: `player_states.passive_points` (column and check), `PlayerStateDto.passivePoints`, `computePassivePointsReward` and its constants, the `passivePoints` field of the dev grant DTO (dev tools set hero XP instead, which already exists).

## Passive tree

**`PassiveSkillNode`** (`src/types/skills.ts`):

| Field | Change |
|---|---|
| `effect` → `effectPerRank: StatBlock` | effect of one rank |
| `cost` → removed | every rank costs 1 point |
| `maxRank: number` | **new**, 1–10 |
| `prerequisites: string[]` → `parent: string \| null` | one parent; root = null |
| `branch: string` | **new**, display label of the branch or specialization ("Might", "Berserker", …) |
| `tier`, `icon`, `pos` | kept (`pos` on the taller canvas) |

**Hero tree**: `skillTree: Record<heroId, Record<nodeId, number>>` (rank 1..maxRank; missing = 0). Was `Record<nodeId, true>`. `PlayerStateDto.skillTree` is typed the same.

**Rules** (`passiveSkills.rules.ts`):
- `spentPoints(ranks) = Σ ranks`
- `availablePassivePoints(level, ranks) = max(0, level − 1 − spentPoints(ranks))`
- `isForkLocked(ranks, nodeId)`: true when, for the node or any ancestor, a sibling (same parent, different id) has rank ≥ 1
- `canRankUpNode(ranks, availablePoints, nodeId)` → `{ ok: true } | { ok: false; reason: "unknown" | "maxed" | "fork_locked" | "prerequisites" | "points" }`, checked in that order
- `computePassiveBonus(ranks)` = Σ `effectPerRank × rank` (used by `computeCharacterStats`)
- Config invariant (unit test): every root-to-leaf path sums to exactly 49 ranks; no node has two parents; every fork's children share one parent.

## Hero XP (`src/data/heroes.config.ts`, `src/data/pacing.config.ts`)

- `waveSeconds(stageNumber) = min(30, 22 + 0.2 × (stageNumber − 1))` (moved from the test helper)
- `xpToNextLevel(level)` for 1 ≤ level ≤ 49 (R5); `HERO_XP_TABLE[level]` = cumulative XP to reach `level` (index 1 = 0)
- `heroLevelFromXp(xp)`, `heroLevelProgress(xp)`: table-based
- `heroXpForRun(stageNumber, wavesSurvived, victory)` (R5)
- `heroXpFactor(stageNumber, heroHighestCleared)` (R6; same constants as `materialFactor`)

## Runs

**Server `runs` table**: + `xp_factor double precision NOT NULL DEFAULT 1`, check `0.1 ≤ xp_factor ≤ 1`, set at start from the hero's `highestClearedStage`.

`StartRunResponse`: + `xpFactor` (display only). `RunResultDto`: `heroXp` is after the factor; `passivePointsEarned = levelAfter − levelBefore`; + `xpFactor`.

## Enemies (`src/data/waves.config.ts`)

- Archetype base HP × `ENEMY_HP_MULTIPLIER` (88 / 12), rounded: grunt 88, runner 59, brute 293, caster 147, elite 880, boss 8,800. Damage, speed, XP and gold values unchanged.
- `STAGE_HP_DAMAGE_GROWTH` (1.06) → `STAGE_HP_GROWTH = 1.0372` and `STAGE_DAMAGE_GROWTH = 1.06`. `stageStatMultiplier` (today one multiplier for HP and damage) splits into `stageHpScale` and `stageDamageScale`; the boss stats (013) use them the same way.

## Ledger

- New reason `progress_reset` (migration 0006 write-off of `passive_points`, R10).
- `skill_node` entries: no balance delta; details `{ heroId, nodeId, rank }`.
- `created` (run loot) details: + `dropOptions` when present. `dismantled`: + `dropOptions`. `options_reset`: unchanged (stone options only).

## Migrations (R10)

- 0005 (T003): add `items.drop_options`.
- 0006 (T008): ledger reason `progress_reset`; write off and drop `player_states.passive_points`; set `hero_progression = '{}'` and `skill_tree = '{}'` for all accounts.
- 0007 (T013): add `runs.xp_factor` (+ check).
