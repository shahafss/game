# Contract: Hero level helpers and stat context

Pure module code, importable by Vue and Phaser (Principle I). No bridge events change in this
feature: `BridgeEventMap` and the `run:ended` payload stay as they are.

## `src/data/heroes.config.ts` (additions)

```ts
export const XP_PER_HERO_LEVEL = 1000
export const MAX_HERO_LEVEL = 50

export interface HeroConfig {
  // ...existing fields
  /** Stat gain per hero level above 1 (FR-002: 10% of baseStats + 2 HP). */
  levelGrowth: StatBlock
}

export interface HeroLevelProgress {
  level: number
  ratio: number
  isMax: boolean
}

export const heroLevelFromXp: (xp: number) => number
export const heroLevelProgress: (xp: number) => HeroLevelProgress
export const computeHeroLevelBonus: (heroId: string, level: number) => StatBlock
/** computeHeroLevelBonus(heroId, heroLevelFromXp(xp)); used by both stat context builders. */
export const heroLevelBonusFromXp: (heroId: string, xp: number) => StatBlock
```

| Call | Result |
| --- | --- |
| `heroLevelFromXp(0)` | `1` |
| `heroLevelFromXp(999)` | `1` |
| `heroLevelFromXp(1000)` | `2` |
| `heroLevelFromXp(2400)` | `3` |
| `heroLevelFromXp(49000)` | `50` |
| `heroLevelFromXp(1e9)` | `50` |
| `heroLevelFromXp(-5)` / `heroLevelFromXp(NaN)` | `1` |
| `heroLevelProgress(2400)` | `{ level: 3, ratio: 0.4, isMax: false }` |
| `heroLevelProgress(49000)` | `{ level: 50, ratio: 1, isMax: true }` |
| `heroLevelProgress(NaN)` / `heroLevelProgress(-5)` | `{ level: 1, ratio: 0, isMax: false }` |
| `computeHeroLevelBonus("warrior", 1)` | `{}` |
| `computeHeroLevelBonus("warrior", 4)` | `{ hp: 24, def: 1.5 }` |
| `computeHeroLevelBonus("archer", 4)` | `{ hp: 6, moveSpeed: 9, attackSpeed: 0.15 }` (exact, no float noise) |
| `computeHeroLevelBonus("mage", 50)` | `{ hp: 98, atk: 49, critChance: 0.49, critDmg: 2.45 }` |
| `computeHeroLevelBonus("mage", 99)` | same as level 50 |
| `computeHeroLevelBonus("unknown", 10)` | `{}` |
| `heroLevelBonusFromXp("warrior", 3000)` | `{ hp: 24, def: 1.5 }` |

## `src/composables/useCharacterStats.ts` (changes)

```ts
export interface StatsContext {
  inventory: readonly Item[]
  equipped: Partial<Record<EquipSlot, ItemId>>
  skillTree?: Record<string, boolean>
  heroBaseStats?: StatBlock
  heroLevelBonus?: StatBlock // new
}

export interface StatContribution {
  key: StatKey
  base: number
  fromGear: number
  fromLevel: number // new
  fromPassiveTree: number
  total: number
}
```

`computeCharacterStats(context)` = `applyStatBlock(BASE_CHARACTER_STATS, heroBaseStats,
heroLevelBonus, ...gear, passive)`. Without `heroLevelBonus`, results are identical to today.

## `src/composables/useGameState.ts` (behaviour)

- `addHeroXp(heroId, amount)`: ignores `amount <= 0`; a missing entry starts at XP 0; writes
  `{ xp, level: heroLevelFromXp(xp) }`; XP is not capped.
- `snapshot().stats` includes `heroLevelBonusFromXp(selectedHeroId, xp)`.

## `src/types/save.ts` (behaviour)

- `normalizeSave` rewrites every `heroProgression` entry to `{ xp, level: heroLevelFromXp(xp) }`.
  A non-object entry, or an `xp` that is not a finite number ≥ 0, is stored as XP 0. It never
  throws.
