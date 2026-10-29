# Contract: pure rules (`src/data`)

Every function here is pure: no Phaser, no Vue, no DOM, no Date, and randomness only through an `Rng` parameter. Both the game and the server import them. `s` = stage number (1..50), `d` = difficulty, `t` = stage time in ms. Numbers are plan defaults; constants are named and exported so a retune changes only them.

## `stages.config.ts`

```ts
export const STAGE_LENGTH_MS = 900_000
export const BOSS_COUNT = 3
export const stageLengthMs: (s: number) => number                 // 900_000 on every stage
export const bossTimesMs: (s: number) => readonly [number, number, number]  // [L/3, 2L/3, L]
export const bossesReachedBy: (s: number, t: number) => number    // count of boss times <= t
// removed: waveCountForStage
```

## `stageClock.rules.ts`

```ts
export const BOSS_WARNING_MS = 10_000
export const createClock: (initial?: Partial<StageClockState>) => StageClockState
/** Advances stage time in `playing`; stops on a boss time and reports it. Mutates `state` (no allocation). */
export const advanceClock: (state: StageClockState, deltaMs: number, s: number) => "none" | "bossStart"
export const onBossKilled: (state: StageClockState) => "resume" | "victory"
export const clockDisplay: (state: StageClockState, s: number) => ClockDisplay
export const jumpTo: (state: StageClockState, t: number, s: number) => void   // dev only (FR-047)
export const DEBUG_SPEEDS: readonly [1, 2, 4]                                  // dev panel (FR-047a)
/** (first boss time > t) − BOSS_WARNING_MS, or null when t is already at/after that point or no boss is left. */
export const nextBossJumpTarget: (s: number, t: number) => number | null
/** min(t + 60_000, stage length − 1); null when t is already at the end. */
export const minuteJumpTarget: (s: number, t: number) => number | null
```

## `enemies.config.ts` (renamed from `waves.config.ts`)

```ts
export type EnemyArchetype, RegularArchetype            // unchanged
export const ENEMY_ARCHETYPE_STATS, ENEMY_HP_MULTIPLIER, ENEMY_START_STAGE   // unchanged
export const stageCountMultiplier, stageHpScale, stageDamageScale, stageSpeedMultiplier // unchanged
export const TIME_HP_DAMAGE_RISE = 1.15 ** 9, TIME_SPEED_RISE = 1.05 ** 9, TIME_GOLD_RISE = 1.08 ** 9
export const stageFraction: (s: number, t: number) => number      // clamp(t / L, 0, 1)
export const goldTimeScale: (s: number, t: number) => number
export const scaleEnemyStats: (a: EnemyArchetype, t: number, s: number) => EnemyArchetypeStats
export const HARD_BOSS_HP_MULTIPLIER = 2.0, HARD_BOSS_DAMAGE_MULTIPLIER = 1.5
export const bossStats: (bossIndex: 1 | 2 | 3, s: number, d: Difficulty) => EnemyArchetypeStats
// removed: WaveDefinition, WaveComposition (→ CompositionEntry in spawnSchedule), buildWaveDefinition,
// effectiveWaveDefinition, isBossWaveNumber, isEliteWaveNumber, bossCountForWave, BOSS/ELITE_WAVE_INTERVAL,
// BREAK_DURATION_MS, HARD_* wave constants, spawnBatchSize, SPAWN_INTERVAL_FLOOR_MS, HARD_MAX_BOSSES,
// BOSS_WAVE_COMPANY_SHARE
```

## `spawnSchedule.rules.ts`

```ts
export const BASE_SPAWN_RATE = 1.2, SPAWN_RATE_GROWTH = 2, HARD_DENSITY = 2.5, MAX_BATCH = 5
export interface CompositionEntry { archetype: RegularArchetype; weight: number }
export const densityOf: (d: Difficulty) => number
export const spawnRateAt: (s: number, d: Difficulty, t: number) => number   // enemies / s
export const scheduledSpawnsBy: (s: number, d: Difficulty, t: number) => number  // integer, monotone in t
export const compositionAt: (s: number, t: number) => readonly CompositionEntry[] // shared frozen arrays
export const pickArchetype: (composition: readonly CompositionEntry[], rng: Rng) => RegularArchetype // 1 draw
```

## `timeline.rules.ts`

```ts
export const MINI_BOSS_QUIET_MS = 20_000
export const miniBossIntervalSec: (s: number) => number           // round(90 − 30 (s−1)/49)
export const stageTimeline: (s: number, d: Difficulty) => readonly TimelineEvent[]   // memoized
export const eventEnemiesBy: (s: number, d: Difficulty, t: number) => number        // non-mini-boss counts, startMs <= t
export const miniBossesBy: (s: number, d: Difficulty, t: number) => number
```

## `eventShapes.rules.ts` (research R4 "Shapes")

```ts
export const RING_RADIUS_PX = 360, RUSH_SPACING_PX = 40, SWARM_RADIUS_PX = 80, RUSH_CHARGE_MS = 4_000
export interface ViewRect { left: number; top: number; right: number; bottom: number }
/** Each writes `count` positions into outX/outY (caller-allocated) and draws a fixed number of rng values. */
export const ringPositions: (count: number, heroX: number, heroY: number, worldMin: number, worldMax: number, outX: Float32Array, outY: Float32Array) => void
export const rushPositions: (count: number, heroX: number, heroY: number, view: ViewRect, rng: Rng, outX: Float32Array, outY: Float32Array, heading: { x: number; y: number }) => void
export const swarmPositions: (count: number, view: ViewRect, rng: Rng, outX: Float32Array, outY: Float32Array) => void
```

