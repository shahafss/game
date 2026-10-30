# Data Model: feature 016

Pure shared types live in `src/data` (configs and rules) and `src/types`. Phaser state is ephemeral. Nothing changes on the server's database (no migration).

## Enemy archetype (`src/data/enemies.config.ts`)

| Field | Type | Notes |
|---|---|---|
| `EnemyArchetype` | union | grunt, runner, brute, swarmer, shaman, bomber, shieldbearer, splitter, splitterCopy, elite, boss (`caster` removed) |
| `SpecialArchetype` | union | swarmer, shaman, bomber, shieldbearer, splitter |
| `RegularArchetype` | union | grunt, runner, brute, plus `SpecialArchetype` (drawable by the stream and events) |
| `ENEMY_START_STAGE` | `Record<RegularArchetype, number>` | 1, 1, 1, 3, 6, 9, 13, 16 |
| `ENEMY_ARCHETYPE_STATS` | `Record<EnemyArchetype, EnemyArchetypeStats>` | FR-010; HP through `withBaseHp` (swarmer `withBaseHp(3)`); splitterCopy HP = `round(0.3 × splitter HP)` |
| `ENEMY_TRAITS` | `Record<EnemyArchetype, EnemyTraits>` | `behaviour`, `melee`, `look { tint, scale }` |
| `BAND_HP_GROWTH`, `BAND_HP_STEP`, `ENEMY_HP_MULTIPLIER`, `BOSS_HP_FACTOR` | `Record<BandTier, number>` / numbers | fitted (research R2); `BandTier` exported from `gearRarity.rules.ts` |
| `baseTint` (Enemy) | number \| null | restored after hit flash, freeze, bomber flash (research R1) |

Validation:
- `stageHpScale(s)` is positive and never falls from one stage to the next.
- Every stage's band-geared TTK is 2.0–3.0 s (test).

## Featured set (`src/data/featuredTypes.rules.ts`)

```ts
interface FeaturedType { archetype: SpecialArchetype; entryMs: number }
featuredTypes(stageNumber: number): readonly FeaturedType[]   // memoized, frozen, ≤ 3, start-stage order
isTypeActive(stageNumber: number, archetype: RegularArchetype, stageTimeMs: number): boolean
featuredEntries(stageNumber: number): readonly FeaturedType[]   // sorted by entryMs, ties in start-stage order
forcedTypeAt(stageNumber: number, stageTimeMs: number, forcedCount: number): SpecialArchetype | null
```

Rules:
- A type with `startStage > s` is never in the set.
- `entryMs = 60_000 × max(2, 6 − (s − startStage))`.
- The selection follows research R4.
- The set depends on the stage only; difficulty and seed play no part.
- Guaranteed first spawn: the director's `forcedEntryCount` (0..entries) only grows during play (`jumpTo(t)`, DEV only, recomputes it); it is saved in the snapshot (research R4).

## Composition (`src/data/spawnSchedule.rules.ts`)

```ts
interface CompositionEntry { archetype: RegularArchetype; weight: number }
compositionAt(stageNumber, stageTimeMs): readonly CompositionEntry[]   // base band + active featured types
slotsPerDraw(archetype): number          // swarmer MEAN_SWARMER_GROUP (10), else 1 (for the material budget)
swarmerGroupSize(rng): number            // 8..12, one draw
```

## Enemy behaviour state (`src/game/entities/Enemy.ts`, ephemeral)

| Field | Type | Used by |
|---|---|---|
| `archetypeId` | `EnemyArchetype` | all |
| `traits` | `EnemyTraits` (reference into the table) | all |
| `fireTimerMs` | number | shaman |
| `bomberState` | `"approach" \| "priming"` | bomber |
| `primingRemainingMs` | number | bomber |
| `shieldFacingRad` | number | shieldbearer |
| `isSplitterCopy` | derived from `archetypeId === "splitterCopy"` | splitter rules |
| `firstHitStageMs` | number (−1 = never hit) | DEV STATS |

