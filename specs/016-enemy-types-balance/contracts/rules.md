# Contract: pure rules (`src/data`)

Every function here is pure: no Phaser, no Vue, no DOM, no Date, and randomness only through an `Rng` parameter. Both the game and the server import them (Principles I, IX).

Notation: `s` = stage number (1..50), `d` = difficulty, `t` = stage time in ms.

Numbers are plan defaults. Constants are named and exported, so a Phase D retune changes only them. Unlisted 015 exports are unchanged.

## `enemies.config.ts`

```ts
export type SpecialArchetype = "swarmer" | "shaman" | "bomber" | "shieldbearer" | "splitter"
export type RegularArchetype = "grunt" | "runner" | "brute" | SpecialArchetype
export type EnemyArchetype = RegularArchetype | "splitterCopy" | "elite" | "boss"   // no "caster"
export const SPECIAL_ARCHETYPES: readonly SpecialArchetype[]        // start-stage order
export const REGULAR_ARCHETYPES: readonly RegularArchetype[]
export const ENEMY_ARCHETYPES: readonly EnemyArchetype[]            // the snapshot validator reads it
export const ENEMY_START_STAGE: Readonly<Record<RegularArchetype, number>>  // 1,1,1,3,6,9,13,16

export type EnemyBehaviour = "chase" | "ranged" | "bomber" | "shield" | "splitter"
export interface EnemyTraits { behaviour: EnemyBehaviour; melee: boolean; look: { tint: number | null; scale: number } }
export const ENEMY_TRAITS: Readonly<Record<EnemyArchetype, EnemyTraits>>

export const ENEMY_HP_MULTIPLIER: number          // refit (research R2)
export const BAND_HP_GROWTH: Readonly<Record<BandTier, number>>  // ≈ 1.02–1.03 (replaces STAGE_HP_GROWTH 1.0372)
export const BAND_HP_STEP: Readonly<Record<BandTier, number>>    // common 1; HP never falls at a band entry
export const BOSS_HP_FACTOR: number
/** BAND_HP_STEP[tier] x BAND_HP_GROWTH[tier]^(s - entryStage(tier)), tier = newestTier(s) */
export const stageHpScale: (s: number) => number
export const scaleEnemyStats: (archetype: EnemyArchetype, t: number, s: number) => EnemyArchetypeStats
// The boss's HP also carries BOSS_HP_FACTOR (inside scaleEnemyStats for "boss", so bossStats follows).
```

## `enemyTypes.config.ts` (new)

```ts
export const SHAMAN_KEEP_DISTANCE_PX = 260, SHAMAN_RETREAT_PX = 200, SHAMAN_FIRE_RANGE_PX = 320
export const SHAMAN_FIRE_INTERVAL_MS = 2_500
export const ENEMY_BOLT_SPEED_PX_S = 160, ENEMY_BOLT_LIFE_MS = 3_000, ENEMY_BOLT_RADIUS_PX = 6
// Invariant (tested): ENEMY_BOLT_SPEED_PX_S x ENEMY_BOLT_LIFE_MS / 1000 >= SHAMAN_FIRE_RANGE_PX + HERO_BODY_RADIUS + ENEMY_BOLT_RADIUS_PX
export const ENEMY_BOLT_POOL_SIZE = 200
export const BOMBER_PRIME_DISTANCE_PX = 60, BOMBER_FLASH_MS = 800, BOMBER_BLAST_RADIUS_PX = 80
export const SHIELD_TURN_RAD_PER_S = Math.PI / 2, SHIELD_HALF_ARC_RAD = Math.PI / 3
export const SPLITTER_COPIES = 3, SPLITTER_COPY_HP_SHARE = 0.3, SPLITTER_COPY_OFFSET_PX = 24
export const SHIELD_ARC_POOL_SIZE = 300, BLAST_RING_POOL_SIZE = 16, BLOCK_SPARK_POOL_SIZE = 16
export const SWARMER_GROUP_MIN = 8, SWARMER_GROUP_MAX = 12, MEAN_SWARMER_GROUP = 10
export const SWARMER_GROUP_RADIUS_PX = 40
export const FEATURED_SLOTS = 3, ENTRY_MINUTE_DEBUT = 6, ENTRY_MINUTE_FLOOR = 2
export const FEATURED_WEIGHT: Readonly<Record<SpecialArchetype, number>>   // 1.5, 8, 8, 6, 6
```

## `featuredTypes.rules.ts` (new)

```ts
export interface FeaturedType { archetype: SpecialArchetype; entryMs: number }
/** At most FEATURED_SLOTS; rotation by `s mod n` (research R4). Memoized; the same frozen array per stage. */
export const featuredTypes: (s: number) => readonly FeaturedType[]
/** grunt, runner and brute: always true; a special type: featured on s and t >= its entryMs. */
export const isTypeActive: (s: number, archetype: RegularArchetype, t: number) => boolean
/** The featured types sorted by entryMs, ties in start-stage order. Memoized. */
export const featuredEntries: (s: number) => readonly FeaturedType[]
/** The type the next stream draw must be when `forcedCount` entries were forced so far, or null (research R4, FR-013). */
export const forcedTypeAt: (s: number, t: number, forcedCount: number) => SpecialArchetype | null
```