## `arena.rules.ts`

```ts
export const ARENA_RADIUS_PX = 400
export const arenaCentre: (heroX: number, heroY: number, worldMin: number, worldMax: number, radius: number, out: { x: number; y: number }) => void
export const clampToCircle: (x: number, y: number, cx: number, cy: number, maxDist: number, out: { x: number; y: number }) => boolean // true when moved
export const bossSpawnPoint: (heroX: number, heroY: number, cx: number, cy: number, radius: number, out: { x: number; y: number }) => void
```

## `crowd.config.ts` / `crowdSeparation.rules.ts`

```ts
export const ENEMY_CAP = 3_000, SEPARATION_SPACING = 0.35, SEPARATION_STRENGTH = 1.2, GRID_CELL_PX = 48
export const STOP_DISTANCE = 38, ATTACK_EXIT_MARGIN_PX = 8   // STOP_DISTANCE moved from Enemy.ts
export const ARCHETYPE_MASS: Readonly<Record<EnemyArchetype, number>>
export const SNAPSHOT_MAX_REGULAR_ENEMIES = 2_000, SNAPSHOT_MAX_GEMS = 500
export const createCrowdBuffers: (capacity: number) => CrowdBuffers
/** Writes outX/outY for indices [0, count); no allocation. spacing 0 → zeros. */
export const computeSeparation: (b: CrowdBuffers, count: number, heroX: number, heroY: number,
  viewLeft: number, viewTop: number, viewRight: number, viewBottom: number, spacing: number) => void
/**
 * The one velocity rule shared by Enemy.trackTarget and the tests (research R10, plan review C1).
 * dx/dy/distSq: offset to the hero. Walk: chase + separation. Attack (enter at STOP_DISTANCE, leave beyond
 * STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX): separation only. Writes out.vx, out.vy, out.inAttack.
 */
export const composeEnemyVelocity: (dx: number, dy: number, distSq: number, speed: number, sepX: number, sepY: number,
  inAttack: boolean, out: { vx: number; vy: number; inAttack: boolean }) => void
```

## `xpGems.rules.ts`

```ts
export type GemTier = "green" | "blue" | "gold"
export const GEM_TIER_BLUE_MIN = 3, GEM_TIER_GOLD_MIN = 5
export const gemTier: (xpValue: number) => GemTier
```

## `loot.rules.ts`

```ts
export const BOSS_CHEST_TIER_STEP = 10   // boss k scales like the old wave-10k chest
export const rollChestLoot: (bossIndex: number, rng: Rng, scales: MaterialDropScales, s: number, forceGear?: boolean) => ChestRoll
export const rollMiniChestLoot: (t: number, rng: Rng, scales: MaterialDropScales, s: number, d: Difficulty) => ChestRoll
export const goldForKill: (goldValue: number, s: number, t: number, goldBonus?: number) => number
export const hardGearChanceFactor: (s: number) => number           // recomputed from schedule + timeline
export const gearDropChance: (isElite: boolean, d: Difficulty, s: number) => number   // unchanged signature
export const rollGearDrop: (rng: Rng, s: number) => ItemRoll   // regular kills only; the "elite" source is removed (the small chest draws its own base and rarity)
```

## `gearRarity.rules.ts`

```ts
export const chestGearChance: (bossIndex: number) => number       // min(1, 0.25 + 0.25 (bossIndex − 1))
```

## `materialDrops.rules.ts` / `.config.ts`

```ts
export const MATERIAL_BUDGET_PER_MINUTE_STAGE_1: Record<DropMaterialKind, number>   // refit (R9)
export const MATERIAL_TIME_RISE = 1.02 ** 9
export const materialBudget: (kind: DropMaterialKind, s: number, d: Difficulty) => number   // per full run
export const materialDropScales: (s: number, d: Difficulty, factor: number) => MaterialDropScales
export const materialDropChance: (scales, kind, archetype: EnemyArchetype, t: number, s: number) => number
export const chestMaterialChance: (scales, kind, t: number, s: number) => number     // boss chest
export const miniChestMaterialChance: (scales, kind, t: number, s: number) => number // small chest
// removed: stageWaveTable, MATERIAL_BUDGET_PER_WAVE_STAGE_1, MATERIAL_WAVE_GROWTH
```

## `heroes.config.ts` / `pacing.config.ts`

```ts
export const HERO_XP_PER_STAGE_MINUTE: number                      // fitted (R8)
export const heroXpForRun: (stageTimeMs: number, victory: boolean) => number
export const BOSS_FIGHT_MODEL_SECONDS = 45, MODEL_KILL_SHARE = 1     // pacing model only (research R9)
// removed: HERO_XP_PER_WAVE, waveSeconds, BASE_WAVE_LENGTH_SECONDS
```

## `runLimits.ts`

```ts
export const maxStageTimeFor: (elapsedMs: number) => number        // elapsed × 1.02 + 3000
export const maxRegularKillsBy: (s, d, t) => number
export const maxKillGold: (stageId: StageId, d: Difficulty, t: number) => number
export const maxGearDrops, maxScrollDrops(…, factor), maxStoneDrops(…, factor), maxPurityDrops(…, factor)
export const maxMiniChests: (stageId, d, t) => number
export const maxBossChests: (stageId, t) => number
// removed: spawnTimeMs, minMsToReachWave, minMsForVictory, maxEliteDrops, isEliteClaimWave, bossesInWave, bossesUpToWave
```