State transitions:
- **Bomber**:
  - `approach` → `priming(800)` at ≤ 60 px.
  - `priming` → blast at 0, then vanish (no reward).
  - `priming` → death, with its reward.
  - Freeze pauses the timer. A resume or boss clear resets the bomber (resume) or removes it (boss clear).
- **Shaman**: the timer accumulates while not frozen; firing at ≥ 2,500 ms within 320 px resets it, whether or not a bolt was free.
- **Splitter**: death → split queue entry → up to 3 copies on the next ability update.

## Enemy bolt (`src/data/enemyBolts.rules.ts` + `src/game/systems/EnemyBoltSystem.ts`)

```ts
interface BoltBuffers { x, y, vx, vy, lifeMs, damage: Float32Array; alive: Uint8Array; capacity: number }
createBoltBuffers(capacity): BoltBuffers
fireBolt(buffers, x, y, targetX, targetY, damage): number           // slot, or -1 when full
stepBolts(buffers, deltaMs, heroX, heroY, hitRadius): number        // index of first hero hit or -1; expires bolts
```

- Capacity is 200 (FR-020).
- Bolts live 3,000 ms and fly at 160 px/s; each hits once, then dies.

## Split queue and reward share (`src/data/enemyBehaviour.rules.ts`)

```ts
splitShare(total: number, copies: number, index: number): number   // floor share, remainder on the last index
splitterCopyOffsets: readonly { x: number; y: number }[]            // 3 fixed offsets, 24 px
gearChanceShare(archetype: EnemyArchetype): number                   // splitter 0, splitterCopy 1/3, else 1
```

The split queue (Phaser side, preallocated) holds 256 entries of `{x, y, maxHp, xp, gold}` in typed arrays.

## Material weights (`src/data/materialDrops.config.ts`)

`MATERIAL_ARCHETYPE_WEIGHT`:

| Type | Weight |
|---|---|
| grunt | 1 |
| runner | 1 |
| brute | 3 |
| swarmer | 0.25 |
| shaman | 3 |
| bomber | 3 |
| shieldbearer | 3 |
| splitter | 3 |
| splitterCopy | 1 |
| elite | 20 |
| boss | 2000 |

New types never exceed 3.

## Balance model (`src/data/combatBalance.rules.ts`)

```ts
interface HeroPower {
  level: number
  skillTree: Readonly<Record<string, number>>
  gear: "weapon-only" | { rarity: Rarity; level: number }   // full 7-slot set; the band-geared hero uses level 0
  cards: Readonly<Record<string, number>>                    // cardKey → picks
}
BASE_POWER: HeroPower
bandGearedPower(stageNumber, level): HeroPower
cardBuildPower(stageNumber, level, minute: 3 | 6 | 9 | 12): HeroPower
DAMAGE_PASSIVE_ORDER: Record<BalanceHeroId, readonly [nodeId: string, ranks: number][]>
REFERENCE_CARD_BUILDS: Record<3 | 6 | 9 | 12, Readonly<Record<string, number>>>
heroCombatStats(hero, power): { expectedHit; nonCritHit; attacksPerSecond }
timeToKillSeconds(hero, power, archetype, stageNumber, stageTimeMs): number
hitsToKill(hero, power, archetype, stageNumber, stageTimeMs): number   // ceil(hp / nonCritHit), reported
meanTimeToKill(power, archetype, stageNumber, stageTimeMs): number
balanceReport(...): string
```

Test helper: `bandGearedLevel(stageNumber)` and `FIRST_WIN_RATE = 0.8` in `tests/unit/data/helpers/frontierModel.ts`.

## Snapshot (`src/types/save.ts`)

```ts
interface EnemySnapshot {
  archetypeId: EnemyArchetype     // new union
  isElite: boolean
  x: number; y: number; hp: number
  xpValue?: number; goldValue?: number   // splitterCopy only
}
// MidRunSnapshot adds: forcedEntryCount: number
```

Written by `src/game/util/buildHeartbeatSnapshot.ts`, restored by `RunScene.hydrateEnemies`.

The validator rejects an unknown `archetypeId`, so the whole record is discarded (FR-031).

## Bridge payloads

See [contracts/bridge-ui.md](contracts/bridge-ui.md).
