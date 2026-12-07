# Research: Opening balance (feature 041)

All numbers below were measured on `dev` at 2900507 (2026-12-02) with a scratch probe over the pure rule modules.
"Today" means that commit. They are start values: the play-test (T-final) may move a value inside the spec's range.

## R1. Where enemy strength, spawn counts, levels and the timeline come from

- **Decision**: change only pure rule modules in `src/data/`: `enemies.config.ts` (strength over stage time),
  `spawnSchedule.rules.ts` (arrival rate and count), `timeline.rules.ts` (first mini-boss), `runLevel.rules.ts` (level
  curve), `combatBalance.rules.ts` (model, crowd check, report). No Phaser system, Vue component, bridge event or
  server source file changes.
- **Rationale**: every reader goes through these functions. `StageDirector` and `EnemyAbilitySystem` take strength
  from `scaleEnemyStats`; `StageDirector`, `runLimits`, `loot.rules`, `runLevel.rules` take counts from
  `scheduledSpawnsBy`; `materialDrops.rules` integrates `spawnRateAt`; `LevelUpDirector` and `runLimits` take the curve
  from `runXpRequired` and `stageXpScale`; the server gets the same files through `server/scripts/sync-shared.mjs`
  (run before every server script), so FR-019 holds by construction.
- **Alternatives considered**: a new "opening" system in Phaser that weakens enemies for 2 minutes. Rejected: it would
  not be shared with the server and breaks Principle IX.

## R2. Strength in steps (FR-001 to FR-010)

- **Decision**: regular archetypes (everything except `boss` and `elite`) read HP and damage from two step tables
  indexed by stage time; the boss and the elite keep today's smooth rise `TIME_HP_DAMAGE_RISE ** fraction`.

  | From (stage time) | HP factor | Damage factor | Today's smooth value at that time |
  |---|---|---|---|
  | 0:00 | 0.08 | 1 | 1 |
  | 2:00 | 0.6 | 1.3 | 1.29 |
  | 5:00 | 1.5 | 1.9 | 1.90 |
  | 7:30 | 2.6 | 2.7 | 2.63 |
  | 10:00 | 3.8 | 3.9 | 3.62 |
  | 12:30 | 6.5 | 6.5 | 5.00 (6.9 at 15:00) |

  The factor multiplies today's start strength of the stage: `base x ENEMY_HP_MULTIPLIER x stageHpScale(stage)` for HP
  and `base x stageDamageScale(stage)` for damage. Step times are stored as fractions of the stage length
  (2/15, 1/3, 1/2, 2/3, 5/6), so they follow `stageLengthMs`. A step time belongs to the new step (`>=`).
- **Rationale**:
  - One-hit (FR-001, FR-002): over stages 1 to 50 the reference hero's non-crit hit is between 0.083 (Archer, stage
    50) and 0.365 (Mage, stage 3) of today's grunt HP at 00:00; the no-gear hero on stage 1 hits for at least 33
    against 233 (0.142). A factor of 0.08 is below the smallest ratio, so one constant serves every stage (stage 1
    grunt 19 HP, stage 50 grunt 83 HP against an 86 hit). The runner has less HP than the grunt. No other type spawns
    before 2:00: featured types enter at minute 2 at the earliest (`ENTRY_MINUTE_FLOOR`), the brute at 3:00.
  - Two hits after 2:00 (FR-006, grunt and runner): the grunt needs 0.6 > 0.365. The runner has 8/12 of the grunt's
    HP, so it needs a factor above 0.365 x 12 / 8 = 0.55; 0.6 gives the stage-3 runner about 110 HP against the
    Mage's 100 hit (0.5 left runners one-hit on stages 2 to 5, plan review C1). Swarmers (a quarter of the grunt's HP)
    stay one-hit after 2:00 on most stages; FR-006 covers the grunt and the runner only.
  - Every step adds at least one hit for an unchanged hero (SC-005): each factor is at least 1.46 times the one
    before and the hero already needs 2 or more hits.
  - End of stage (FR-007): 6.5 keeps every regular type on every stage within 10% of today's rounded 15:00 HP and
    damage (worst case 8.1% off). 6.3 failed after rounding of small damage values, for example the stage-1 runner
    at 25 against 28 (plan review round 2, C1).
  - FR-010: HP at 6:00, 9:00 and 12:00 is 2.5, 4.3 and 6.3 times the HP at 3:00; today the smooth curve gives only
    1.47, 2.17 and 3.19, and the check passes today, so it passes with more room.
  - Damage keeps today's value in the opening (FR-004) and follows today's smooth curve at each step time, so the
    hero is hurt about as much as today from 2:00 on; only the last step is higher than today's 12:30 (FR-007).
  - Bosses and mini-bosses (FR-009): they keep the smooth formula, so boss 1 and every elite are unchanged.
