# Contract: Shared drop rules (feature 026)

Pure TypeScript in `src/data/`, imported by the game and (through `sync-shared.mjs`) the server.
The draw order of each rule is part of the contract (FR-013): the game and the server MUST call
the same rule with the same `rng` stream (`createRng(deriveSeed(runSeed, key)).next`) and get the
same result. Keys are unchanged: `gear:<i>`, `chest:<i>`, `miniChest:<i>`, `scroll:<i>`,
`stone:<i>`, `purity:<i>`.

## gearRarity.rules.ts

```ts
export type GearDropSource = "kill" | "mini" | "boss"

/** Frozen, memoised per (source, stage). Sums to 1. Build order: legendary, early tier, newest share of the remainder, older tiers halving. */
export const gearRarityOdds: (source: GearDropSource, stageNumber: number) => Readonly<Record<Rarity, number>>

/** The band's newest tier on the stage: uncommon 1-14, rare 15-29, epic 30+. */
export const dropNewestTier: (stageNumber: number) => Exclude<Rarity, "common" | "legendary">

/** Unchanged: exactly one draw, legendary first, then epic, rare, uncommon, common. */
export const rollRarityFromOdds: (rng: Rng, odds: Readonly<Record<Rarity, number>>) => Rarity

/** Exactly one draw (research R3): 0 with 1 - upgradeChance(source), else +1..+5 by weights 16/8/4/2/1. */
export const rollDropLevel: (rng: Rng, source: GearDropSource) => number
```

Removed: `GearSource`, `newestTier`, `newestTierShare`, `chestGearChance`.

## enemies.config.ts (moved, values unchanged)

```ts
export const BALANCE_TIER_ENTRY_STAGE: Readonly<Record<"common" | "uncommon" | "rare" | "epic", number>>
export const balanceTier: (stageNumber: number) => "common" | "uncommon" | "rare" | "epic"
```

## materialDrops.rules.ts

```ts
/** Kill scales of a run (research R5): factor x (budget - expected chest materials) / expected kill weight. */
export const materialDropScales: (stageNumber: number, difficulty: Difficulty, factor: number) => MaterialDropScales

/** Material chances of one chest slot (drop 2 or 3) at full factor; read on normal, so equal on hard. */
export const chestSlotMaterialChances: (
  chest: "mini" | "boss",
  stageNumber: number,
  stageTimeMs: number
) => Readonly<Record<DropMaterialKind, number>>

/** Unchanged shape; archetype is any kill archetype but elite and boss (splitterCopy included). */
// KillMaterialArchetype = Exclude<EnemyArchetype, "elite" | "boss">, exported from enemies.config.ts
export const materialDropChance: (scales, kind, archetype: KillMaterialArchetype, stageTimeMs, stageNumber) => number
```

Removed: `chestMaterialChance`, `miniChestMaterialChance`.

## loot.rules.ts

```ts
export interface ItemRoll { baseId: string; rarity: Rarity; level: number; dropOptions?: ItemOption[] }
export type ChestDrop = { kind: "gear"; item: ItemRoll } | { kind: "material"; material: MaterialId }
export interface ChestRoll { drops: ChestDrop[]; gold: number; diamonds: number }

/** 0.01 on normal; times hardGearChanceFactor(stage) on hard. */
export const gearDropChance: (difficulty: Difficulty, stageNumber: number) => number
/** Derived (research R6). Memoised. */
export const hardGearChanceFactor: (stageNumber: number) => number
/** Expected gear pieces of one chest (drop 1 + gear slots). */
export const expectedChestGear: (chest: { kind: "mini" } | { kind: "boss"; bossIndex: number }, stageNumber: number, stageTimeMs: number) => number

/** Kill gear. Draws: base, rarity (kill odds), level (kill). */
export const rollGearDrop: (rng: Rng, stageNumber: number) => ItemRoll

/** Boss chest of boss `bossIndex` (1..3; above 3 uses boss 3's row and time). */
export const rollChestLoot: (bossIndex: number, rng: Rng, materialFactor: number, stageNumber: number) => ChestRoll

/** Mini-boss chest of the mini-boss that started at `stageTimeMs`. Difficulty no longer matters. */
export const rollMiniChestLoot: (stageTimeMs: number, rng: Rng, materialFactor: number, stageNumber: number) => ChestRoll

export const chestItems: (roll: ChestRoll) => ItemRoll[]
export const chestMaterials: (roll: ChestRoll) => MaterialCounts
```

Removed: `GEAR_DROP_CHANCE_ELITE`, the `forceGear` parameter, `rollMiniChestLoot`'s `scales` and
`difficulty` parameters, `rollChestLoot`'s `scales` parameter.

### Draw order — boss chest (`rollChestLoot`)

1. Drop count: one draw against `CHEST_DROP_COUNT_ODDS.boss[min(bossIndex, 3) - 1]` (1, 2, 3).
2. Gold: one draw (today's formula: `round((20 + chestTier x 8 + draw x 20) x 3)`).
3. Diamonds: one draw (today's formula).
4. For drop `d` = 1 .. count:
   - `d >= 2`: one **slot draw** `u` against `chestSlotMaterialChances("boss", stage, bossTime)` at
     `materialFactor` (segments: scroll, stone, purity, empty, gear; research R4).
     - any non-gear segment (scroll, stone, purity, empty): exactly one more draw, the rank draw
       (`rollScrollRank`), **always made** and used only for a scroll (drop
       `{ material: "scroll_<rank>" }`); stone and purity give their drop, empty gives none. This
       keeps the draw count of a non-gear slot at 2 whatever the factor (plan review C1).
   - gear (always for `d = 1`, or `u` in the gear segment): base, rarity (boss odds), level (boss),
     the drop-option draw; on a hit (`< DROP_OPTION_CHANCE`) for an enhanceable slot,
     `rollItemOptions(rng)` (`1 + 2 x count` draws).

### Draw order — mini chest (`rollMiniChestLoot`)

1. Drop count against `CHEST_DROP_COUNT_ODDS.mini`.
2. Gold: one draw (today's formula).
3. Diamond chance: one draw (`< 0.25` → 1).
4. The drops as in the boss chest, with `"mini"` slot chances at `stageTimeMs`, mini odds and mini
   level chances.

### Draw order — kill gear (`rollGearDrop`)

Base, rarity (kill odds), level (kill). The chance roll (`gearDropChance`) and the kill material
rolls are unchanged and come before, from the run's own streams, as today.

## runLimits.ts

Unchanged signatures. `maxGearDrops` uses `gearDropChance(difficulty, stage)`; the material limits
use the new kill scales. Chest limits unchanged.
