# Data model: Lobby fixes and best time per stage (035)

## BestStageTimes (new)

`Record<string, Partial<Record<Difficulty, number>>>` — stage id → difficulty → best accepted stage time in ms.

| Rule | Detail |
|---|---|
| Keys | A stage id from `stages.config.ts` (the run's `stageId`); a difficulty `"normal"` or `"hard"` |
| Values | Positive integers (ms); a missing key = no best time (0) |
| Update | At run end (death, surrender, victory): `withBestStageTime(old, run.stageId, run.difficulty, acceptedStageTimeMs)`; only that entry can change, and only upward |
| Read | `bestStageTimeFor(times, stageId, difficulty)` → number (0 when missing) |
| Start | `{}` for a new account and for every existing row after the migration |

## player_states (server table, changed)

| Column | Before | After |
|---|---|---|
| `best_stage_time_ms` integer NOT NULL, check `>= 0` | present | **dropped** (with `player_states_best_stage_time_check`) |
| `best_stage_times` jsonb NOT NULL DEFAULT `'{}'` | — | **added**, `$type<BestStageTimes>()` |

Migration `server/drizzle/0011_*.sql` (generated). Existing rows get `{}`; old best times are not carried over (spec).
`version` increases with every run end that already changes the row, as today.

## PlayerStateDto (API, changed)

- `bestStageTimeMs: number` → **removed**.
- `bestStageTimes: BestStageTimes` → **added** (always present, `{}` when empty).

## Lobby state (`useGameState`, changed)

- `state.bestStageTimeMs` → `state.bestStageTimes` (blank `{}`; applied in `applyServerState` with `reconcileRecord`, so an equal answer keeps the reference).
- `GameStateSnapshot.bestStageTimeMs` → removed (no reader).

## Unchanged

- `StageCard`'s `bestStageTimeMs` prop and its display rule (unlocked and > 0).
- The run row (`runs.stage_id`, `runs.difficulty`) — already stored at run start.
- What counts as a run's stage time (the server-accepted `stageTimeMs`).