- **Alternatives considered**: (a) per-stage opening HP computed from the hero model. Rejected: the game rules would
  depend on the test-side level model. (b) Lowering `ENEMY_HP_MULTIPLIER`. Rejected: it also moves bosses and
  the end of the stage. (c) Keeping `TIME_HP_DAMAGE_RISE` for regular enemies and adding only an opening factor.
  Rejected: the user asked for steps, not a smooth rise.
- **Consequences**: the swarm (1:15) and, on stages 25+, the rush (0:45) are made of opening-strength enemies, so they
  die in one hit too. Each enemy is weaker than today for most of the stage, not only in the opening: a step's HP
  is below today's smooth curve for most of its length (2:00 to 5:00: 0.6 against 1.29 to 1.90; 5:00 to 7:30: 1.5
  against 1.90 to 2.63; 7:30 to 10:00: 2.6 against 2.63 to 3.62; 10:00 to 12:30: 3.8 against 3.62 to 5.00; 12:30 on:
  6.5 against 5.00 to 6.9), damage equals today's only at each step's start, and arrivals are below today's from
  8:53 (R3). A stage-1 grunt has 140 HP from 2:00 (today 301 to 443). This matches the user's play-test
  complaints (too hard); the 5:00 and 7:30 factors were raised from 1.2 and 2.2 after the plan review (W2) to stay
  closer to today. Reported at the gate; tuned in the play-test.

## R3. Arrival rate (FR-012 to FR-014)

- **Decision**: a piecewise-linear rate on stage 1 normal, in enemies a second: 0.7 from 0:00 to 0:30, rising to 2.0
  at 2:00, then rising to the end rate at 15:00. The end rate is derived so the full-stage total equals today's:
  today `1.2 x (900 + 2 x 900² / (2 x 900)) = 2160`; new `21 + 121.5 + 780 x (2 + end) / 2 = 2160`, so
  `end = 3.173`. `stageCountMultiplier` and the hard density multiply the rate as today. `scheduledSpawnsBy` stays a
  closed form (the integral of the segments), an integer that never falls. The knots are stored as stage-time
  fractions (1/30, 2/15) and fall on whole seconds for a 900 s stage.
- **Tuning range of the start rate**: 0.6 to 0.74. The crowd check caps it at 0.749 (the Mage on stage 39 attacks
  1.873 times a second against a 2.5 count multiplier), so the spec's range was narrowed from 0.8 (plan review W3).
- **Rationale**: 0.7 a second lets the slowest reference hero keep up alone (smallest attack rate against arrival over
  stages 1 to 50 is 1.07, the Mage on stage 39; the no-gear Archer on stage 1 has 1.09 attacks a second against 0.7).
  Keeping the total at 2160 keeps kill gold, the kill limits and the gear-per-kill pacing where they are (FR-013:
  "not lower"), and honours the user's wish for fewer enemies better than keeping today's 3.6 end rate (which would
  add 8.7% enemies). Whole-second knots keep the Simpson sum in `materialDrops.rules.ts` exact per 1-s cell.
- **Alternatives considered**: keep the end rate 3.6 (total 2347). Rejected for the reason above; the last minutes
  have 12% fewer arrivals than today instead, while enemy HP and damage there are as today.
- **Numbers**: arrivals by 0:30 = 21 (today 37), by 2:00 = 142 (today 163), rate at 5:00 = 2.27 (today 2.0), at 10:00
  = 2.72 (today 2.8), at 15:00 = 3.17 (today 3.6). The rate is above today's from 1:20 to 8:53 and below it outside that window; the
  running count is behind today's until about 5:00, then ahead (by up to 79 at 8:32), and equal at 15:00.
- **For the play-test**: with basic attacks only the stage-1 reference hero kills 0.38 to 0.68 enemies a second at
  2:00 against 2.0 arriving (stage 50: about 0.4 against 5.0), so skills must carry the run from 2:00, as in the
  recording. Information by FR-017, not a target.

## R4. Run level curve (FR-011)

- **Decision**: XP to leave level `l`, before the stage scale: `6 + 8 x (l - 1)` for levels 1 to 6, then
  `46 + 27 x (l - 6)` from level 7 on. Constants: `RUN_XP_BASE = 6`, `RUN_XP_EARLY_STEP = 8`,
  `RUN_XP_EARLY_LEVELS = 6`, `RUN_XP_STEP = 27`. `stageXpScale` is unchanged in form (it follows the new schedule).
