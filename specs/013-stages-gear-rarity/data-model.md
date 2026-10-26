# Data Model: 50 Stages with Stage-Based Gear Rarity

**Feature**: 013-stages-gear-rarity | No database change, no migration (research R10). All entities below are pure config and rules in `src/data` / `src/types`, shared with the server through `sync-shared.mjs`.

## Stage (`src/types/stages.ts`, `src/data/stages.config.ts`)

| Field | Type | Rule |
|---|---|---|
| `id` | `StageId` | `stage_<n>`, n = 1..50 |
| `stageNumber` | `number` | NEW. 1..50 |
| `name` | `string` | theme name + Roman tier numeral from tier 2 ("Cursed Crypt II") |
| `description` | `string` | the theme's flavour text |
| `waveCount` | `number` | `waveCountForStage(n)`: 10 / 15 / 20 / 25 / 30 by block of 10 |
| `background` | `string` | the theme's background key |
| ~~`unlockCondition`~~ | | REMOVED (FR-003) |

- `STAGE_THEMES`: 5 entries `{ name, background, description }` in today's order.
- Unlock: stage 1 unlocked for a new account (unchanged); stage n+1 unlocked by the server when a run on stage n ends in a server-accepted victory (`markStageCompleted`). Stage 50 unlocks nothing.

## Wave (`src/data/waves.config.ts`)

| Field | Type | Rule |
|---|---|---|
| `wave` | `number` | 1..waveCount |
| `quantity` | `number` | regular enemies (bosses not included): `round((20 + 6w) × countMult(n))`; elite waves `round(base × 0.8) + 1`; boss waves `round(base × 0.5)`; hard ×5 |
| `spawnIntervalMs` | `number` | `max(20, round(base ÷ countMult(n)))`, base = `max(120, 800 - 25w)` on normal, `max(60, round(0.4 × that))` on hard (research R2: spawn time per wave about constant across stages) |
| `composition` | `WaveComposition[]` | today's mix by wave, filtered by `ENEMY_START_STAGE`; elite waves add elite weight 20; never contains `"boss"` |
| `isEliteWave` | `boolean` | every 5th wave that is not a boss wave |
| `isBossWave` | `boolean` | `wave % 10 === 0` (within the stage) |
| `bossCount` | `number` | NEW. 0 on regular waves; 1, or 2 / 3 on the last boss wave of stages 21–40 / 41–50; hard `min(5, count × 5)` |

- `countMult(n) = min(2.5, 1 + 0.04 (n - 1))`.
- Enemy stats `scaleEnemyStats(archetype, wave, n)`: HP and damage `base × 1.15^(w-1) × 1.06^(n-1)`, speed `base × 1.05^(w-1) × min(1.2, 1 + 0.005 (n - 1))`; xp and gold values unchanged.
- `ENEMY_START_STAGE`: grunt 1, runner 1, brute 1, caster 1.

## Gear rarity bands (`src/data/gearRarity.config.ts`, `gearRarity.rules.ts`, NEW; research R3)

