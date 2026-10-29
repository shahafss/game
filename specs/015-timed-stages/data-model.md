# Data Model: Feature 015

Shared types live in `src/types` and rules in `src/data`; the server receives both through `sync-shared.mjs`. "Stage time" is always an integer number of ms (`stageTimeMs`), 0..`stageLengthMs`.

## Stage (`src/types/stages.ts`)

| Field | Change | Rule |
|---|---|---|
| `waveCount` | **removed** | — |
| `stageLengthMs` | **new** | `stageLengthMs(stageNumber)` = 900,000 on stages 1–50 (FR-002) |

Derived (not stored): `bossTimesMs(stage) = [L/3, 2L/3, L]` and `BOSS_COUNT = 3`.

## Stage clock (`src/data/stageClock.rules.ts`)

```ts
type StagePhase = "playing" | "bossFight"
interface StageClockState {
  stageTimeMs: number      // 0..L
  phase: StagePhase
  bossIndex: number        // 0 before the first boss; 1..3 = current (bossFight) or last passed boss
  bossesKilled: number     // 0..3, real kills only (a dev jump does not raise it)
}
type ClockDisplay = "playing" | "bossWarning" | "bossFight"
```

Transitions:
- `playing` → `bossFight(k)` when the stage time reaches `bossTimesMs[k-1]`. The time stops exactly there.
- `bossFight(k)` → `playing` when boss k dies (k < 3).
- `bossFight(3)` → victory.
- A dev jump sets `stageTimeMs` and `bossIndex` = the bosses whose time is < t. `bossesKilled` does not change.

## Timeline (`src/data/timeline.rules.ts`)

```ts
type TimelineEventKind = "rush" | "ring" | "swarm" | "miniBoss"   // open for feature 016
interface TimelineEvent {
  kind: TimelineEventKind
  startMs: number
  count: number                         // 1 for miniBoss
  archetype: RegularArchetype | "elite" | "mix"
}
```

Invariants:
- Sorted by `startMs`, deterministic per (stage, difficulty).
- No `startMs` in `[bossTime − 20,000, bossTime]` for any boss time (FR-021).

## Enemy snapshot and run snapshot (`src/types/save.ts`)

`EnemySnapshot`: unchanged (`archetypeId`, `isElite`, `x`, `y`, `hp`). A mini-boss is `archetypeId: "elite"`, `isElite: true`.

`MidRunSnapshot`:

| Field | Change | Rule |
|---|---|---|
| `currentWave`, `spawnedThisWave` | **removed** | FR-040 |
| `stageTimeMs` | **new** | integer ≥ 0, ≤ L |
| `phase` | **new** | `{ kind: "playing" }` or `{ kind: "bossFight"; bossIndex: 1 \| 2 \| 3; arenaX: number; arenaY: number }` |
| `bossIndex` | **new** | 0..3, the clock's `bossIndex` (so a resume after a dev jump keeps the passed bosses passed) |
| `bossesKilled` | **new** | 0..3 |
| `kills` | **new** | integer ≥ 0 (display only, FR-032) |
| `firedEventCount` | **new** | 0..timeline length; events `[0, firedEventCount)` already fired (FR-041) |
| `spawnedRegular` | **new** | regular stream spawns consumed (spawned or skipped), ≤ `scheduledSpawnsBy(t)` |
| `enemies` | rule changed | at most `SNAPSHOT_MAX_REGULAR_ENEMIES` regular enemies (nearest to the hero first), plus every boss and mini-boss |
| `nextEliteDropIndex` | **renamed** `nextMiniChestIndex` | index of the next mini-boss chest |
| `elapsedTime` | unchanged | play time of the run (ms), including boss fights; kept for the existing log/telemetry |

Validation (`usePersistence`): every new field is required and type-checked. A snapshot with `currentWave` and without `stageTimeMs` fails, so the record is discarded (FR-042).

## Loot identities (`src/types/save.ts`)

| Type | Change |
|---|---|
| `GearDropIdentity` | `wave` → `stageTimeMs` (when the drop was created); `dropKind` loses `"elite"` |
| `ChestIdentity` | `wave` → `stageTimeMs` (when its boss or mini-boss died); + `chestKind: "boss" \| "mini"` |
| `ChestLootSnapshot`, `StoneLootSnapshot`, `ScrollLootSnapshot`, `GearLootSnapshot` | `wave` → `stageTimeMs` (+ `chestKind` on chests) |

A chest spill's `dropIndex` is the chest's index within its kind. The spill of a small chest uses `dropKind: "chestSpill"`, which is visual only (its claim already granted it).

## API (`src/types/api.ts`)

| Type | Change |
|---|---|
| `RunClaim` | `kind`: `"gear" \| "chest" \| "miniChest" \| "stone" \| "purity" \| "scroll"` (`"elite"` removed); `wave` → `stageTimeMs` |
| `EndRunRequest` | `survivedWaves` → `stageTimeMs` + `bossesKilled` |
| `RunResultDto` | `survivedWaves` → `stageTimeMs` + `bossesKilled`; `capped` covers time, bosses, outcome and gold |
| `PlayerStateDto` | `highestWave` → `bestStageTimeMs` (max over death and victory runs, as today's scope) |

## Server tables (`server/src/db/schema.ts`, migration 0008)

| Table.column | Change |
|---|---|
| `player_states.highest_wave` | renamed `best_stage_time_ms` (integer, check ≥ 0); existing values reset to 0 |
| `run_claims.wave` | replaced by `stage_time_ms` (integer NOT NULL, check ≥ 0) |
| `run_claims` kind check | `IN ('gear','chest','miniChest','stone','purity','scroll')` |
| `runs` | all rows deleted (cascades to `run_claims`); `runs.result` jsonb now holds the new `RunResultDto` shape |

`review_flags.run_id` and `ledger_entries.run_id` have no foreign key (they outlive their rows, schema.ts line 116), so deleting runs leaves them as they are.

## Vue state (`useGameState`)

`highestWave` → `bestStageTimeMs`. The `RunEndedPayload` / result view reads `stageTimeMs`, `bossesKilled` and `kills` (the kills come from the bridge's `run:ended`, not from the server).

## Crowd buffers (`src/data/crowdSeparation.rules.ts`)

```ts
interface CrowdBuffers {
  capacity: number
  x: Float32Array; y: Float32Array; radius: Float32Array; mass: Float32Array; speed: Float32Array
  outX: Float32Array; outY: Float32Array
  cellHead: Int32Array; next: Int32Array
}
```

Allocated once per run (`createCrowdBuffers(ENEMY_CAP)`); `computeSeparation` writes only into `outX/outY` (no allocation).
