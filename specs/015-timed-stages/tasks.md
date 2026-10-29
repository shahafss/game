---

description: "Task list for feature 015: Survivor.io-style timed stages"
---

# Tasks: Timed Stages (Survivor.io-style)

**Input**: Design documents from `specs/015-timed-stages/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R14), data-model.md, contracts/rules.md, contracts/api.md, contracts/bridge-ui.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first). Each task first writes or updates its tests and sees them fail for the right reason. A test that encodes wave behaviour is rewritten in the task that changes the behaviour. The reason goes in the test as "feature 015: waves replaced by stage time" (FR-049). No test is deleted to make a change pass. A wave test whose subject is removed (for example `buildWaveDefinition`) is replaced by the time-based test of its successor in the same task, and the task report names the old test and its replacement.

**Gates**: `npm run lint && npm run build && npm test`. Tasks that touch `src/types`, `src/data` or `server/` also run `npm run verify:server`. Tasks that change a type used by tests or Cypress also run `npm run typecheck:tests && npm run typecheck:cypress`. Tasks that change `cypress/` run the specs they touch (`npm run test:e2e:ci` with the server as described in README.md#e2e-tests). Run the gates one after another, never in parallel.

**Phase 3 cut-over (plan.md, the cut-over note under Complexity Tracking)**: the Phase 3 tasks (T008–T020) change shared types and rules that every layer uses, so the full gates cannot pass between them.
- While working, each task must pass **its own** unit tests (`npx vitest run <files>` and, for server tasks, `npm --prefix server exec vitest run <files>`).
- A Phase 3 task is **not** marked `[X]` until T021's full gates pass; T008–T021 are then marked done together (Principle III: a task is done only when the gate passes).
- Phases 1, 2 and 4–8 use the normal per-task gates.

**Randomness**: every gameplay draw uses a seeded run stream (`spawn` for positions, archetype picks and event shapes). No new stream is added.

**Migrations**: generate with `npm --prefix server run db:generate`, then edit the SQL by hand where a task says so (as `server/drizzle/0004_pink_chat.sql` did).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**:
  - US1: timed stage and bosses
  - US2: server time-based runs
  - US3: timeline events
  - US4: crowd
  - US5: HUD
  - US6: resume and jump-to-time

---

## Phase 1: Setup

- [X] T001 Run the baseline gates before any change (`npm run lint && npm run build && npm test`, then `npm run verify:server`, then `npm run typecheck:tests && npm run typecheck:cypress`) and record the test counts in the task report. Nothing to edit.
- [X] T002 Pin today's pacing values (research R9, SC-007).
  - Add `tests/unit/data/fixtures/pacingBaseline.ts`. It exports constants computed **now, from the wave model**, with `tests/unit/data/helpers/frontierModel.ts`, `heroXpForRun` and the 013/014 pacing specs. Per stage 1, 10, 20, 30, 40 and 50:
    - scrolls/h, stones/h and purity/h (normal, full rate)
    - hero XP/h (same model as `heroLevels.spec.ts`)
    - gear items/h by tier (`gearPerHour`)
    - boss-chest gold/h and diamonds/h, normal and hard (information only; plan review W5)
    - plus the minutes to the first Low scroll on stage 1 and the four 013 day-anchors (9.3 / 79.6 / 91.5 / 70.4)
  - Write them as literal numbers, rounded to 4 significant digits, with a comment saying "feature 015 T002: the wave model's values, computed before the cut-over; never recomputed".
  - Add `tests/unit/data/pacingBaseline.spec.ts`, which checks that the fixture matches today's model (it passes now). T013 replaces it with the time-model comparison.

---

## Phase 2: Foundational — new pure rules side by side (additive, green)

**Purpose**: every new pure rule exists and is tested before the cut-over. Nothing reads these rules yet, and no wave code changes.

- [X] T003 Stage length, boss minutes and the stage clock (research R1; contracts/rules.md `stages.config.ts`, `stageClock.rules.ts`; data-model.md "Stage clock"; FR-002, FR-003, FR-010, FR-031, FR-047).
  - **Tests first**:
    - `tests/unit/data/stagesRules.spec.ts` (new cases): `stageLengthMs(s) === 900_000` for s = 1, 20 and 50; `bossTimesMs(1)` equals `[300_000, 600_000, 900_000]`; `bossesReachedBy(1, 299_999) === 0`, `(1, 300_000) === 1`, `(1, 900_000) === 3`; `STAGES[i].stageLengthMs === 900_000`.
    - New `tests/unit/data/stageClock.spec.ts`:
      - `advanceClock` from 0 by 1,000 ms gives 1,000 and `"none"`; from 299,500 by 1,000 stops at exactly 300,000 with `"bossStart"`, phase `bossFight`, `bossIndex` 1; in `bossFight` it does not advance.
      - `onBossKilled` returns `"resume"` for bosses 1–2 and `"victory"` for boss 3, and raises `bossesKilled`.
      - `clockDisplay`: `"bossWarning"` from 290,000 to < 300,000, `"bossFight"` during the fight, otherwise `"playing"`.
      - `jumpTo(state, 650_000)` sets the time and `bossIndex` 2 with `bossesKilled` unchanged.
      - `formatStageTime(0) === "00:00"`, `(65_400) === "01:05"`, `(900_000) === "15:00"`.
  - **Then**:
    - `src/data/stages.config.ts`: add `STAGE_LENGTH_MS`, `BOSS_COUNT`, `stageLengthMs`, `bossTimesMs` and `bossesReachedBy`. `buildStage` sets `stageLengthMs`. Keep `waveCount` and `waveCountForStage` for now; T009 removes them.
    - `src/types/stages.ts`: add `stageLengthMs: number` to `StageConfig`.
    - New `src/data/stageClock.rules.ts` per the contract. `advanceClock` mutates the state object (no allocation).
- [X] T004 [P] Spawn schedule (research R3; contracts/rules.md `spawnSchedule.rules.ts`; FR-005, FR-006, FR-008, FR-017).
  - **Tests first** in new `tests/unit/data/spawnSchedule.spec.ts`:
    - `scheduledSpawnsBy(1, "normal", 900_000) === 2160`.
    - `scheduledSpawnsBy(39, "normal", 900_000) === 5400`.
    - Hard is `floor(2.5 ×` the unfloored normal count.
    - It is monotone non-decreasing over t in 100-ms steps, and 0 at t = 0.
    - `spawnRateAt(1, "normal", 0) === 1.2` and `(1, "normal", 900_000) === 3.6`.
    - `compositionAt(1, t)`:
      - t < 60 s: grunt 100
      - 60 ≤ t < 180 s: grunt 70 / runner 30
      - 180 ≤ t < 360 s: grunt 55 / runner 30 / brute 15
      - otherwise: grunt 40 / runner 30 / brute 20 / caster 10
    - It never contains `elite` or `boss`.
    - The same array object is returned for the same band (no allocation).
    - `pickArchetype` draws exactly one number and follows the weights over 100,000 seeded picks (±1 point).
  - **Then** new `src/data/spawnSchedule.rules.ts`. It imports `stageCountMultiplier` and `ENEMY_START_STAGE` from `@/data/waves.config` for now; T008 switches the import to `enemies.config`.
- [X] T005 Timeline (research R4 including its table; contracts/rules.md `timeline.rules.ts`; data-model.md "Timeline"; FR-018–FR-021, FR-023, SC-002). Depends on T003 and T004.
  - **Tests first** in new `tests/unit/data/timeline.spec.ts`:
    - The research R4 table holds for stages 1, 10, 20, 30, 40 and 50: mini-boss count per run (10 / 10 / 11 / 12 / 13 / 14), event kinds per segment, and swarm, rush and ring sizes per segment (normal). On hard every count is ×2.5 (rounded as specified), except that mini-bosses stay 1.
    - Events are sorted by `startMs`.
    - No `startMs` lies in `[bossTime − 20_000, bossTime]`.
    - Stage 1 has ≥ 7 mini-bosses and ≥ 3 other events. Stage 1's mini-boss times equal the list in research R4.
    - On every stage 1–50, the first mini-boss comes before 120 s, the gap between consecutive mini-bosses is 60–120 s of stage time (also across a boss minute), and none starts in a quiet window (FR-020).
    - Two calls return the same array (memoized).
    - `eventEnemiesBy(1, "normal", 75_000) === 24` (the stage-1 swarm at 01:15).
    - `miniBossesBy(1, "normal", 60_000) === 1`.
    - The kind type accepts adding a kind later: a type-level test that `TimelineEventKind` is a string union.
  - **Then** new `src/data/timeline.rules.ts`.
- [X] T006 [P] Arena and gem tier rules (research R5, R11; contracts/rules.md `arena.rules.ts`, `xpGems.rules.ts`; FR-011, FR-033).
  - **Tests first** in new `tests/unit/data/arenaRules.spec.ts`:
    - `arenaCentre` keeps a hero at the map centre where it is and moves a hero 100 px from the edge inward, so that `centre ± 400` fits inside `[-1500 + pad, 1500 − pad]`.
    - `clampToCircle` leaves a point inside unchanged (returns false) and moves a point outside onto the circle (returns true).
    - `bossSpawnPoint` is inside the circle and ≥ 0.6 × radius from the hero.
  - **Tests first** in new `tests/unit/data/xpGems.spec.ts`: `gemTier(1)` is green, `(3)` blue, `(4)` blue, `(5)` gold, `(25)` gold; the default archetype XP values map to grunt/runner green, brute/caster blue and elite/boss gold.
  - **Then** new `src/data/arena.rules.ts` and `src/data/xpGems.rules.ts`. They write into `out` parameters (no allocation).
- [X] T007 [P] Crowd separation solver (research R10; contracts/rules.md `crowd.config.ts`, `crowdSeparation.rules.ts`; data-model.md "Crowd buffers"; FR-024–FR-027, SC-005).
  - **Tests first** in new `tests/unit/data/crowdSeparation.spec.ts`:
    - Two grunts at the same point get opposite pushes of equal size.
    - A brute (mass 3) and a grunt overlapping: the grunt's push is 3× the brute's.
    - With spacing 0 every output is 0.
    - A grunt pair farther apart than `(rA + rB) × spacing` gets 0.
    - A runner directly behind a slower grunt (relative to the hero) gets a sideways component, and a grunt behind a runner does not.
    - The output magnitude is ≤ `SEPARATION_STRENGTH × speed`.
    - An enemy outside the view rectangle plus margin gets 0.
    - `composeEnemyVelocity` (research R10, plan review C1):
      - Walk = chase + separation.
      - Attack is entered at `STOP_DISTANCE` and left only beyond `STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX`; in attack the velocity is the separation only.
      - A push of 1.2 × speed straight outward beats the inward chase (the enemy moves outward).
      - Spacing 0 (zero push) gives today's chase-and-stop velocities exactly.
    - **SC-005 / US4 AS1 simulation**: step the **same** two functions the game uses (`computeSeparation` + `composeEnemyVelocity`) with the shipped `SEPARATION_SPACING`, for 40 grunts that start at seeded random positions 300–600 px from a still hero, for 5 s at 60 Hz. Assert:
      - All 40 end within 200 px of the hero (SC-005).
      - Not all of them are within `STOP_DISTANCE` of the hero.
      - The median nearest-neighbour distance is ≥ 0.5 × spacing × 2 × radius (US4 AS1: a crowd, not one point).
      - With spacing 0, the same simulation ends with every grunt within `STOP_DISTANCE` (today's blob, which proves the test can tell the two apart).
    - **No allocation**: `createCrowdBuffers` is the only place that allocates (spy on the typed-array constructors during 100 `computeSeparation` calls; no new array).
  - **Then** new `src/data/crowd.config.ts` (with `ENEMY_CAP = 1_500`, `SEPARATION_STRENGTH = 1.2`, `STOP_DISTANCE = 38`, `ATTACK_EXIT_MARGIN_PX = 8`, `SNAPSHOT_MAX_REGULAR_ENEMIES = 2_000` and `SNAPSHOT_MAX_GEMS = 500`) and `src/data/crowdSeparation.rules.ts` (`createCrowdBuffers`, `computeSeparation`, `composeEnemyVelocity`). `ARCHETYPE_MASS` is typed over `EnemyArchetype` from `@/data/waves.config` for now; T008 switches it.

**Checkpoint**: the new rules are green, and the game still plays waves.

---

## Phase 3: User Stories 1 + 2 — the cut-over to stage time (Priority: P1) 🎯 MVP

**Goal**: waves are gone from the shared rules, the types, the server, Phaser and the screens that showed them.
- A stage is played on the timer with the scheduled stream and three boss fights in an arena.
- The server accepts and rewards time-based runs.
- Pacing per hour matches the baseline.

**Independent test**: quickstart.md scenarios 1–6 and 12.

- [X] T008 [US1] Enemy strength by stage time (research R2; contracts/rules.md `enemies.config.ts`; FR-007, FR-009, FR-015, FR-016).
  - `git mv src/data/waves.config.ts src/data/enemies.config.ts` and update every import (`grep -rn "waves.config" src server/src tests cypress`).
  - Remove every wave definition, constant and function that contracts/rules.md lists as "removed".
  - Add `TIME_HP_DAMAGE_RISE`, `TIME_SPEED_RISE`, `TIME_GOLD_RISE`, `stageFraction`, `goldTimeScale`, `scaleEnemyStats(archetype, stageTimeMs, stageNumber)`, `HARD_BOSS_HP_MULTIPLIER = 2.0`, `HARD_BOSS_DAMAGE_MULTIPLIER = 1.5` and `bossStats`.
  - Switch the imports added in T004 and T007 to `enemies.config`.
  - **Tests first**:
    - Rewrite `tests/unit/data/waves.spec.ts` as `tests/unit/data/enemies.spec.ts`:
      - `scaleEnemyStats("grunt", 0, s)` equals today's wave-1 stats for s = 1, 20 and 50. Pin the numbers from today's `scaleEnemyStats("grunt", 1, s)` before deleting it.
      - At 900,000 ms, HP and damage are ×`1.15^9` (±1 from rounding) and speed ×`1.05^9`.
      - The rise is the same on stages 1 and 50 (FR-007).
      - `goldTimeScale(s, 900_000)` ≈ 1.999.
      - `bossStats(1, 1, "normal")` HP = round(boss base × 3.518^(1/3)); `bossStats(3, 1, "normal")` HP = round(boss base × 3.518).
      - Hard boss HP is ×2 and damage ×1.5 of normal.
    - `tests/unit/data/combatBalance.spec.ts` and `src/data/combatBalance.rules.ts`: the `wave` parameter becomes `stageTimeMs` (the balance case uses 0). The 3 / 6 mean-hit targets stay unchanged and green.
- [X] T009 [US1] Remove wave counts from stages (FR-002, FR-004, FR-039).
  - `src/data/stages.config.ts`: delete `waveCountForStage`, `BASE_WAVE_COUNT`, `WAVES_PER_BLOCK` and `STAGES_PER_WAVE_BLOCK`.
  - `src/types/stages.ts`: delete `waveCount`.
  - `src/game/PhaserBridge.ts`: `waveCount` → `stageLengthMs` in the start-run data and the log.
  - `src/data/stages.rules.ts`: the comment says "beats the final boss of a stage".
  - **Tests first**: update `tests/unit/data/stagesRules.spec.ts`, which drops the wave-count cases (reason stated) and keeps the T003 length cases.
- [X] T010 [US1] Chests, mini chests, kill gold, gear factor and material scales on time (research R6, R9 "Material budget per minute", "Gear"; contracts/rules.md `loot.rules.ts`, `gearRarity.rules.ts`, `materialDrops.*`; FR-009, FR-022, FR-044–FR-046).
  - **Tests first**:
    - `tests/unit/data/lootRules.spec.ts`:
      - `rollChestLoot(bossIndex, …)` with bossIndex 1 / 2 / 3 gives the same gold, diamonds and gear hit as today's `rollChestLoot(wave = 10 / 20 / 30, …)` for the 013/014 golden seeds. Regenerate the goldens where only the material chance changed, with the reason.
      - The draw count is unchanged.
      - `chestGearChance(1/2/3)` is 0.25 / 0.5 / 0.75 (and rewrite `tests/unit/data/gearRarity.spec.ts`'s `chestGearChance(wave)` cases, with the reason).
      - `rollGearDrop(rng, s)` keeps its regular draw order (base, then rarity). The `"elite"` source is removed (contracts/rules.md); update its cases.
      - New `rollMiniChestLoot` cases:
        - The draw order is gear chance, base, rarity, gold, diamonds, material hit, then material kind, then the scroll rank on a scroll hit. Assert it with a counting rng.
        - Over 200,000 seeds: gear share 5% ± 0.3 points (normal); hard = 5% × `hardGearChanceFactor(s)`; the rarity follows the stage's elite odds; the mean gold is ≤ 1/4 of the stage's first boss chest; at most 1 diamond; at most one material; never `dropOptions`.
      - `goldForKill(1, 1, 900_000) === 2` and `goldForKill(1, 1, 0) === 1`.
      - `hardGearChanceFactor(s)` is in (0, 1) on stages 1–50, and a full hard run's expected items (kills + mini chests + boss chests) equal 1.5× normal's (±1e-9), computed from `scheduledSpawnsBy` + `eventEnemiesBy`, `miniBossesBy` and the 3 boss chests.
    - `tests/unit/data/materialDrops.spec.ts` and `stoneDrops.spec.ts`:
      - A full run's expected drops (the integral of kills × chance over the schedule + timeline, plus mini chests and boss chests) equal `materialBudget(kind, s, d) × factor` on stages 1, 5, 20 and 50, normal and hard (±1e-6 relative). This is SC-002 of feature 012, now on time.
      - `materialDropChance` rises with t by `MATERIAL_TIME_RISE^f`.
      - The rank-odds and factor tests are unchanged.
  - **Then**:
    - `src/data/loot.rules.ts`:
      - `rollChestLoot(bossIndex, rng, scales, stageNumber, forceGear)` (the boss time is `bossTimesMs[min(bossIndex, 3) − 1]`) uses `chestTier = BOSS_CHEST_TIER_STEP × bossIndex` where `wave` was used (the old chest wave) and takes the material chance at `bossTimesMs[bossIndex − 1]`. The `bossCount` parameter is removed.
      - `rollMiniChestLoot` follows research R6.
      - `goldForKill(goldValue, stageNumber, stageTimeMs, goldBonus)`.
      - `expectedKillItems` and `expectedChestItems` come from the schedule.
      - `GEAR_DROP_CHANCE_ELITE` is kept as the mini chest's chance.
    - `src/data/gearRarity.rules.ts` / `.config.ts`: `chestGearChance(bossIndex)`; `FIRST_BOSS_WAVE` is removed; the comments say "boss k".
    - `src/data/materialDrops.config.ts`: `MATERIAL_BUDGET_PER_MINUTE_STAGE_1` (start values: scroll 0.0355, stone 0.02172, purity 0.004344, i.e. today's ×60/22) and `MATERIAL_TIME_RISE`; `MATERIAL_WAVE_GROWTH` and `MATERIAL_BUDGET_PER_WAVE_STAGE_1` are removed. The curve constants stay as they are until T013.
    - `src/data/materialDrops.rules.ts`:
      - `materialBudget` per full run = per minute × `stageLengthMs / 60_000`.
      - `materialDropScales(s, d, factor)` computes `expectedWeight` once from the schedule, with a 1-s Simpson sum over `spawnRateAt` × `compositionAt` weights × `killWeight(a, t)`, plus the timeline's events and mini-boss chests (elite weight) and 3 boss chests (boss weight).
      - `materialDropChance(scales, kind, archetype, t, s)`, `chestMaterialChance(scales, kind, t, s)` and `miniChestMaterialChance`.
      - `stageWaveTable` is removed.
- [X] T011 [US2] Time-based run limits (research R7; contracts/rules.md `runLimits.ts`; FR-035–FR-038). Depends on T005 and T010.
  - **Tests first**: rewrite `tests/unit/data/runLimits.spec.ts`, with the reason stated:
    - `maxStageTimeFor(60_000) === 64_200`.
    - `maxRegularKillsBy(1, "normal", 75_000) === scheduledSpawnsBy(…) + 24`.
    - `maxKillGold` is monotone in t and ≥ the honest gold of a run that kills every scheduled enemy at its spawn time with the best value. Compute it by summing `goldForKill` over the schedule in 1-s steps, plus mini-bosses and bosses.
    - `maxBossChests(stage_1, 299_999) === 0` and `(…, 300_000) === 1`.
    - `maxMiniChests(stage_1, "normal", 60_000) === 1`.
    - Gear and material limits are ≥ the expected count + 4σ for an honest full run, on stages 1, 20 and 50 and both difficulties.
  - **Then** rewrite `src/data/runLimits.ts`. Every function contracts/rules.md marks "removed" is deleted.
- [X] T012 [US2] Hero XP per stage minute and the time-based frontier model (research R8, R9; FR-043; SC-007).
  - **Tests first**:
    - Rewrite `tests/unit/data/helpers/frontierModel.ts` on time per research R9:
      - 50% wins; death time uniform over 0..L in 1-s steps; won run = L + 3 boss fights; a lost run counts the bosses passed before death, and the fight it died in counts half.
      - Wall time = stage time + `BOSS_FIGHT_MODEL_SECONDS` per fight.
      - Kills = `maxRegularKillsBy` at the death time, with half credit for the last 60 s.
      - Chests: boss chests of the bosses killed, mini chests of the mini-bosses whose `startMs` is before the death time − 30 s.
      - Its exports keep their names (`gearPerHour`, `scrollsPerHour`, `averageRun`, …) and gain `heroXpPerHour`.
    - `tests/unit/data/heroLevels.spec.ts`:
      - `heroXpForRun(450_000, false)` is half of `heroXpForRun(900_000, false)`; a victory doubles it; it does not depend on the stage (FR-043, US2 AS6).
      - `heroXpPerHour` on stages 1/10/20/30/40/50 is within ±10% of the T002 baseline.
      - Level 10 / 25 / 50 at 40 min / 12 h / 60 h within ±10%.
      - Pin `HERO_XP_PER_STAGE_MINUTE`.
    - `tests/unit/data/rewardsRules.spec.ts`: the per-wave `heroXpForRun` cases are rewritten on stage time (reason stated).
  - **Then**:
    - `src/data/heroes.config.ts`: `HERO_XP_PER_STAGE_MINUTE`, fitted by bisection until the per-hour check sits closest to the baseline and the value is rounded to 1 decimal. `heroXpForRun(stageTimeMs, victory)`. `HERO_XP_PER_WAVE` is removed.
    - `src/data/pacing.config.ts`: `BOSS_FIGHT_MODEL_SECONDS = 45`; `waveSeconds` and `BASE_WAVE_LENGTH_SECONDS` are removed.
- [X] T013 [US2] Refit the material constants and the per-hour checks (research R9; FR-044, FR-046; SC-007). Depends on T010 and T012.
  - **Tests first**:
    - Rewrite `tests/unit/data/materialPacing.spec.ts` on the time model:
      - First Low scroll on stage 1 in 45 min ±10%.
      - The 013 day-anchors (stage 5 Low +10 / +15, stage 20 Medium +15, stage 50 High +15) within ±10% of the T002 baseline values.
      - Scrolls, stones and purity per hour on stages 1/10/20/30/40/50 within ±10% of the baseline.
      - Materials per hour never drop from stage s to s + 1 (013 rule).
      - The fitted values are pinned within ±5% (as 013 did).
    - `tests/unit/data/gearScarcity.spec.ts`:
      - Hard gives 1.5× normal's items on every stage (asserted).
      - The hours-to-a-full-set table is printed, not asserted (information, as in 013).
    - Assert that no boss chest's material chance reaches the `min(1, …)` limit on stages 1–50, normal and hard (plan review suggestion; otherwise the exact-budget check of T010 is off).
    - Print the boss-chest gold/h and diamonds/h of the time model next to the T002 baseline (information, not asserted).
    - Replace `pacingBaseline.spec.ts` (T002) with a check that the fixture is unchanged.
  - **Then** refit `MATERIAL_BUDGET_PER_MINUTE_STAGE_1`, `MATERIAL_CURVE_GAIN` and `MATERIAL_CURVE_LEVELLING` in `src/data/materialDrops.config.ts`, in a small script or test helper that is not shipped. Update the doc comments with the fitted values. Record the fitted values and the per-stage results in the task report.
- [X] T014 [US1] [US2] Shared types and the client persistence validators (data-model.md "Enemy snapshot and run snapshot", "Loot identities", "API"; contracts/api.md; contracts/bridge-ui.md; FR-001, FR-040, FR-042).
  - **Tests first**:
    - `tests/unit/api/apiTypes.spec.ts` and `server/test/sharedTypes.spec.ts`: type checks for the new shapes.
    - `tests/unit/persistence/activeRunRecord.spec.ts` and `heartbeatSnapshot.spec.ts`:
      - A snapshot with `stageTimeMs`, `phase`, `bossIndex`, `bossesKilled`, `kills`, `firedEventCount`, `spawnedRegular` and `nextMiniChestIndex` validates.
      - A snapshot with `currentWave` and no `stageTimeMs` is **rejected** (the record is discarded, FR-042).
      - A `pendingEnd` needs `stageTimeMs` and `bossesKilled`.
      - A claim with `wave` instead of `stageTimeMs` is rejected.
      - `phase.kind` is `"playing"`, or `"bossFight"` with `bossIndex` 1–3 and finite `arenaX`/`arenaY`.
  - **Then**:
    - `src/types/api.ts`: `RunClaim`, `EndRunRequest`, `RunResultDto` and `PlayerStateDto.bestStageTimeMs`.
    - `src/types/save.ts`: `MidRunSnapshot`, `GearDropIdentity`, `ChestIdentity` (+ `chestKind`), the loot snapshots and `GearDropKind` without `"elite"`.
    - `src/types/events.ts`:
      - `run:ended` per contracts/bridge-ui.md.
      - New `run:stage-clock`, `run:run-counters`, `cmd:debug-jump-to-time` and `cmd:debug-spawn-crowd`.
      - `run:wave-changed` and `run:wave-break` are removed.
    - `src/composables/usePersistence.ts`: the validators.
    - `cypress/support/storage.ts` and `cypress/support/commands.ts`: the snapshot fixture and the restart check use `stageTimeMs` (restarted run: `stageTimeMs < 10_000`).
- [X] T015 [US2] Server: end report, claims, rewards, schema and migration 0008 (research R7; contracts/api.md; FR-035–FR-039; SC-003).
  - **Tests first**: rewrite `server/test/runEnd.spec.ts` and `server/test/runClaims.spec.ts` on stage time, with the reason stated:
    - Every row of contracts/api.md's two tables.
    - US2 AS1–AS5:
      - An honest 15:00 / 3-boss victory after ≥ 15 min of wall time is a victory, unlocks the next stage and doubles XP.
      - 2 bosses → death + flag.
      - Inflated time → cut + flag.
      - Gold over the limit → cut + flag.
      - A chest claim at 04:00 → 409.
      - A miniChest index over `miniBossesBy` → 409.
      - A dev run skips them (gate decision 1).
    - Hero XP = `heroXpForRun(stageTimeMs, victory) × xpFactor`.
    - `bestStageTimeMs` = max over death/victory; a surrender leaves it unchanged.
    - The claims-above-stage-time flag.
    - The dev chest with `forceGear` (index ≥ `bossesReachedBy`).
    - Update `server/test/schema.spec.ts` (columns and checks), `hasProgress.spec.ts`, `playerState.spec.ts`, `playerActions.spec.ts`, `enhancement.spec.ts`, `devTools.spec.ts`, `runs.spec.ts` and `deleteAccount.spec.ts` where they use `highestWave`, `wave` or `survivedWaves`.
  - **Then**:
    - `server/src/runs/dto/run.dto.ts`: `stageTimeMs` int 0..86,400,000; `bossesKilled` int 0..3; claim `kind` in `gear | chest | miniChest | stone | purity | scroll`.
    - `server/src/runs/end-caps.ts` per research R7.
    - `server/src/runs/claims.service.ts`: the refusals and grants of contracts/api.md; `findChestRefusal` and the elite path are deleted.
    - `server/src/runs/runs.service.ts`:
      - Rewards, the dev-run path and the claim flag.
      - The `run_end` ledger-row condition (today `survivedWaves >= 1`, line ~345) becomes `stageTimeMs >= 1000`.
      - The claims-above-report check (line ~386) becomes `claim.stageTimeMs > stageTimeMs`, rule `claims_above_stage_time`.
    - `server/src/db/schema.ts`: `bestStageTimeMs`, `stageTimeMs` and the kind check.
    - `server/drizzle/0008_*.sql`: generated, then edited per contracts/api.md "Migration".
    - `server/src/player-core/player-state.service.ts`: `bestStageTimeMs`.
- [X] T016 [US1] `StageDirector` replaces `SpawnDirector` (research R1, R3; FR-001, FR-003, FR-005, FR-011–FR-013).
  - **Tests first**: new `tests/unit/systems/StageDirector.spec.ts`, which replaces `SpawnDirector.spec.ts`. Port every still-meaningful case (edge spawn point, pool-full handling, deterministic picks) and give the reason for each wave case dropped:
    - With a fake pool, after 10 s of 16-ms updates the director has spawned `scheduledSpawnsBy(1, "normal", 10_000)`, at most `MAX_BATCH` per update.
    - With a full pool the scheduled spawns are skipped: no backlog after room appears, and no `spawn`-stream draw for a skipped spawn.
    - Archetypes follow `compositionAt`.
    - At 300,000 ms:
      - `onBossStart` is called once.
      - `EnemyPool.vanishAll` releases every enemy without calling `onEnemyKilled`.
      - The clock is paused and no spawn happens during the fight.
    - `notifyBossKilled()` resumes the clock at 300,000, and spawning continues from `scheduledSpawnsBy(300_000)`.
    - After boss 3, `onVictory` fires once.
    - Stage time does not advance while the director is not updated (the scene is paused).
    - A `run:stage-clock` emit happens on each whole-second change and each display change, never twice for the same values.
  - **Then**:
    - New `src/game/systems/StageDirector.ts`: the clock state, the regular stream, boss phase start/end hooks (arena and boss wired in T017), `stageTimeMs`, `bossesKilled`, `spawnedRegular`, the `run:stage-clock` emits, `stop()`.
    - Delete `src/game/systems/SpawnDirector.ts`.
    - `src/game/pools/EnemyPool.ts`: `vanishAll()` resets dying enemies too, with no callbacks.
- [X] T017 [US1] Arena and time-based bosses (research R5, R6; contracts/rules.md `arena.rules.ts`; FR-011–FR-016; US1 AS3–AS9).
  - **Tests first**:
    - New `tests/unit/systems/ArenaSystem.spec.ts`:
      - `close(heroX, heroY)` stores the clamped centre.
      - `constrain(player)` keeps the container inside `radius − heroRadius`; the boss sprite stays inside too.
      - `open()` stops clamping.
      - The wall graphics are created once, not per close.
      - XP gems, gear drops and chests are never clamped (FR-012). A gem outside the arena still homes to the hero and is collected (`XpSystem` with the arena closed).
    - `tests/unit/systems/BossDirector.spec.ts`:
      - `spawnBoss(bossIndex)` uses `bossStats(bossIndex, s, d)`; hard gives one boss with ×2 HP.
      - A boss chest rolls `rollChestLoot(chestIndex + 1, …)` and reports a `chest` claim with `stageTimeMs`.
      - The chest pool holds 20.
      - `restoreBoss` uses `bossStats` with the exact saved hp.
      - The client's developer-chest rule matches the server (contracts/api.md): in a dev run, a boss chest with `chestIndex >= bossesReachedBy(s, chest.stageTimeMs)` rolls with `forceGear`. A real boss's chest never does.
      - `rollChestLoot` with `bossIndex > 3` (a dev chest after 3 bosses) reads the material time at `bossTimesMs` clamped to the last boss, so no `undefined` / NaN chance.
  - **Then**:
    - New `src/game/systems/ArenaSystem.ts`: a ring graphic, a close tween, and a per-frame `constrain` using `clampToCircle` (no allocation; a scratch `out` object).
    - `src/game/systems/BossDirector.ts`: `spawnBoss(bossIndex, x, y)`; chest identity `{ chestIndex, stageTimeMs, chestKind: "boss" }`; `setWave` is removed and `setStageTime(t)` added; `CHEST_POOL_CAPACITY = 20`.
    - `src/game/entities/Chest.ts`: `stageTimeMs` and `chestKind` replace `wave`.
- [X] T018 [US1] Drops and loot identity on time; the elite drop is removed (research R6, R12; FR-022, FR-046).
  - **Tests first**:
    - `tests/unit/systems/GearDropSystem.spec.ts`:
      - A kill's drops carry `stageTimeMs`, and material chances use `materialDropChance(…, t, s)`.
      - An `elite` (mini-boss) kill rolls **no** per-kill gear or material draw (the `dropChance`/`stoneDrops`/`scrollDrops` streams are not advanced).
      - The `"elite"` drop kind no longer exists.
      - Rewrite the wave cases (reason stated).
    - `tests/unit/util/hydrateRunLoot.spec.ts`, `createLootCollectedHandler.spec.ts` and `tests/unit/game/runRandomWiring.spec.ts`: `stageTimeMs` identities; the scales come from `materialDropScales(s, d, factor)`.
  - **Then**:
    - `src/game/systems/GearDropSystem.ts`: the identity fields, the removal of the elite path and `nextEliteDropIndex`.
    - `src/game/entities/GearDrop.ts`.
    - `src/game/util/hydrateRunLoot.ts`, `spawnDebugGearDrop.ts` (`stageTimeMs` parameter) and `buildRunRandomWiring.ts`.
- [X] T019 [US1] `RunScene` wiring on stage time (research R1, R5, R12; FR-001, FR-011–FR-014, FR-034; US1 AS1–AS8).
  - **Tests first**:
    - `tests/unit/game/RunSceneCapture.spec.ts` and `tests/unit/persistence/heartbeatSnapshot.spec.ts` (`buildHeartbeatSnapshot`): the snapshot holds `stageTimeMs`, `phase` (`playing`), `bossIndex`, `bossesKilled`, `kills`, `firedEventCount`, `spawnedRegular` and `nextMiniChestIndex`, and no wave fields.
    - `tests/unit/game/runSeeding.spec.ts`: wave references are replaced.
  - **Then** in `src/game/scenes/RunScene.ts`:
    - Construct `StageDirector` and `ArenaSystem`. The boss start hook vanishes enemies, closes the arena and spawns the boss; the boss kill hook calls `notifyBossKilled`, opens the arena and, after boss 3, calls `handleVictory`.
    - `onEnemyKilled` / `onBossKilled` use `goldForKill(…, stageNumber, stageTimeMs, …)` and pass `stageTimeMs` to drops, and increment a `kills` counter (bosses and mini-bosses too; vanished enemies never).
    - `endRun` emits `run:ended { stageTimeMs, bossesKilled, kills, … }` and computes hero XP from `heroXpForRun(stageTimeMs, victory)`.
    - The arena `constrain` runs after `player.move` and after `bossDir.update`.
    - The wave events and logs are removed, and `run:stage-clock` is re-broadcast after `run:started` on a resume. `src/game/systems/VictoryCollector.ts`'s comments say "final boss killed" instead of "last wave cleared".
    - The resume path restores a **playing**-phase snapshot: the clock at `stageTimeMs`, `spawnedRegular`, enemies with `scaleEnemyStats(a, stageTimeMs, s)` and hp clamped. The boss-phase restore is T030.
    - `src/game/util/buildHeartbeatSnapshot.ts`: the new fields, with the enemy list unchanged for now (T030 adds the cap).
- [X] T020 [US1] [US2] Vue on stage time (contracts/bridge-ui.md "Screens", HUD timer; FR-004, FR-031, FR-034).
  - **Tests first**:
    - `tests/unit/components/HudLayer.spec.ts`:
      - `run:stage-clock { stageTimeMs: 65_000, display: "playing" }` shows `01:05` in `hud-timer`; `bossWarning` shows `⚠ BOSS`; `bossFight` with bossIndex 2 shows `BOSS 2/3`.
      - An identical event does not re-render the value.
      - No wave text and no break banner.
    - `RunResultModal.spec.ts`: "Time Survived" `07:30` from `stageTimeMs`.
    - `StageCard.spec.ts`: the pill `15:00`; "Best: 07:12" from `bestStageTimeMs`, hidden at 0.
    - `ResumeRunModal.spec.ts`: "Time" `07:12`.
    - `tests/unit/composables/useRunSync.spec.ts`:
      - The end request carries `stageTimeMs` and `bossesKilled` from `run:ended`.
      - Surrender sends the snapshot's `stageTimeMs` and `bossesKilled`.
    - `useGameState.spec.ts`: `bestStageTimeMs`.
    - Also update `useAuth.spec.ts`, `useGameplaySync.spec.ts`, `PauseOverlay.spec.ts`, `HomeView.spec.ts`, `tests/helpers/playerStateFixture.ts` and `tests/unit/api/runs.spec.ts` where they use wave fields.
  - **Then**: `src/components/game/HudLayer.tsx` (the wave badge → timer badge, the break banner removed), `RunResultModal.tsx`, `src/components/meta/StageCard.tsx`, `StageCarousel.tsx`, `ResumeRunModal.tsx`, `src/composables/useRunSync.ts` and `useGameState.ts`.
- [X] T021 [US1] [US2] Phase gate and the no-waves check (research R13; FR-039).
  - **Test first**: new `tests/unit/ci/noWaves.spec.ts` per research R13. Rename `SpecialSkillSystem`'s `STORM_ARROWS_PER_WAVE` / `STORM_WAVES` / `STORM_WAVE_DELAY_MS` to `…_PER_VOLLEY` / `STORM_VOLLEYS` / `STORM_VOLLEY_DELAY_MS` (no behaviour change), along with its spec.
  - Then run the **full gates**: `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests && npm run typecheck:cypress`. Fix what is left, within the files of T008–T020 only. Report the test counts against T001.

**Checkpoint**: stage 1 plays 15:00 with three boss fights; the server checks time-based reports; no waves remain. Events, crowd separation, the new HUD and boss-fight resume are still missing.

---

## Phase 4: User Story 3 — timeline events (Priority: P2)

**Goal**: rush, ring, swarm and mini-boss events fire on the timeline; mini-bosses drop small chests.

**Independent test**: quickstart.md scenario 7.

- [X] T022 [US3] Fire the timeline events (research R4; contracts/rules.md `eventShapes.rules.ts`; FR-018–FR-021; US3 AS1–AS5, AS7).
  - **Tests first** in new `tests/unit/data/eventShapes.spec.ts` (Principle IX: the shapes are pure rules):
    - `ringPositions` puts `count` points evenly on a 360-px circle around the hero, clamped to the world.
    - `rushPositions` puts a line of points 40 px apart just outside one side of the view rectangle, with one shared heading toward the hero's position at spawn.
    - Rush movement (plan decision, review W6): rush enemies move on that fixed heading at runner speed for `RUSH_CHARGE_MS = 4_000` (long enough to cross the screen), then chase like the others. A test steps one rush enemy and checks the straight line for 4 s, then the chase.
    - `swarmPositions` puts points within 80 px of a centre outside a view edge.
    - Each shape draws a fixed number of `rng` values per event (same seed → same positions), writes into caller-provided `Float32Array` buffers, and allocates nothing.
  - **Tests first** in `tests/unit/systems/StageDirector.spec.ts`:
    - Events fire in order when `startMs ≤ t`, each exactly once (the cursor).
    - The director places event enemies at the positions the `eventShapes` rules return, and ring, rush and swarm events use them.
    - A mini-boss spawns one elite with tint and ×1.5 scale and `isElite`.
    - Under the cap an event spawns what fits and skips the rest.
    - No event fires during a boss fight; a mini-boss alive at a boss minute vanishes with no chest.
    - Two runs with the same seed place the same positions.
    - `firedEventCount` is exposed.
  - **Then**:
    - New `src/data/eventShapes.rules.ts` per contracts/rules.md.
    - `src/game/systems/StageDirector.ts`: event spawning; positions from `eventShapes` with the `spawn` stream; preallocated position buffers sized to the largest event count of the run's timeline.
    - `src/game/entities/Enemy.ts`: `chargeHeadingX/Y` and `chargeRemainingMs`, set by a rush spawn and reset in `spawn()`. While a charge is active, `trackTarget` moves on the heading (separation still applies), with no allocation.
- [X] T023 [US3] Mini-boss small chests in the game (research R6; FR-022; US3 AS6).
  - **Tests first**:
    - `tests/unit/systems/BossDirector.spec.ts`:
      - `dropMiniChest(x, y)` spawns a small chest (scale ×0.6) with `{ chestIndex: nextMiniChestIndex++, stageTimeMs, chestKind: "mini" }`.
      - Opening it rolls `rollMiniChestLoot` with seed `"miniChest:" + index` and reports one `miniChest` claim; its spilled item uses `dropKind: "chestSpill"`.
      - `getNextMiniChestIndex` is saved and restored.
    - `tests/unit/game/RunSceneCapture.spec.ts`: an elite kill calls `dropMiniChest` and counts one kill.
  - **Then** `src/game/systems/BossDirector.ts`, `src/game/entities/Chest.ts` (the small variant), `src/game/scenes/RunScene.ts` (`onEnemyKilled`: an elite → `dropMiniChest`) and `src/game/util/buildHeartbeatSnapshot.ts` / `hydrateRunLoot.ts` (`chestKind`).

**Checkpoint**: the timeline plays and mini-boss chests are claimed and granted.

---

## Phase 5: User Story 4 — a big, squeezable crowd (Priority: P2)

**Goal**: the crowd keeps soft spacing, fast enemies slip around slow ones, the cap is above 500, and no XP is lost.

**Independent test**: quickstart.md scenarios 8–9, then the Phase D stress test.

- [X] T024 [US4] Separation in the enemy pool (research R10; FR-024–FR-027).
  - **Tests first** in `tests/unit/pools/EnemyPool.spec.ts` (new or extended; Phaser test doubles as in the existing pool specs):
    - `update` fills the crowd buffers only from alive enemies, calls `computeSeparation` once per frame, and passes `outX/outY` to each enemy's `trackTarget`.
    - With `SEPARATION_SPACING` 0 the pass is skipped.
    - No array or object is created per frame (spy on the buffer creation: called once).
  - **Tests first** in `tests/unit/entities/Enemy.spec.ts`:
    - `trackTarget(tx, ty, sepX, sepY)` sets the body velocity to what `composeEnemyVelocity` returns, in walk **and** in attack (an attacker gets the separation push, plan review C1).
    - The attack animation and damage cycle is unchanged while a pushed attacker stays within `STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX` (no flicker to walk).
    - Frozen and knockback states ignore separation.
  - **Then** `src/game/pools/EnemyPool.ts` (`createCrowdBuffers(capacity)` in the constructor; the view rect comes from a camera reference passed in) and `src/game/entities/Enemy.ts` (`STOP_DISTANCE` is imported from `crowd.config.ts`; the walk/attack decision and the velocity come from `composeEnemyVelocity`).
- [X] T025 [US4] Pools sized from `ENEMY_CAP` and no lost XP (research R11; FR-028, FR-029; SC-006; US4 AS5–AS6).
  - **Tests first**:
    - `tests/unit/systems/XpSystem.spec.ts` (new): with a pool of 3, spawning 10 gems of value 2 grants 14 XP straight away through `director.addXp` and keeps 3 gems flying. After they are collected, the total XP equals 20 (SC-006).
    - `tests/unit/game/RunSceneCapture.spec.ts`, or a constants test: the enemy pool capacity is `ENEMY_CAP`, the gem pool `2 × ENEMY_CAP` and the projectile pool `max(1024, ENEMY_CAP)`.
  - **Then**:
    - `src/game/systems/XpSystem.ts`.
    - `src/game/scenes/RunScene.ts`: the pool constants come from `crowd.config.ts`; `ENEMY_POOL_CAPACITY = 500` is removed.
    - `src/game/pools/ObjectPool.ts`: the dev warning threshold (`POOL_WARN_THRESHOLD = 500`) becomes per pool, at 90% of the pool's capacity, so normal play at the cap prints no leak warning. Add a test for it.
- [X] T026 [US4] Dev command `cmd:debug-spawn-crowd` (research R14; Story 4 independent test).
  - **Test first** in `tests/unit/game/RunSceneCapture.spec.ts` (or the dev-commands spec in use): the command spawns `min(count, freeSlots)` grunts at edge points and only exists when `import.meta.env.DEV`.
  - **Then** `src/game/scenes/RunScene.ts` (the handler in the DEV block, unsubscribed in `shutdown`).

**Checkpoint**: the crowd behaves, and the stress test can be run.

---

## Phase 6: User Story 5 — Survivor.io-style HUD (Priority: P2)

**Goal**: a full-width XP bar with a flash, the timer with the boss warning, kill and gold counters, and gems in three colours.

**Independent test**: quickstart.md scenario 10.

- [X] T027 [US5] Kill and gold counters (contracts/bridge-ui.md `run:run-counters`, "Screens"; FR-032, FR-034; US5 AS4–AS5).
  - **Tests first**:
    - `tests/unit/game/RunSceneCapture.spec.ts`: `run:run-counters` at most every 100 ms and only on change; vanished enemies never count; values restored on resume.
    - `tests/unit/components/HudLayer.spec.ts`: `hud-kills` / `hud-gold` show the event values; an unchanged event does not re-render.
    - `RunResultModal.spec.ts`: a "Kills" value from the `run:ended` kills.
    - `ResumeRunModal.spec.ts`: a "Kills" stat from the snapshot.
  - **Then** `src/game/scenes/RunScene.ts`, `src/components/game/HudLayer.tsx`, `RunResultModal.tsx`, `src/components/meta/ResumeRunModal.tsx` and, if the kills need a home between `run:ended` and the result view, `src/composables/useRunSync.ts`.
- [X] T028 [US5] Full-width XP bar with a flash before the level-up cards (contracts/bridge-ui.md "HUD"; FR-030; US5 AS1–AS3).
  - **Tests first**:
    - `HudLayer.spec.ts`: the XP bar spans the top block's full width and shows `Lv.N` inside the bar; `run:levelup-offer` adds the flash class once and removes it after 250 ms (fake timers).
    - `tests/unit/components/LevelUpModal.spec.ts`: the cards are not interactive before `LEVEL_UP_FLASH_MS` and are after it.
  - **Then** `src/components/game/HudLayer.tsx` (layout: XP bar on top, the timer / kills / gold / pause row below, then HP; the old XP row removed; styles with `translateZ(0)`) and `src/components/game/LevelUpModal.tsx`.
- [X] T029 [P] [US5] XP gems in three colours (research R11; contracts/bridge-ui.md "XP gems"; FR-033; US5 AS6).
  - **Test first** in `tests/unit/entities/XpGem.spec.ts` (new, Phaser doubles): `spawn(x, y, 1/3/5)` sets the texture to `xp_gem_green` / `xp_gem_blue` / `xp_gem_gold`; the textures are baked once per scene.
  - **Then** `src/game/entities/XpGem.ts`.

**Checkpoint**: the HUD matches contracts/bridge-ui.md.

---

## Phase 7: User Story 6 — resume a timed run and jump to a time (Priority: P2)

**Goal**: a resume restores the boss fight, the arena and the boss HP. A dev run can jump to any stage time, and a dev panel (jumps, speed ×1/×2/×4, invulnerable) makes a full stage testable on the phone in minutes.

**Independent test**: quickstart.md scenario 11.

- [X] T030 [US6] Resume in any phase and the snapshot enemy cap (research R12; data-model.md "Enemy snapshot and run snapshot"; FR-040, FR-041; US6 AS1–AS3).
  - **Tests first**:
    - `tests/unit/persistence/heartbeatSnapshot.spec.ts`:
      - With more than `SNAPSHOT_MAX_REGULAR_ENEMIES` regular enemies alive (set the max to 5 in the test through a parameter), the nearest 5 are saved and every boss and mini-boss is always saved.
      - With more gems alive than `SNAPSHOT_MAX_GEMS` (set to 3 in the test), 3 gems are saved and their values sum to the XP of all alive gems (research R12).
      - The selection reuses a preallocated buffer.
    - `tests/unit/game/RunSceneCapture.spec.ts` (resume):
      - A snapshot with `phase: { kind: "bossFight", bossIndex: 2, arenaX, arenaY }` and a boss at 40% restores the clock at 600,000 in `bossFight`, the arena at the saved centre, the boss at exactly the saved hp, no regular enemy and no spawning until the boss dies.
      - A playing snapshot at 432,000 continues `scheduledSpawnsBy` from `spawnedRegular`, and the timeline from `firedEventCount` with no event fired twice.
      - `bossIndex` from the snapshot keeps a jumped run's passed bosses passed.
  - **Then** `src/game/util/buildHeartbeatSnapshot.ts`, `src/game/scenes/RunScene.ts` (`hydrateEnemies` and the resume path) and `src/game/systems/StageDirector.ts` (restore entry: clock, `spawnedRegular`, `firedEventCount`).
- [X] T031 [US6] Dev command `cmd:debug-jump-to-time` (research R14; FR-047; US6 AS4–AS5).
  - **Tests first**:
    - `tests/unit/systems/StageDirector.spec.ts`: jumping to 290,000 sets the clock, `spawnedRegular = scheduledSpawnsBy(290_000)` and the cursor past events with `startMs < 290_000`. Nothing fires as a burst, and the boss comes at 300,000.
    - Jumping past 300,000 marks boss 1 passed with `bossesKilled` unchanged; claims and victory use the real count.
    - `RunSceneCapture.spec.ts`: the command exists only in DEV.
  - **Then** `src/game/systems/StageDirector.ts` (`jumpTo`) and `src/game/scenes/RunScene.ts` (the DEV handler and its cleanup).
- [X] T032 [US6] Dev controls panel and the speed toggle (research R14; contracts/bridge-ui.md "Dev controls panel"; FR-047a; US6 AS6).
  - **Tests first**:
    - `tests/unit/data/stageClock.spec.ts`: `nextBossJumpTarget(1, 120_000)` = 290,000 (the next boss is the first boss time > t); at 295,000 null (already in the warning); at 300,000 (boss 1 done) 590,000; at 895,000 null. `minuteJumpTarget(1, 120_000)` = 180,000; near the end it clamps to `L − 1`; at `L − 1` null. `DEBUG_SPEEDS` is `[1, 2, 4]`.
    - `tests/unit/game/RunSceneCapture.spec.ts`:
      - After `cmd:debug-set-speed { speed: 4 }`, one `update(16)` advances the stage clock and the director by 64 ms, while `runElapsedMs` advances by 16 ms and `physics.world.timeScale` is 0.25. A new run starts at ×1.
      - The handler exists only in DEV and is removed in `shutdown`.
    - `tests/unit/components/DevControls.spec.ts`: the buttons send `cmd:debug-jump-to-time` with the rule targets, `cmd:debug-set-speed` cycling 1 → 2 → 4 → 1, and `cmd:debug-invulnerable`; jumps are disabled for `display: "bossFight"` and while paused; the state resets on `run:started`; every `bridge.on` is removed in `onUnmounted`.
  - **Then**:
    - `src/data/stageClock.rules.ts`: `DEBUG_SPEEDS`, `nextBossJumpTarget`, `minuteJumpTarget`.
    - `src/types/events.ts`: `cmd:debug-set-speed`.
    - `src/game/scenes/RunScene.ts`: `debugSpeed` multiplied into `effectiveDelta` (every system that reads it speeds up, including the stage director and the clock), physics/time/tweens `timeScale`; `runElapsedMs` and the heartbeat stay on the real delta. Check that no system steps on the raw `delta`; any that does moves to `effectiveDelta`.
    - `src/components/game/DevControls.tsx` (emotion object styles, collapsed `DEV` button, touch targets ≥ 44 px, `data-testid`s from the contract), mounted in `src/components/game/HudLayer.tsx` inside the existing `import.meta.env.DEV` guard.
- [X] T033 [US6] Rewrite `cypress/e2e/boss-resume.cy.ts` (FR-048; SC-008).
  - Seed a resumable run whose snapshot is in the 10:00 boss fight (`phase.kind = "bossFight"`, `bossIndex: 2`, arena centre, `stageTimeMs: 600_000`, one boss at 40% HP), reload, then resume.
  - Assert:
    - `hud-timer` shows `BOSS 2/3` and stays so for 3 s, with no stage time other than 600000 (paused).
    - The first heartbeat after the resume has `phase.kind === "bossFight"` with the same centre, a boss with the saved hp and no regular enemy.
    - The last `run:stage-clock` is `{ stageTimeMs: 600000, display: "bossFight", bossIndex: 2 }`.
  - Use `cypress/support/storage.ts`'s snapshot builder (T014).

**Checkpoint**: resume and the jump work.

---

## Phase 8: Polish & cross-cutting

- [X] T034 [P] Move the other E2E specs to stage time (FR-048).
  - `cypress/e2e/multi-device.cy.ts`: the claim body `{ kind: "chest", index: 0, stageTimeMs: 300_000 }`. The test's run must be a dev run, or it must jump past 05:00 before claiming; follow how the spec starts its run.
  - `cypress/e2e/hero-leveling.cy.ts` (lines ~148–169):
    - After the run starts, send `cmd:debug-jump-to-time { stageTimeMs: 60_000 }` (E2E runs are dev runs), then surrender.
    - The expected XP is a new constant `HERO_XP_FOR_ONE_MINUTE` in `cypress/support/heroXp.ts`. Cypress cannot resolve the `@/` alias, which is why that file exists (plan review round 2).
    - `tests/unit/data/cypressHeroXp.spec.ts` gets a check that the constant equals `heroXpForRun(60_000, false)`.
    - The spec imports the constant from `../support/heroXp`.
    - The starting XP is set to one below the level that this XP crosses (today: one below level 2).
  - `cypress/e2e/run-loot.cy.ts`: the developer chest is a boss chest spawned at the current stage time before 05:00 (forced gear, R7); every remaining `wave` reference is replaced.
  - Run each spec.
- [X] T035 [P] Update `docs/vision.md` (Governance: a feature that changes a vision decision updates it):
  - Section 3: "waves" → timed stages.
  - Section 4.2: the material budget per minute (the fitted T013 values).
  - Section 4.4:
    - Replace the "Waves" and "Boss waves" bullets with the 15:00 stage, the boss minutes, the arena, the timeline events, hard = 2.5× density + stronger boss, and the enemy cap.
    - "No enemy is skipped: past 500…" becomes the cap-and-skip rule.
    - Rewrite the boss chest gear chance as boss 1/2/3.
  - Section 2 / 4.x mentions of hero XP per wave become per minute.
  - The 014 "New enemy types are feature 015" line becomes feature 016.
- [X] T036 Final gates and the quickstart automated scenarios: `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests && npm run typecheck:cypress`, then `npm run test:e2e:ci` (every spec). Report counts against T001 and any spec that failed, with its output. Nothing new to write unless a gate fails inside this feature's files.

---

## Phase D (user, manual; not implementer tasks)

These are measured by the user on the phone, following quickstart.md "Phase D stress test":
- the shipped `ENEMY_CAP` (FR-028, SC-004)
- `SNAPSHOT_MAX_REGULAR_ENEMIES` (FR-040)
- `SEPARATION_SPACING` (FR-024)
- the spawn numbers (gate decision 2)
- the hard boss multipliers (gate decision 4)

The chosen values become fix tasks (constants only) after the play-test, plus the Arcade-bodies fallback task if 1,000 enemies miss 55 fps.

---

## Dependencies & execution order

- **Phase 1 → Phase 2 → Phase 3** in order.
  - In Phase 2, T004, T006 and T007 can run in parallel after T003. T005 needs T003 and T004.
- **Phase 3** order: T008 → T009 → T010 → T011 → T012 → T013 → T014 → T015 → T016 → T017 → T018 → T019 → T020 → T021. The whole phase is one review unit; its gate is T021.
- **Phases 4–7** each need Phase 3.
  - Phase 4 (T022, T023) and Phase 5 (T024–T026) touch `StageDirector`/`BossDirector` and `EnemyPool`/`XpSystem` respectively, so they can be batched one after another in either order.
  - Phase 6 needs T019/T020. T029 is independent.
  - Phase 7 needs T022 (`firedEventCount`) and T023 (`nextMiniChestIndex`). T032 needs T031 (`jumpTo`) and T027 (`HudLayer` changes).
- **Phase 8** after everything. T034 and T035 can run in parallel; T036 runs last.

## Parallel examples

- Phase 2: T004 `spawnSchedule.rules.ts` ‖ T006 `arena.rules.ts` + `xpGems.rules.ts` ‖ T007 `crowdSeparation.rules.ts`.
- Phase 5/6: T029 (`XpGem.ts`) can share a batch with any Phase 5 task.
- Phase 8: T034 (cypress) ‖ T035 (docs).

Batches go to the implementer one at a time (coordinator workflow); [P] marks tasks that could share a batch.

## Implementation strategy

- **MVP** = Phases 1–3: the timed stage with bosses and server checks. This is the smallest version that removes waves; anything less leaves the game half on waves.
- Then US3 (events) and US4 (crowd), which make the stage feel like Survivor.io; then US5 (HUD) and US6 (resume / jump).
- Phase D tuning comes last, on the phone.

---

## Phase 9: Convergence

- [X] T037 Add a "Spawn crowd" button (`dev-spawn-crowd`, touch target ≥ 44 px) to the DEV panel in `src/components/game/DevControls.tsx` that sends `cmd:debug-spawn-crowd { count: ENEMY_CAP }`, list it in contracts/bridge-ui.md "Dev controls panel", and cover it in `DevControls.spec.ts`, so the quickstart "Phase D stress test" step 2 can run on the phone, per US4 Independent Test / FR-028 (partial)

---

## Phase 10: Play-test fixes (Phase D, user on the phone, 2026-10-29)

Play-test results: 1,500 enemies hold 60 fps on the phone, so the user raised `ENEMY_CAP` to 3,000 for the next play-test (FR-028, SC-004; done with T038–T040). Every dev panel button works (FR-047a).

- [X] T038 [US4] Enemies must not overlap the hero (FR-024, FR-025). In play-test a surrounding crowd pushes the front enemies into the hero's body: the separation push (crowd behind) is added on top of the chase in `composeEnemyVelocity`, and the hero is not part of the separation pass. Keep the hero as an immovable body: no enemy's centre may come closer to the hero than `PLAYER_BODY_RADIUS + enemy.crowdRadius` (times a named constant if needed), however dense the crowd; the crowd may still pack tightly around that ring (FR-025, SC-006). Keep it allocation-free and bounded (FR-027). Test first: a pure-rule test (e.g. 200 grunts converging on a still hero for 5 s in the crowd simulation) asserting the minimum hero–enemy distance stays ≥ that ring, and that attackers still reach `STOP_DISTANCE` and deal touch damage.
  - User decision (2026-10-29, play-test): damage by distance. An attacker in the attack state deals its touch and axe damage without body overlap, and a hero walking into enemies is still hit on contact, as before. Both paths share the same touch window, hurt cooldown and per-swing flag (`RunScene.onEnemyContact`). The hero and enemy physics bodies are centred on their sprites.
- [X] T039 Lobby on mobile: the Start Battle button must stay fully visible and easy to tap (≥ 44 px, not pushed off or under the screen edge) on a 375×667 and a 390×844 viewport, now that `StageCard` is taller (T020's 15:00 pill and Best time). Fix the layout in `src/components/meta/StageCard.tsx` / `StageCarousel.tsx` / `HomeView.tsx` (shrink or tighten the card, or let the content area scroll while Start Battle stays reachable). Test: a component test or a Cypress viewport check that the Start Battle button is inside the viewport.
- [X] T040 Stage carousel dots: show only 3 dots, a window around the current stage (previous, current, next; at the first and last stage the window stays 3 dots and shifts in), instead of one dot per stage (50). Tapping a dot still goes to that stage, and a locked stage's dot keeps its locked look. File `src/components/meta/StageCarousel.tsx`. Test first in the StageCarousel spec: 3 dots at stage 1, at a middle stage and at stage 50, the active one is the current stage, and a tap scrolls to its stage.

---

## Phase 11: Play-test fixes, round 2 (packed crowd frame drop, 2026-10-29)

Play-test: 3,000 enemies run fine while spread out, but when they surround the hero the frame rate drops a lot on desktop and on the phone. A scratch measurement of `computeSeparation` alone (3,000 enemies, desktop Node) gave 0.25 ms/frame spread over a 3,000 px radius and 6.66 ms/frame packed in a 300 px radius: the neighbour scan grows with density, against FR-027. `ENEMY_CAP` stays 3,000.

- [X] T041 [US4] DEV timing readout (FR-027, SC-004): add per-system frame timings to the existing DEV STATS panel (`PerformanceOverlay`): crowd separation (the `EnemyPool` pass), the enemy update loop, the Arcade physics step if it can be measured, and the total frame time, each as a short rolling average in ms, plus the count of alive enemies and of holding enemies (T043). DEV only, no per-frame allocation, updates the panel at most a few times per second through the bridge. Test: the readout's values arrive and the panel shows them; nothing is measured or emitted outside DEV.
- [X] T042 [US4] Bounded separation cost (FR-027). In `computeSeparation` each enemy considers at most `SEPARATION_MAX_NEIGHBOURS` (new named constant in `crowd.config.ts`, start at 10) neighbours inside its personal space, then stops scanning. Keep the results stable (no visible flicker from the cap): scan the enemy's own cell first. Test first: a pure-rule benchmark-style test that a packed 3,000 crowd (300 px disc) costs no more than about 2× a spread one (measure the pair checks with a counter, not wall time), and the existing SC-005 / SC-006 / hero keep-out tests still pass.
- [X] T043 [US4] Blocked enemies hold their place (FR-027a). Using the neighbours already found in the separation pass, mark an enemy as holding when a neighbour is closer to the hero than it, inside its personal space, and within a forward cone (named constant, start ~±45°) of its heading to the hero. A holding enemy does not chase (its chase velocity is 0); it keeps the separation push, attack state, knockback, freeze and charge behaviour. Bosses and charging rush enemies never hold. Output the hold flag in a typed array in `CrowdBuffers` (allocated once). Test first: (a) in the crowd simulation, 3,000 (or a scaled-down 600) grunts converging on a still hero settle: after the settle time most enemies hold and the mean speed of the crowd falls near 0, instead of every enemy pushing; (b) when the inner ring is removed (enemies die), the next ones walk on and fill the ring; (c) attackers still reach the attack state and deal damage by distance; (d) the hero keep-out ring still holds.
  - User decision (2026-10-29, after two failed review rounds): the hold rule ships switched off (`HOLD_ENABLED = false` in `crowd.config.ts`). With it on, back rows froze after the hero walked away and stopped. T041 and T042 stay on. The hold tests run with the rule forced on.