- `GearSource = "regular" | "elite" | "chest"`.
- `RARITY_ENTRY_STAGE = { common: 1, uncommon: 8, rare: 15, epic: 30 }`, `LEGENDARY_ENTRY_STAGE = 41`, `BAND_LAST_STAGE = 50` (end of the epic band's ramp).
- `BAND_SHARE_START = 0.1`, `BAND_SHARE_END = 0.9`, `ELITE_SHARE_BONUS = 0.3`.
- `LEGENDARY_SHARE = { elite: [0.0005, 0.002], chest: [0.005, 0.02] }` (stage 41 → 50, held beyond; regular kills none).
- `CHEST_GEAR_CHANCE_FIRST = 0.25`, `CHEST_GEAR_CHANCE_STEP = 0.25` per later boss wave.
- `newestTier(stageNumber): Rarity` (common … epic); `newestTierShare(stageNumber): number` (0 on 1–7; 0.1 → 0.9 linear inside a band).
- `gearRarityOdds(source, stageNumber): Readonly<Record<Rarity, number>>`: sums to 1, all ≥ 0, any stage ≥ 1; at most two non-legendary tiers are non-zero; no tier below its entry stage; memoized per (source, stage), frozen.
- `chestGearChance(wave) = min(1, 0.25 + 0.25 × max(0, floor(wave / 10) − 1))`.
- `rollRarityFromOdds(rng, odds): Rarity`: exactly one draw, legendary checked first.

## Rarity stat multipliers (`src/data/rarity.config.ts`, FR-021)

- `statMultiplier`: common 1.0, uncommon 1.25, rare 1.6, epic 2.1 (unchanged), legendary **2.85** (was 3.0). Unused `dropWeight` and `rarityWeightTable` are removed (rarity odds live in `gearRarity`).

## Gear drop chance (`src/data/loot.rules.ts`)

- `GEAR_DROP_CHANCE_REGULAR = 0.01`, `GEAR_DROP_CHANCE_ELITE = 0.05` (unchanged); `HARD_GEAR_RUN_MULTIPLIER = 1.5` (NEW: a full hard run's gear items ÷ a full normal run's).
- `hardGearChanceFactor(stageNumber): number` (NEW, research R5): `(1.5 × (Nk + Nc) − Hc) ÷ Hk` over the stage's full normal and hard wave tables (kill items at today's chances with kills = quantity × composition share, unrounded; chest items = Σ over boss waves of `bossCount × chestGearChance(wave)`); memoized per stage; in (0, 1) on stages 1–50 (0.266 … 0.293).
- `gearDropChance(isElite, difficulty, stageNumber): number`: normal 0.01 / 0.05; hard × `hardGearChanceFactor(stageNumber)`.
- `rollGearDrop(rng, source: "regular" | "elite", stageNumber): ItemRoll`: elite = rarity then base; regular = base then rarity.
- `rollChestLoot(wave, rng, scales, stageNumber, bossCount, forceGear = false): ChestRoll`: draws the gear chance (a hit whatever the draw when `forceGear`, the test-only switch of research R13: dev runs, waves without a boss), a base and a rarity (chest odds of the stage; both always drawn, used only on a hit), gold, diamonds, then scroll hit, stone, purity, and the rank on a scroll hit (research R4). `items` has length 0 or 1 on boss and dev chests (chests come only from bosses; T019 removed `isBoss`).

## Material budget (`src/data/materialDrops.config.ts`, `materialDrops.rules.ts`)

| Constant | Value |
|---|---|
| `MATERIAL_BUDGET_PER_WAVE_STAGE_1` | scroll 0.01303, stone 0.007963, purity 0.001593 (replaces `MATERIAL_BUDGET_STAGE_1`) |
| `MATERIAL_CURVE_GAIN` | 18.84 (NEW) |
| `MATERIAL_CURVE_LEVELLING` | 51.75 (now on `(s - 1)`, research R6) |
| `HARD_MATERIAL_MULTIPLIER`, weights, wave growth, rank odds, factor constants | unchanged |

- `materialBudgetCurve(s) = 1 + 18.84 × (1 - e^(-(max(1, s) - 1) / 51.75))` (replaces `stageCurve`).
- `materialBudget(kind, s, difficulty) = perWave[kind] × curve(s) × waveCountForStage(s) × (hard ? 1.5 : 1)`.
- `stageWaveTable(stageId, difficulty)`: the stage's own definitions.
- Expected weight: Σ over waves of regular quantity × share × kill weight + (bossCount > 0 ? boss weight × growth : 0) (one boss weight per boss wave, research R6).
- `materialDropChance(scales, kind, archetype, wave)` for non-boss kills (unchanged); `chestMaterialChance(scales, kind, wave, bossCount) = min(1, scales[kind] × bossWeight(wave) / max(1, bossCount))` (a dev chest on a non-boss wave uses divisor 1) (NEW, replaces the `"boss"` use of `materialDropChance`).

## Boss chest claim (unchanged shape)

`(runId, kind "chest", index)`: index = the run-wide chest counter at the boss's death (from 0); `wave` = the boss's wave. Server: refused when the wave has no boss (`no_boss_in_wave`), when `index >= bossesUpToWave(stage, wave, difficulty)` (`chest_index_over_bosses`, NEW, FR-017), or when the run already has `bossesInWave(stage, wave, difficulty)` chest claims in that wave (`chests_over_bosses`); otherwise granted once. Dev runs skip the last two, as today for `chests_over_bosses`.

## Run limits (`src/data/runLimits.ts`)

All functions read the run's stage: `spawnTimeMs(stageNumber, wave, difficulty)`, `minMsToReachWave`, `minMsForVictory`, `maxKillGold`, `maxGearDrops`, `maxEliteDrops`, `maxScrollDrops`, `maxStoneDrops`, `maxPurityDrops`, `isEliteClaimWave(stageId, wave)`, `bossesInWave(stageId, wave, difficulty)`, `bossesUpToWave(stageId, wave, difficulty)` (NEW: Σ `bossesInWave` for waves 1..wave). Gear limits use `gearDropChance(…, difficulty, stageNumber)`.
