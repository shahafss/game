---
description: "Tasks for feature 041: opening balance"
---

# Tasks: Opening balance

**Input**: Design documents from `specs/041-opening-balance/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/balance-rules.md, quickstart.md

**Tests**: Required (constitution III, test-first). Each task writes its failing tests first. A test that encodes the
old numbers is updated in the task that changes them, with the reason in a comment ("feature 041, research R-n").

**Organization**: the feature changes five pure rule modules. US1 and US2 (both P1) are one change to enemy strength
and share one task. US4 (spawn rate, mini-boss) comes before US3 (level curve) because the level times depend on the
arrivals. US5 (crowd check) reads the results of all of them.

**Every task**: run commands with a timeout and never start watch-mode or dev-server commands. A task is done when
`npm run lint && npm run build && npm test` and `npm run verify:server` pass (every task changes `src/data/`, which
the server copies). `verify:server` re-syncs `server/src/shared` and can restart a running `nest start --watch`.
Tasks run one at a time, in order: they share test files (`runLimits.spec.ts`, the pacing specs).

**Out of scope for every task**: Phaser systems, Vue components, bridge events, server source files, level-up card
content, hero damage or attack speed, hard-difficulty multipliers, boss and mini-boss strength. If a pacing target
(not an information number) fails only because of this feature's changes, stop and report it; do not retune the
economy.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

None: no new dependency or configuration.

## Phase 2: Foundational

None: each story changes its own rule module.

---

## Phase 3: User Stories 1 and 2 — one-hit opening, toughness in steps (Priority: P1)

**Goal**: regular enemies die to one basic attack for the first 2:00 and then get stronger at 2:00, 5:00, 7:30, 10:00
and 12:30 (FR-001 to FR-010).

**Independent Test**: `combatBalance.spec.ts` one-hit and two-hit checks; quickstart steps 1, 2, 4, 5, 6.

- [X] T001 [US1] [US2] Tests first in `tests/unit/data/enemies.spec.ts` and `tests/unit/data/combatBalance.spec.ts`, then change `src/data/enemies.config.ts` per research R2, data-model "Strength step" and the contract. Add the exported interface `StrengthStep { fromFraction: number; hp: number; damage: number }`, the frozen table `REGULAR_STRENGTH_STEPS` (doc comment: "regular" here means every archetype except `boss` and `elite`, so it includes `splitterCopy`, unlike the `RegularArchetype` type) with exactly these rows (fromFraction, hp, damage): (0, 0.08, 1), (2/15, 0.6, 1.3), (1/3, 1.5, 1.9), (1/2, 2.6, 2.7), (2/3, 3.8, 3.9), (5/6, 6.5, 6.5), and `regularStrengthAt(stageNumber, stageTimeMs)` (last row whose start time `Math.round(fromFraction * stageLengthMs(stageNumber))` is `<= stageTimeMs`, compared in whole ms so 119,999 ms is the first row and 120,000 ms the second, with no epsilon; returns the shared frozen row, no allocation). In `scaleEnemyStats`: every archetype except `boss` and `elite` uses `hp = Math.max(1, Math.round(base.hp * step.hp * stageHpScale(stageNumber)))` and `damage = Math.round(base.damage * step.damage * stageDamageScale(stageNumber))`; `boss` and `elite` keep exactly today's HP and damage (`TIME_HP_DAMAGE_RISE ** fraction`); `moveSpeed`, `xpValue`, `goldValue` unchanged for all. Update the doc comments (`TIME_HP_DAMAGE_RISE` now drives bosses and elites only). Tests in `enemies.spec.ts`: the table rows; rows strictly rise in `hp` and `damage`; the last row is within 10% of `TIME_HP_DAMAGE_RISE`; strength is constant between steps and changes exactly at each step time (119,999 vs 120,000 ms, and each other step) on stages 1 and 50; stage-1 grunt HP is 19 in the opening and 140 from 2:00; opening damage equals `round(base.damage * stageDamageScale(stage))` (FR-004); `boss` and `elite` HP and damage at 0, 3:00, 5:00, 10:00 and 15:00 on stages 1, 20 and 50 equal the values of the old formula (compute the old formula in the test, do not pin numbers); `bossStats` unchanged; HP >= 1 for every archetype on stages 1 to 50 at 0 ms; speed, XP and gold as before. Tests in `combatBalance.spec.ts`: in the "FR-024: band-geared time to kill" describe replace only the grunt 2.0 to 3.0 s test (the 2.5 s target, superseded by spec FR-003) and keep its boss-1 window test (22.5 to 67.5 s) unchanged and passing (FR-009, SC-008); add "feature 041 FR-001": for every stage 1 to 50 and each of `BALANCE_HEROES`, `hitsToKill(hero, bandGearedPower(stage, bandGearedLevel(stage)), type, stage, t) === 1` for `grunt` and `runner` at t = 0 and 119,000 ms; "FR-002": the same with `BASE_POWER` on stage 1; "FR-006": at 120,000 ms `hitsToKill(...) >= 2` for `grunt` and `runner`, for every stage 1 to 50 and class; "SC-005": for every stage and class the band-geared hero's `hitsToKill` on a grunt is strictly higher in each step than in the step before (sampled 1 s after each step time); "FR-007": for every archetype except `boss` and `elite` on every stage 1 to 50, HP and damage at 899,999 ms are within 10% of today's values at 900,000 ms, computed in the test with today's formula including its rounding (`Math.round(base x TIME_HP_DAMAGE_RISE x stage scale)`); keep the "FR-025" describe (late minutes not more than 5% faster than 03:00) passing unchanged (spec FR-010) and say so in its comment; "SC-008": `timeToKillSeconds(hero, bandGeared, "boss", stage, 300,000)` equals the value computed with the old boss formula. Then fix every other test pinned to the old strength (search for `scaleEnemyStats` and fixed enemy HP or damage numbers in `tests/unit/systems/StageDirector.spec.ts`, `tests/unit/systems/EnemyAbilitySystem.spec.ts`, `tests/unit/game/runSceneLoadout.spec.ts`, `tests/unit/game/RunSceneCapture.spec.ts`, `tests/unit/data/combatBalance.spec.ts` report and damage-taken tests, and server tests), each with the reason comment. Use Opus at xhigh (logic shared with the server).

**Checkpoint**: the opening is one-hit and the stage hardens in steps; arrivals, levels and mini-bosses are as before.

---

## Phase 4: User Story 4 — a calm first half minute, first mini-boss at 3:00 (Priority: P2)

**Goal**: 0.7 enemies a second for 30 s, 2 a second at 2:00, the same full-stage total; first mini-boss at 3:00
(FR-012 to FR-015).

**Independent Test**: `spawnSchedule.spec.ts`, `timeline.spec.ts`; quickstart steps 1 and 3.

- [X] T002 [US4] Tests first in `tests/unit/data/spawnSchedule.spec.ts`, then change `src/data/spawnSchedule.rules.ts` per research R3, data-model "Arrival-rate knot" and the contract. Add `FULL_STAGE_SPAWNS_STAGE_1 = 2160` and the frozen `SPAWN_RATE_KNOTS` (fraction, rate): (0, 0.7), (1/30, 0.7), (2/15, 2.0), (1, end rate), where the end rate is computed once at module load so the integral of the three segments over a stage equals `FULL_STAGE_SPAWNS_STAGE_1` (about 3.1731; do not type the rounded number). `spawnRateAt` = the linear rate between knots x `stageCountMultiplier` x `densityOf`; at or past the stage length it is the end rate. `scheduledSpawnsBy` = `Math.floor(multipliers x closed-form integral up to stageTimeMs + FLOOR_EPSILON)`; past the stage length it keeps growing at the end rate. No loop over seconds and no allocation in either function. Remove `BASE_SPAWN_RATE` and `SPAWN_RATE_GROWTH` and every use of them. Tests: knots; stage 1 normal rate 0.7 at 0, 15 s and 30 s, 1.35 at 75 s, 2.0 at 120 s, end rate at 900 s; counts 21 at 30 s, 142 at 120 s, 2160 at 900 s; for every stage 1 to 50 and both difficulties the count at the stage length equals `Math.floor(1.2 x stageCountMultiplier x density x 1800 + FLOOR_EPSILON)` (today's formula written out in the test, FR-013); the rate never falls and the count never falls over a 1-s sweep of stage 1 and stage 50; the count equals the numeric integral of the rate within 1 at 100 sample times; hard is 2.5 times normal in rate. Then fix every test pinned to the old schedule, with the reason comment: `tests/unit/data/runLimits.spec.ts`, `materialDrops.spec.ts`, `lootRules.spec.ts`, `runLevel.rules.spec.ts`, `gearScarcity.spec.ts`, `materialPacing.spec.ts`, `tests/unit/data/helpers/frontierModel.ts`, `tests/unit/systems/StageDirector.spec.ts`, `server/test/runClaims.spec.ts` and any other the run shows. Two recorded fixtures must be regenerated, not hand-edited: `tests/unit/systems/fixtures/stageDirectorSpawns034.json` (test "spawn sequence fixture (feature 034)", regenerate with `UPDATE_FIXTURE=1`) and the 120 `ROLL_CHEST_CLAIM_VECTORS` lines in `tests/unit/data/lootRules.spec.ts`; for the chest vectors check and note that only material slots changed (gear, gold and diamonds stay). In `src/data/materialDrops.rules.ts` update only the comment of `sumOverKills` if it describes the old rate (the Simpson sum stays exact: the knots fall on whole seconds). Use Opus at xhigh.

- [X] T003 [US4] Tests first in `tests/unit/data/timeline.spec.ts`, then change `src/data/timeline.rules.ts` per research R5 and the contract: add `export const FIRST_MINI_BOSS_MS = 180_000` and start `miniBossTimes` there on every stage (replacing `Math.round((2 / 3) * interval)`); the interval, the quiet-window move and the last-start rule are unchanged. Tests: the first `miniBoss` event is at 180,000 ms on every stage 1 to 50, normal and hard; stage 50 normal has 12 mini-bosses; stage 1 normal has mini-bosses at exactly 180, 270, 360, 450, 540, 630, 720 and 810 s; no mini-boss starts in a boss's 20 s quiet window on any stage 1 to 50; rush, ring and swarm events are unchanged (compare with the placements table). Then fix every test pinned to the old mini-boss times or counts, with the reason comment (`runLimits.spec.ts`, `materialDrops.spec.ts`, `lootRules.spec.ts`, `gearScarcity.spec.ts`, `materialPacing.spec.ts`, `StageDirector.spec.ts`; `tests/unit/data/timeline.spec.ts` counts of 10 to 14 mini-bosses; `server/test/runClaims.spec.ts`, which pins `miniBossesBy(1, "normal", 59_999)` and `60_000` to 0 and 1 and uses 200,000 ms; `lootRules.spec.ts` "equals research R6" (`hardGearChanceFactor`, moves by about 0.023) and its `ROLL_CHEST_CLAIM_VECTORS` again (regenerate; only material slots may change); `materialDrops.spec.ts` "fits the research R5 spot values" (per-kill material chances rise about 10% because fewer mini-boss chests carry the budget); `timeline.spec.ts` "starts mini-bosses early" (feature 015 FR-020, superseded by FR-015)). The pacing targets in `materialPacing.spec.ts`, `gearScarcity.spec.ts` and `heroLevels.spec.ts` are expected to pass unchanged. Record the per-kill material chance change and in the task notes how the information numbers of `gearScarcity.spec.ts` moved (gear pieces per full run on stages 1, 15 and 50) for the gate report.

**Checkpoint**: arrivals and the timeline are final; level-up times can now be fitted.

---

## Phase 5: User Story 3 — fast early level-ups (Priority: P2)

**Goal**: first level-up at 7 to 13 s (about 9 on stage 1), run level 6 or 7 at 2:00, final level within 10% of today's (FR-011).

**Independent Test**: `runLevel.rules.spec.ts`; quickstart step 1.

- [X] T004 [US3] Tests first in `tests/unit/data/runLevel.rules.spec.ts`, then change `src/data/runLevel.rules.ts` per research R4, data-model "Run level curve" and the contract: `RUN_XP_BASE = 6`, new `RUN_XP_EARLY_STEP = 8`, `RUN_XP_EARLY_LEVELS = 6`, `RUN_XP_STEP = 27`; `baseXpRequired(level)` = `6 + 8 x (level - 1)` for `level <= 6`, else `46 + RUN_XP_STEP x (level - 6)`. Add a test helper in the spec (not in `src/`): the run level at stage time `t` for a hero that kills every scheduled regular enemy and every event enemy at its start time and collects all XP (regular XP by the mix at each second, as `expectedStageXp` does; mini-bosses and bosses not counted). Tests: needs 6, 14, 22, 30, 38, 46, 73, 100 for levels 1 to 8; strictly rising for levels 1 to 60; with the helper, on every stage 1 to 50, normal and hard (100 ms resolution): the first level-up is between 7 and 13 s (stage 1 normal: 8 to 9.5 s), the run level at 120 s is 6 or 7, and the final level at the stage length is between 18 and 22 (today 20, expected 20; FR-011); each of the first six level-up times on every stage is within 26 s of the same level-up on stage 1 normal (US3 scenario 4; worst expected 25 s, stage 22). If the final level is outside 18 to 22 with 27, change `RUN_XP_STEP` to the whole number that brings the stage-1 final level closest to 20 and record it in the task notes and in data-model.md and research R4. Then fix the tests pinned to the old curve, with the reason comment: `tests/unit/systems/LevelUpDirector.spec.ts`, `tests/unit/persistence/heartbeatSnapshot.spec.ts`, `tests/unit/data/runLimits.spec.ts`, `tests/unit/game/runSceneSkillWiring.spec.ts`, server tests. Use Opus at xhigh.

**Checkpoint**: the opening plays as specified.

---

## Phase 6: User Story 5 — the crowd check (Priority: P3)

**Goal**: the balance model compares kills per second with arrivals and fails when a class cannot keep up in the
first 30 s (FR-016 to FR-018).

**Independent Test**: `combatBalance.spec.ts` crowd tests; the printed report.

- [X] T005 [US5] Tests first in `tests/unit/data/combatBalance.spec.ts`, then add to `src/data/combatBalance.rules.ts` per research R6 and the contract: `arrivalRate(stageNumber, difficulty, stageTimeMs)` (= `spawnRateAt`) and `killCapacity(heroId, power, stageNumber, stageTimeMs)` (= `attacksPerSecond / hitsToKill(heroId, power, "grunt", stageNumber, stageTimeMs)`), and extend `balanceReport` with, per stage, a crowd section (per class at 0:30, 1:00, 2:00, 3:00, 6:00, 9:00, 12:00: arrival rate and kill capacity, two decimals; band-geared power up to 2:00, `cardBuildPower` of the minute from 3:00) and a step section (for each row of `REGULAR_STRENGTH_STEPS`: grunt HP, grunt damage, and hits per class for the band-geared hero). Tests: "feature 041 FR-016": on stages 1, 10, 20, 30, 40 and 50 (normal), for each class with `bandGearedPower`, `killCapacity >= arrivalRate` at 0, 10, 20 and 30 s; the same for `BASE_POWER` on stage 1; `killCapacity` equals `attacksPerSecond` in the opening and halves or more at 120,000 ms; the report contains the crowd and step sections for stages 1 and 20 with every class and every listed time; the existing report assertions still pass. (US5 scenario 3 needs no extra test: the FR-001 test of T001 fails as soon as an opening enemy needs two hits.) Print the report for stages 1, 10, 20, 30, 40 and 50 in the existing "play-test report" test and paste the stage-1 and stage-50 crowd and step sections into the task notes for the gate report.

---

## Phase 7: Polish & cross-cutting

- [X] T006 Verification sweep, no behaviour change. (a) Check FR-018: each of FR-001, FR-002, FR-006, FR-007, FR-011, FR-013 and FR-015 has a test that fails when the rule is broken; add a missing one in the matching spec file. (b) Check SC-003 and SC-004 in tests (21 arrivals in the first 30 s on stage 1; level-up times). (c) Search `src/`, `tests/`, `server/` and `cypress/` for comments or constants that still describe the old numbers (`2.5 s`, `1.2 enemies a second`, `x6.9` for regular enemies, `30 + 15`, mini-boss at two thirds of an interval, `BASE_SPAWN_RATE`, `SPAWN_RATE_GROWTH`) and correct them. (d) Run `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests`, `npm run typecheck:cypress`. (e) Run the Cypress suite once (`npm run test:e2e:ci`, server started per README.md#e2e-tests on free ports with a timeout; never leave a server running). A spec that fails only because of this feature (level-ups or mini-bosses at other times, earlier level-up modals, or weaker opening enemies, for example `cypress/e2e/run-loot.cy.ts` expecting 2 distinct grunt `maxHp` values in a save, or `cypress/e2e/special-cooldown.cy.ts`, which rejects on a natural level-up during targeting and now meets one at about 9 s) gets its wait, expected time or setup corrected with the reason comment and no weakened assertion; known CI-only flakes are reported, not investigated. Report the results.

- [X] T007 [P] Update `docs/vision.md` (FR-020): "Enemy toughness" (the one-hit opening replaces the 2.5 s target; the reference hero definition stays; the six strength steps with their times and factors; bosses and mini-bosses keep the smooth x6.9 rise), "Timed stage" / "Per-stage difficulty" (arrival rate 0.7 a second for 30 s, 2.0 at 2:00, about 3.17 at the end on stage 1 normal, full-stage total unchanged), "Timeline events" (first mini-boss at 3:00, 8 a run on stage 1), "In-run skills and level" (the two-part level curve; first level-up at about 9 s, level 7 by 2:00), the crowd check next to the time-to-kill checks, the line in section 4.4 that mentions "the 2.5 s reference hero of feature 016", and a decision-log row dated 2026-12-02 that names feature 041 and says scripted phases, the warning banner and the big wave are the next feature. Use the final values from the code (T004 may have changed `RUN_XP_STEP`).

- [X] T008 Play-test by the user on a phone per quickstart.md "Manual play check" (SC-001, SC-005, SC-006, SC-007). Tuning requests that stay inside the spec's ranges (the 0.6 HP factor at 2:00, which must stay at or above 0.56 for FR-006; the 2.0 rate at 2:00; the 0.6 to 0.74 start rate; the other step factors) are applied as follow-up fix tasks.

---

## Dependencies & Execution Order

- T001 → T002 → T003 → T004 → T005 → T006 → T008. T007 can run any time after T004 (it touches only
  `docs/vision.md`) but is batched with T006.
- T004 needs T002 and T003 (the level times depend on arrivals and on the timeline's events).
- T005 needs T001 (hits) and T002 (arrival rate).
- No task runs in parallel with another that edits tests: the shared spec files would conflict.

## Batches for implementation

1. T001 (Opus xhigh)
2. T002, T003 (Opus xhigh)
3. T004 (Opus xhigh)
4. T005 (Sonnet)
5. T006, T007 (Sonnet)

## Implementation Strategy

MVP = T001 (the one-hit opening and the steps are playable alone). Each later batch leaves the game playable and all
checks green, so the user can play-test after any batch.