## `spawnSchedule.rules.ts`

```ts
/** Base band (no caster) + every active featured type with FEATURED_WEIGHT. Cached per segment; frozen; no allocation on a hit. */
export const compositionAt: (s: number, t: number) => readonly CompositionEntry[]   // startStage param removed
export const pickArchetype: (composition: readonly CompositionEntry[], rng: Rng) => RegularArchetype  // unchanged
/** 8 + floor(rng() * 5): exactly one draw. */
export const swarmerGroupSize: (rng: Rng) => number
/** Scheduled slots one stream draw fills: MEAN_SWARMER_GROUP for a swarmer, else 1 (material budget only). */
export const slotsPerDraw: (archetype: RegularArchetype) => number
```

## `enemyBehaviour.rules.ts` (new)

```ts
/** Writes the velocity of a ranged enemy (chase plus the separation push beyond keep distance, retreat below the retreat threshold, else separation only) into `out`. */
export const composeRangedVelocity: (dx, dy, distSq, speed, sepX, sepY, out: { vx: number; vy: number }) => void
export type BomberState = "approach" | "priming"
/** Mutates `state` (fields state, remainingMs); returns "blast" on the frame the flash ends. Frozen pauses it. */
export const bomberStep: (state: { state: BomberState; remainingMs: number }, distSq: number, deltaMs: number, frozen: boolean) => "none" | "blast"
export const blastHits: (dx: number, dy: number) => boolean      // within BOMBER_BLAST_RADIUS_PX
/** Mutates `state.timerMs`; returns "fire" (and resets) when timer >= SHAMAN_FIRE_INTERVAL_MS and distance <= SHAMAN_FIRE_RANGE_PX. Frozen pauses it; out of range it holds at the full interval. */
export const shamanFireStep: (state: { timerMs: number }, distSq: number, deltaMs: number, frozen: boolean) => "none" | "fire"
/** Turns `facing` toward `targetAngle` by at most maxRadPerSec x dt; returns the new facing in (-PI, PI]. */
export const turnToward: (facing: number, targetAngle: number, maxRadPerSec: number, dtSeconds: number) => number
/** True when a projectile moving along (dirX, dirY) arrives inside the ±60° front arc. */
export const shieldBlocks: (facingRad: number, dirX: number, dirY: number) => boolean
/** floor(total / copies) each; the remainder on index copies - 1. */
export const splitShare: (total: number, copies: number, index: number) => number
/** Copy i's stats: HP round(0.3 × parentMaxHp), XP/gold by splitShare, damage and speed from the scaled copy. Allocates one object; only on a splitter death or DEV spawn (added in Phase C, T033 review). */
export const splitterCopyStats: (parentMaxHp: number, parentXp: number, parentGold: number, scaledCopy: EnemyArchetypeStats, index: number) => EnemyArchetypeStats
export const SPLITTER_COPY_OFFSETS: readonly { x: number; y: number }[]   // 3 fixed points, 24 px
export const swarmerOffsets: (count: number, outX: Float32Array, outY: Float32Array) => void  // golden angle, ≤ 40 px
/** splitter 0 (no roll), splitterCopy 1/3, every other type 1. */
export const gearChanceShare: (archetype: EnemyArchetype) => number
```

## `enemyBolts.rules.ts` (new)

```ts
export interface BoltBuffers { /* typed arrays, see data-model */ }
export const createBoltBuffers: (capacity: number) => BoltBuffers
export const fireBolt: (b: BoltBuffers, x: number, y: number, targetX: number, targetY: number, damage: number) => number  // slot or -1
/** Moves every bolt, expires those past their life, and returns the slot of the first one within hitRadius of the hero (killing it), or -1. */
export const stepBolts: (b: BoltBuffers, deltaMs: number, heroX: number, heroY: number, hitRadius: number) => number
export const aliveBolts: (b: BoltBuffers) => number
```

## `gearRarity.rules.ts`

- `BandTier` becomes an export (it is a local type today).

## `materialDrops.rules.ts`, `materialDrops.config.ts`

- `MATERIAL_ARCHETYPE_WEIGHT`: research R10 (new types ≤ 3, splitterCopy = splitter / 3, no caster).
- `meanKillWeight` weighs stream entries by `weight × slotsPerDraw`; event entries use a slot factor of 1. The budget per full run is unchanged (`materialDrops.spec.ts` SC-002 check still holds).
- The `eventWeight` archetype parameter takes `RegularArchetype | "elite" | "mix"`.

## `runLimits.ts`

No change to any function. `maxKillGold`'s best gold value and `maxMaterialDrops`' best chance read the new mix automatically. The worst-case test is research R11.

## `combatBalance.rules.ts` (rewritten)

See data-model "Balance model". The 014 hits-to-kill exports (`hitsToKill`, `meanHitsToKill`, `MID_GAME_CASE`, `BASE_CASE` hits) are removed together with their tests (Principle III: they encode superseded targets).

## `loot.rules.ts`

`goldForKill` is unchanged. Splitter copies pass their own share as `goldValue`.
