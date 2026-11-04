# Data Model: Chest and Gear Drop Redesign (feature 026)

No database change and no migration (FR-018). All entities below are values of the shared pure
rules (`src/data/`, `src/types/`), used by the game and, through `server/scripts/sync-shared.mjs`,
by the server.

## Rarity band (unlock) — `gearRarity.config.ts` / `gearRarity.rules.ts`

| Field | Value |
|-------|-------|
| `DROP_BANDS` | `[{ newest: "uncommon", first: 1, last: 14 }, { newest: "rare", first: 15, last: 29 }, { newest: "epic", first: 30, last: 50 }]`; a stage above 50 uses the last band at progress 1 |
| `NEWEST_SHARE_START`, `NEWEST_SHARE_END` | 0.10, 0.60 (kill) |
| `SOURCE_SHARE_BONUS` | `{ kill: 0, mini: 0.15, boss: 0.30 }` |
| `EARLY_TIERS` | `[{ tier: "rare", first: 10, last: 14 }, { tier: "epic", first: 25, last: 29 }]`, boss only |
| `EARLY_SHARE_START`, `EARLY_SHARE_STEP` | 0.02, 0.02 per stage (2 → 10%) |
| `LEGENDARY_ENTRY_STAGE`, `LEGENDARY_LAST_STAGE` | 41, 50 |
| `LEGENDARY_SHARE` | `{ mini: [0.0005, 0.002], boss: [0.005, 0.02] }`; kills none |
| `OLDER_TIER_RATIO` | 0.5 (each older tier half the tier above) |
| `DROP_UPGRADE_CHANCE` | `{ kill: 0.3, mini: 0.5, boss: 0.8 }` |
| `DROP_LEVEL_WEIGHTS` | `[16, 8, 4, 2, 1]` (+1 to +5) |

`GearDropSource = "kill" | "mini" | "boss"` (replaces `GearSource`).

Validation (SC-002): on every stage 1–60 and source the odds are non-negative and sum to 1; a tier
above the band's newest is 0 except the boss chest's early tier on its stages and legendary on 41+
for chests; kill legendary is always 0; newest share kill < mini < boss by exactly 15 and 30
points (of the remainder).

## Balance tier (HP table, FR-019) — `enemies.config.ts`

