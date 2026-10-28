# Contract: Shared rule signatures (feature 014)

All pure (`src/data`), used by client, Phaser and server alike.

```ts
// itemOptions.config.ts
export const DROP_OPTION_CHANCE = 0.03

// itemOptions.rules.ts
export const rollItemOptions: (rng: Rng, excludedKinds?: readonly ItemOptionKind[]) =>
  { options: ItemOption[]; rolls: number[] }           // draws 1 + 2 x count, unchanged
export const hasOptions: (item: Item) => boolean        // stone options only (unchanged code)
export const hasDropOptions: (item: Item) => boolean
export const computeItemOptionTotals                    // sums options + dropOptions, then caps

// loot.rules.ts
export interface ItemRoll { baseId: string; rarity: Rarity; dropOptions?: ItemOption[] }
export const rollChestLoot  // draw order: gear chance, base, rarity, gold, diamonds, scroll hit,
                            // stone, purity, [rank on scroll hit], drop option chance (always),
                            // [rollItemOptions on item + enhanceable + chance hit]

// pacing.config.ts (moved from tests/unit/data/helpers/frontierModel.ts)
export const waveSeconds: (stageNumber: number) => number

// heroes.config.ts
export const xpToNextLevel: (level: number) => number          // 1..49
export const HERO_XP_TABLE: readonly number[]                   // cumulative XP per level 1..50
export const heroLevelFromXp: (xp: number) => number
export const heroLevelProgress: (xp: number) => HeroLevelProgress
export const heroXpForRun: (stageNumber: number, wavesSurvived: number, victory: boolean) => number
export const heroXpFactor: (stageNumber: number, heroHighestCleared: number) => number

// passiveSkills.rules.ts
export const spentPoints: (ranks: Readonly<Record<string, number>>) => number
export const availablePassivePoints: (level: number, ranks: Readonly<Record<string, number>>) => number
export const isForkLocked: (ranks: Readonly<Record<string, number>>, nodeId: string) => boolean
export const canRankUpNode: (ranks, availablePoints: number, nodeId: string) =>
  | { ok: true }
  | { ok: false; reason: "unknown" | "maxed" | "fork_locked" | "prerequisites" | "points" }
export const computePassiveBonus: (ranks) => StatBlock

// waves.config.ts
export const ENEMY_HP_MULTIPLIER: number          // 88 / 12
export const STAGE_HP_GROWTH = 1.0372
export const STAGE_DAMAGE_GROWTH = 1.06
export const stageHpScale: (stageNumber: number) => number
export const stageDamageScale: (stageNumber: number) => number

// combatBalance.rules.ts (new)
export const heroHitDamage: (heroId: string, extraStats?: StatBlock) => number   // level 1, common +0 class weapon
export const hitsToKill: (heroId: string, stageNumber: number, wave: number,
  archetype: EnemyArchetype, extraStats?: StatBlock) => number
```