- **Rationale**: the needs 6, 14, 22, 30, 38, 46 sum to 156. With R3, 6 enemies have arrived at 8.6 s (first level-up
  at 8.6 s on stage 1. Over all stages it comes between 7.7 s (stage 4) and 12.6 s (stages 42 and 47), because the
  need scales with the whole-stage XP while the opening arrivals scale with the count multiplier; FR-011 was widened
  to 7 to 13 s after plan review round 2, C2) and 142 regular plus 24 swarm enemies by 2:00, so run level 7 is reached just before 2:00 and
  level 6 at about 1:29 (level 7 at about 1:55). Today's stage-1 run offers about 3,300 XP and ends at level 20; the new schedule offers about 3,290.
  With the 27 step level 20 needs 156 + sum of `46 + 27k` for k = 1..13 = 3,211 XP, so the run ends at level 20
  (28 needs 3,302 and ends at 19: plan review W6). T004 checks the final level is 18 to 22 and refits the step only
  if it is not. Level-up times differ between stages: the worst case is the fifth level-up on stage 22, 113 s against 88 s on
  stage 1 (25 s; today's worst is 36 s, the third level-up on stage 22).
- **Alternatives considered**: a single quadratic. Rejected: harder to read and to tune than two straight parts.
- **Consequence**: the server's `maxRunLevelUpsBy` follows the curve automatically. Level-ups 7+ come about every 35 s
  at first (today about 80 s at that point) and slow toward the end, as today.

## R5. First mini-boss at 3:00 (FR-015)

- **Decision**: `miniBossTimes` starts at a fixed 180,000 ms on every stage and difficulty, then steps by the stage's
  interval with the existing quiet-window rule.
- **Consequence**: stage 1 has 8 mini-bosses a run (3:00, 4:30, 6:00, 7:30, 9:00, 10:30, 12:00, 13:30) where today
  it has 10; stage 50 loses 2 or 3. Fewer mini-boss chests means less chest gear and gold per run. The material drop
  scales are fitted to the budget and adjust by themselves; the gear numbers in `gearScarcity.spec.ts` are
  information and are re-recorded. Reported at the gate.
- **Alternatives considered**: shorten the interval to keep 10. Rejected: the spec keeps the interval.

## R6. Crowd check (FR-016 to FR-018)

- **Decision**: in `combatBalance.rules.ts` add `arrivalRate(stage, difficulty, stageTimeMs)` (= `spawnRateAt`) and
  `killCapacity(heroId, power, stage, stageTimeMs)` = attacks per second / hits to kill the stage's grunt at that
  time, one target per attack for every class (the Warrior's sweep is not counted, so the model is conservative).
  Tests: one-hit for every stage 1 to 50 and class (FR-001), no-gear stage 1 (FR-002), two hits after 2:00 (FR-006),
  capacity >= arrival over 0 to 30 s on stages 1, 10, 20, 30, 40, 50 (FR-016). The report gains a crowd section and a
  hits-per-step section (FR-017).
- **Rationale**: the model already has attacks per second and non-crit hits per class; active skills stay
  unmodelled, so later minutes are information only.

## R7. Tests and docs that move

- Replaced: `combatBalance.spec.ts` "FR-024: band-geared time to kill" (2.5 s target) by the one-hit checks.
- Updated with a reason in each: `enemies.spec.ts`, `spawnSchedule.spec.ts`, `timeline.spec.ts`,
  `runLevel.rules.spec.ts`, `runLimits.spec.ts`, `materialDrops.spec.ts`, `lootRules.spec.ts`,
  `gearScarcity.spec.ts`, `materialPacing.spec.ts`, `StageDirector.spec.ts`, `LevelUpDirector.spec.ts`,
  `heartbeatSnapshot.spec.ts`, and any server test with fixed kill, level or mini-boss numbers.
- Pacing targets (`materialPacing.spec.ts`, hero level model in `frontierModel.ts`) must still pass; if a target moves
  only because 2 mini-boss chests are gone, the implementer reports it and does not retune the economy (out of scope).
- Cypress: the level-up specs use dev tools to force offers; they are run at the end. A spec that waited for a
  natural level-up gets its wait shortened, not removed.
- `docs/vision.md`: enemy toughness target, growth over the stage, spawn rate, first mini-boss, level curve, and a
  decision-log row (FR-020).

## R8. Risks

- The opening may be too easy for a geared player on a replayed stage. Accepted by the spec ("easier on purpose");
  tune `HP factor 0.6` at 2:00 and the 2.0 a second rate first.
- Rounding: tiny opening HP (stage 1 swarmer copies etc. never spawn before 2:00); `Math.round` keeps HP >= 1 for
  every archetype at factor 0.08 (smallest base is the swarmer, 58 HP x 0.08 = 5).
- The enemy cap (3,000) is not approached: the stage total is unchanged.
