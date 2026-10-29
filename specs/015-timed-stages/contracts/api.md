# Contract: server API and storage

Unchanged endpoints and paths. Only the bodies change.

## `POST /runs/:runId/end`

Request (`EndRunRequest`):

```json
{ "requestId": "uuid", "outcome": "victory|death|surrender", "stageTimeMs": 900000, "bossesKilled": 3, "killGold": 812 }
```

DTO validation (`run.dto.ts`): `stageTimeMs` int 0..`MAX_STAGE_TIME_MS` (86,400,000), `bossesKilled` int 0..`BOSS_COUNT`, `killGold` int ≥ 0 (as today). `survivedWaves` is rejected as an unknown field (whitelist).

Server rules: `capEndReport` (research R7):

| Case | Result | Flag |
|---|---|---|
| `stageTimeMs > L` | cut to L | `end_rule` / `stage_time_beyond_stage` |
| `stageTimeMs > elapsed × 1.02 + 3 s` | cut to that | `duration` / `stage_time_not_reachable` |
| `bossesKilled > bossesReachedBy(stageTimeMs)` | cut | `end_rule` / `bosses_over_reached` |
| victory with `stageTimeMs < L` | death | `end_rule` / `victory_before_stage_end` (only if no flag above) |
| victory with `bossesKilled < 3` | death | `end_rule` / `victory_without_bosses` (only if no flag above) |
| `killGold > floor(maxKillGold(t) × (1 + goldBonus))` | cut | `end_over_limit` / `kill_gold_over_limit` |

Dev runs: only rows 1 and the `bossesKilled ≤ 3` DTO bound apply; `capped` is true when row 1 cut.

Rewards: `heroXp = round(heroXpForRun(stageTimeMs, isVictory) × xpFactor)`. On death and victory, `bestStageTimeMs = max(before, stageTimeMs)`; on surrender it is unchanged. A victory unlocks the next stage and raises the hero's `highestClearedStage` (unchanged). The run end ledger row's details hold `{ outcome, stageTimeMs, bossesKilled, capped }`. Claims with `stageTimeMs >` the accepted `stageTimeMs` are flagged `claims_above_stage_time`.

Response `RunResultDto`: `survivedWaves` replaced by `stageTimeMs` and `bossesKilled`; other fields unchanged.

## `POST /runs/:runId/claims`

Request (`RunClaim`):

```json
{ "kind": "gear|chest|miniChest|stone|purity|scroll", "index": 0, "stageTimeMs": 312000 }
```

DTO: `kind` in the set above (`elite` refused by validation), `index` int ≥ 0, `stageTimeMs` int 0..`MAX_STAGE_TIME_MS`.

Refusals (409 `CLAIM_REFUSED`, review flag except on dev runs, which skip the limit rules):

| Rule | Reason / rule id |
|---|---|
| ended run and `stageTimeMs > result.stageTimeMs` | `claim_rule` / `stage_time_above_result` (also on dev runs) |
| `stageTimeMs > L` | `claim_rule` / `stage_time_beyond_stage` |
| `stageTimeMs > elapsed × 1.02 + 3 s` | `claim_rule` / `stage_time_not_reachable` |
| gear: `index ≥ maxGearDrops(t)` | `claim_over_limit` / `gear_index_over_limit` |
| scroll/stone/purity: `index ≥ max…Drops(t, factor)` | `claim_over_limit` / `…_index_over_limit` |
| chest: `index ≥ bossesReachedBy(t)` | `claim_over_limit` / `chest_index_over_bosses` |
| miniChest: `index ≥ miniBossesBy(t)` | `claim_over_limit` / `mini_chest_index_over_limit` |

Grants: `chest` → `rollChestLoot(index + 1, rng("chest:" + index), scales, s, forceGear)` with `forceGear = run.dev && index >= bossesReachedBy(t)`; `miniChest` → `rollMiniChestLoot(t, rng("miniChest:" + index), scales, s, d)`. Removed: `findChestRefusal` / `chests_over_bosses`, the `elite` grant path. Stored claim row: `stage_time_ms`.

Note: the boss index of a chest is `index + 1` because chest indices count boss chests only (developer chests continue the same counter, so a dev chest after 2 bosses has index 2 and rolls as boss 3's chest with forced gear).

## `GET /player/state` (and every response carrying `PlayerStateDto`)

`highestWave` → `bestStageTimeMs` (int ≥ 0).

## Migration `server/drizzle/0008_*.sql`

1. `DELETE FROM runs;` (cascades to `run_claims`).
2. `ALTER TABLE run_claims DROP COLUMN wave; ADD COLUMN stage_time_ms integer NOT NULL` + check `>= 0`.
3. Replace `run_claims_kind_check` with `kind IN ('gear','chest','miniChest','stone','purity','scroll')`.
4. `ALTER TABLE player_states RENAME COLUMN highest_wave TO best_stage_time_ms; UPDATE player_states SET best_stage_time_ms = 0;` and rename the check to `player_states_best_stage_time_check`.

Generated with drizzle-kit from `schema.ts` and then edited for steps 1 and 4 (data wipe, user decision 2026-10-23). `server/test/schema.spec.ts` is updated.