| Field | Value |
|-------|-------|
| `BALANCE_TIER_ENTRY_STAGE` | `{ common: 1, uncommon: 8, rare: 15, epic: 30 }` (today's `RARITY_ENTRY_STAGE`, moved) |
| `balanceTier(stageNumber)` | today's `newestTier`, moved and renamed; used by band HP and the reference hero |

## Gear piece roll — `ItemRoll` (`loot.rules.ts`)

| Field | Type | Notes |
|-------|------|-------|
| `baseId` | string | uniform over the 21 catalog bases |
| `rarity` | `Rarity` | from `gearRarityOdds(source, stage)` |
| `level` | number 0–5 | **new**, from `rollDropLevel(rng, source)` |
| `dropOptions?` | `ItemOption[]` | chest pieces only, 3% each, enhanceable slots only |

The item made from it: `createItem({ id, baseId, rarity, level, dropOptions })`,
`investedDiamonds = 0`.

## Chest roll — `ChestRoll` (`loot.rules.ts`)

| Field | Type | Notes |
|-------|------|-------|
| `gold` | number | today's formulas (boss by boss index, mini by stage time) |
| `diamonds` | number | today's formulas |
| `drops` | `ChestDrop[]` | 1–3 entries before the cut; the first is always gear; a cut slot is left out |

`ChestDrop = { kind: "gear"; item: ItemRoll } | { kind: "material"; material: MaterialId }` (a
scroll is `scroll_<rank>`; stones `enhancement_stone`, `purity_stone`).

Helpers: `chestItems(roll): ItemRoll[]` and `chestMaterials(roll): MaterialCounts` (counts, zeros
left out).

The old fields `items`, `scrollRank`, `enhancementStones`, `purityStones` go.

## Chest drop count — `loot.config.ts`

| Chest | 1 / 2 / 3 drops |
|-------|-----------------|
| `CHEST_DROP_COUNT_ODDS.mini` | 0.70 / 0.22 / 0.08 |
| `CHEST_DROP_COUNT_ODDS.boss[0]` (boss 1) | 0.50 / 0.35 / 0.15 |
| `CHEST_DROP_COUNT_ODDS.boss[1]` (boss 2) | 0.30 / 0.45 / 0.25 |
| `CHEST_DROP_COUNT_ODDS.boss[2]` (boss 3 and above) | 0.15 / 0.45 / 0.40 |

`expectedExtraSlots(chest)` = `p2 + 2 x p3`: 0.38 / 0.65 / 0.95 / 1.25.

## Material budget — `materialDrops.config.ts` / `materialDrops.rules.ts`

| Field | Today | New |
|-------|-------|-----|
| `MATERIAL_BUDGET_PER_MINUTE_STAGE_1.scroll` | 0.03226 | 0.03226 (unchanged) |
| `MATERIAL_BUDGET_PER_MINUTE_STAGE_1.stone` | 0.01971 | **0.009855** |
| `MATERIAL_BUDGET_PER_MINUTE_STAGE_1.purity` | 0.003943 | **0.001971** |
| `MATERIAL_ARCHETYPE_WEIGHT` | all archetypes, elite 20, boss 2000 | kill archetypes only (`Record<Exclude<EnemyArchetype, "elite" \| "boss">, number>`): grunt 1, runner 1, brute 3, swarmer 0.25, shaman 3, bomber 3, shieldbearer 3, splitter 3, **splitterCopy 1** |
| `MINI_CHEST_SLOT_WEIGHT` | — | **1200** |
| `BOSS_CHEST_SLOT_WEIGHT` | — | **1500** |

Rules:

| Function | Meaning |
|----------|---------|
| `materialBudget(kind, stage, difficulty)` | unchanged |
| `materialDropScales(stage, difficulty, factor)` | **kill** scales: `factor x (budget - chestExpected) / killWeight` (R5) |
| `chestSlotMaterialChances(chest, stage, stageTimeMs)` | **new**: `{ scroll, stone, purity }` of one chest slot at full factor, normal scale; `chest` is `"mini"` or `"boss"` |
| `materialDropChance(scales, kind, archetype, t, stage)` | unchanged shape (kill archetypes incl. `splitterCopy`) |
| `chestMaterialChance`, `miniChestMaterialChance` | removed (replaced by `chestSlotMaterialChances`) |
| `materialFactor`, `scrollRankOdds`, `rollScrollRank`, `scrollRankOfDrop` | unchanged |

Validation (SC-004, R5): for every stage 1–50 the expected scrolls / stones / purity of a full
normal run at factor 1 equal the budget within 0.1% (2% allowed); `q_total <= 0.7` per slot.

## Gear amounts — `loot.rules.ts`

| Function | Meaning |
|----------|---------|
| `GEAR_DROP_CHANCE_REGULAR` | 0.01 (unchanged) |
| `gearDropChance(difficulty, stage)` | `0.01`, times `hardGearChanceFactor(stage)` on hard (`isElite` parameter removed) |
| `hardGearChanceFactor(stage)` | derived (R6): 0.758 on stage 1 → 0.663 on stage 50 |
| `expectedChestGear(chest, stage, t)` (`chest` = `{ kind: "mini" }` or `{ kind: "boss"; bossIndex }`) | `1 + E_c x (1 - q_total)`; shared by the hard factor and the frontier model |
| `GEAR_DROP_CHANCE_ELITE`, `chestGearChance` | removed |

## Ground drop art — `src/types/itemArt.ts`

`GroundDropArt` item variant: `{ kind: "item"; baseId; rarity; level }` (**`level` new**).
`GearDrop`'s reused `itemArt` object gets the field, set on every spawn.

## Ledger

The `run_loot` item row's `details` gain `level` (number). No schema change (`details` is JSON).

## State transitions

None new. A chest still goes closed → opening → granted (025), now spilling 1–3 drops.
