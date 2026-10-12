# Data Model: Hero Level Stat Growth

**Feature**: [spec.md](spec.md) | **Research**: [research.md](research.md)

No new saved data. The save shape (`SaveFileV1`, `SAVE_VERSION = 1`) is unchanged.

## HeroProgressionEntry (saved, `src/types/save.ts`, shape unchanged)

| Field | Type | Rule |
| --- | --- | --- |
| `xp` | `number` | Accumulated hero XP. Finite and ≥ 0 after `normalizeSave` (otherwise 0). Keeps growing past the cap. |
| `level` | `number` | **Meaning changes**: now 1-based and always equal to `heroLevelFromXp(xp)`. Rewritten by `normalizeSave` and `addHeroXp`; never read as a source of truth. |

A hero with no entry is level 1 with 0 XP. `resetProgress` clears all entries (FR-012).

**Load transition** (old 0-based save → new): `{ xp: 2400, level: 2 }` → `{ xp: 2400, level: 3 }`.
A corrupt entry (`null`, `{}`, `{ xp: null }`, `{ xp: "2400" }`) loads as `{ xp: 0, level: 1 }`;
`normalizeSave` never throws on it.

## HeroConfig (tuning, `src/data/heroes.config.ts`)

New required field:

| Field | Type | Rule |
| --- | --- | --- |
| `levelGrowth` | `StatBlock` | Gain per level above 1. FR-002 values: Warrior `{ hp: 8, def: 0.5 }`; Mage `{ hp: 2, atk: 1, critChance: 0.01, critDmg: 0.05 }`; Archer `{ hp: 2, moveSpeed: 3, attackSpeed: 0.05 }`. |

New exported constants: `XP_PER_HERO_LEVEL = 1000`, `MAX_HERO_LEVEL = 50`.

## HeroLevelProgress (derived, not saved)

Returned by `heroLevelProgress(xp)`:

| Field | Type | Rule |
| --- | --- | --- |
| `level` | `number` | `min(50, 1 + floor(xp / 1000))`, 1..50 |
| `ratio` | `number` | Progress to the next level, 0 ≤ ratio < 1; exactly `1` when `isMax` |
| `isMax` | `boolean` | `level === MAX_HERO_LEVEL` |

## Hero level bonus (derived `StatBlock`)

`computeHeroLevelBonus(heroId, level)`: for each key in `levelGrowth`,
`round2((clamp(level, 1, 50) − 1) × levelGrowth[key])`. Empty at level 1 or for an unknown hero.

## StatsContext (`src/composables/useCharacterStats.ts`)

New optional field `heroLevelBonus?: StatBlock`. Merge order (all additive, FR-004):
`BASE_CHARACTER_STATS + heroBaseStats + heroLevelBonus + gear + passive tree`.

## StatContribution (`src/composables/useCharacterStats.ts`)

| Field | Rule |
| --- | --- |
| `base` | `BASE_CHARACTER_STATS[key]` (unchanged) |
| `fromGear` | (a) − base, where (a) = stats with archetype and gear, **without** level bonus and passive tree |
| `fromLevel` | **new**: (b) − (a), where (b) = (a) plus the level bonus |
| `fromPassiveTree` | total − (b); exactly 0 when no passive node is unlocked |
| `total` | full stats |

Invariant: `base + fromGear + fromLevel + fromPassiveTree === total` (within float tolerance).

## Results-screen level-up (Vue-local, `RunResultModal`)

Added to the modal's local `RunSummary`:

| Field | Type | Rule |
| --- | --- | --- |
| `levelUpTo` | `number \| null` | `levelAfter` when `levelAfter > levelBefore`, else `null` (see research R7) |
