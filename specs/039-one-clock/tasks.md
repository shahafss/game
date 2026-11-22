---

description: "Tasks for feature 039: one clock"
---

# Tasks: One clock

**Input**: Design documents from `specs/039-one-clock/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R9), data-model.md, contracts/run-clock.md, quickstart.md

**Tests**: Required (constitution III, test-first). Each task writes its failing tests first. A test that encodes the
old timing (research R8: the 0.2ⁿ projectile slowdown, the unslowed boss, Arcade's inverse `timeScale`, the
`WORLD_STEP` timing) is updated in the task that changes the behaviour, with the reason in a comment.

**Organization**: Phase 2 = the pure clock rules (every story uses them). Phase 3 = US1 (P1, full speed on every
screen). Phase 4 = US3 (P2, physics on the same step); it comes before US2 because the Blink fix (US2) is built on
physics running on game time. Phase 5 = US2 (P1, Void Blink). Phase 6 = US4 (P3, scenery while dying). Phase 7 = docs
and verification.

**Shared files run in order**:
- `src/game/scenes/RunScene.ts` is edited by T003, T005, T007, T008.
- `tests/unit/game/RunSceneCapture.spec.ts` (the `createSpeedProbe` update-level tests, from `:976`; world stub at `:1016`) is edited by T003,
  T005, T007.
- `tests/unit/game/runSceneClock.spec.ts` (new) is edited by T005, T007.
- `tests/unit/game/runSceneDeath.spec.ts` is edited by T003, T008.
- `src/game/PhaserBridge.ts` and `tests/unit/game/PhaserBridgeBoot.spec.ts` are edited by T002 only.
- `src/game/systems/DevTimings.ts` is edited by T005 only.
- `src/game/systems/skills/VoidBlink.ts` and `src/game/systems/SpecialSkillSystem.ts` (and their specs) are edited by
  T007 only.

**Scene tests**:
- `RunScene.create()` cannot run in a unit test (`tests/unit/game/runSceneObstacles.spec.ts:240-245`). An order inside
  `create()` is pinned on the source text, like the existing order test at `runSceneObstacles.spec.ts:240`.
- `update()` can run on a probe: `createSpeedProbe()` in `tests/unit/game/RunSceneCapture.spec.ts` (from `:976`) calls
  `scene.update(0, 16)` and checks the delta each system receives. Frame behaviour is tested there as behaviour, not as
  source text. Single methods (`stepPhysics`, `applyClockScales`, `updateDying`) are tested on small prototype probes.

**Every task**: run commands with a timeout and never start watch-mode or dev-server commands. A task is done when
`npm run lint && npm run build && npm test` passes. No task touches `server/`. T001 adds a file under `src/data/`, which
the server copies through `server/scripts/sync-shared.mjs`, so T001 also runs `npm run verify:server`.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

None: no new dependency or configuration.

---

## Phase 2: Foundational (blocks every story)

- [X] T001 Create `src/data/runClock.rules.ts` per `contracts/run-clock.md`. It has no Phaser import and holds:
  - `FRAME_TIME_CAP_MS = 100`;
  - `PHYSICS_SLICE_MAX_MS = 20`, with a comment: the longest physics step; 20 ms rather than 16.67 so a 60 Hz frame of
    16–17 ms stays one step (research R2);
  - `capFrameTime(rawMs)`: "a negative or NaN raw value gives 0; values above the cap give the cap";
  - `physicsSlices(gameDeltaMs, out)`: returns `count = ceil(gameDeltaMs / PHYSICS_SLICE_MAX_MS)` (0 when
    gameDeltaMs ≤ 0 or NaN) and `sliceMs = gameDeltaMs / count`, written into the caller's `out` (no allocation).

  Tests first in `tests/unit/data/runClock.rules.spec.ts`:
  - the cap at −5, NaN, 0, 8.333, 99.9, 100 and 250 ms;
  - expected slice counts: 0 → 0; 3.3, 8.333, 16, 16.667, 17 and 20 → 1; 20.1 and 33.4 → 2; 100 → 5; 400 → 20;
  - for each: `sliceMs ≤ PHYSICS_SLICE_MAX_MS`, and `count × sliceMs` equals the input within 1e-9;
  - `out` is returned as the same object.

  Also run `npm run verify:server`.

---

## Phase 3: User Story 1 — Full speed on every screen (Priority: P1)

**Goal**: no half-speed stretch on 60 Hz screens; each frame advances the run by the real frame time, capped at 100 ms
(FR-001–FR-004).

**Independent test**: the config and cap tests below; manually, quickstart step 1.

- [X] T002 [P] [US1] In `src/game/PhaserBridge.ts` (research R1, R2):
  - set `fps: { smoothStep: false, forceSetTimeOut: false }` and remove `target: 120`;
  - set `physics.arcade` to `{ debug: false, gravity: { x: 0, y: 0 }, fixedStep: false, customUpdate: true }`, so
    Arcade steps only when RunScene calls it (`ArcadePhysics.js:140`) and one call is one step of the given time;
  - add comments: `smoothStep: false` hands scenes the raw frame time with no 120-frame clamp or smoothing, RunScene
    caps it, and RunScene steps the physics world itself.

  Tests first: in `tests/unit/game/PhaserBridgeBoot.spec.ts`, have the recording `Game` mock keep its config, and
  assert `fps.smoothStep === false`, that `fps.target` is absent, and `physics.arcade.fixedStep === false` and
  `customUpdate === true`.
- [X] T003 [US1] In `src/game/scenes/RunScene.ts` `update(time, delta)`:
  - push the raw `delta` to the dev `frame` timing first (the overlay shows the real frame time, including hitches,
    10 #3);
  - then compute `const frameMs = capFrameTime(delta)`;
  - use `frameMs` for everything else the method and the dying and victory frames used `delta` for: `runElapsedMs`,
    `simDelta = frameMs × debugSpeed`, damage numbers, HUD and heal throttles, run counters, combat stats, dev timings
    tick and dev combat, `updateDying(frameMs)`, `updateVictoryCollect(frameMs)`;
  - update the frame-loop doc comment, and fix the bolt comment in `update` ("the frame time, capped at 100 ms
    (`FRAME_TIME_CAP_MS`)", 10 #3).

  Tests first, as behaviour in `tests/unit/game/RunSceneCapture.spec.ts` with `createSpeedProbe`:
  - `update(0, 250)` hands 100 to the systems on the frame time and 100 × speed to those on the run time;
  - `update(0, 16)` hands 16 unchanged;
  - the victory-collect frame gets 100 from a 250 ms frame.

  Existing tests that encode an uncapped frame (update them in this task, with the reason "039 FR-002: one frame
  advances at most 100 ms"): `tests/unit/game/runSceneDeath.spec.ts:474-478` ("a long frame ends the phase at once",
  `update(0, 2000)`). Grep `tests/unit/game/` for any other `update` call above 100 ms, and change a test only if it
  fails because of the cap (`:588`, `update(0, 1000)` after shutdown, does not).
- [X] T004 [P] [US1] Comment fix only (FR-004, 10 #3): in `src/game/systems/EnemyBoltSystem.ts:7-10`, say "the frame
  time, capped at 100 ms (`FRAME_TIME_CAP_MS`)". No test.

**Checkpoint**: on a 60 Hz screen the run keeps real-time speed.

---

## Phase 4: User Story 3 — Movement, hits and the rest advance together (Priority: P2)

**Goal**: physics steps in the scene frame on the same game-time delta as the systems, in equal slices of at most 20 ms,
at today's place in the order (FR-005–FR-008).

**Independent test**: the stepping probes and the cross-rate simulation below.

- [X] T005 [US3] In `src/game/scenes/RunScene.ts` (research R2, R6, R7; contract steps 3–5, 7):
  - Add `private stepPhysics(time: number, gameDeltaMs: number): void`. It is a no-op when `this.physics.world.isPaused`
    or the slice count is 0. Otherwise it calls `world.update(time, sliceMs)` once and `world.step(sliceMs / 1000)`
    `count − 1` times, using a scratch `PhysicsSlices` field (no allocation).
  - Call it in the main frame right after `effectiveDelta` is computed and before `player.move` (pass
    `effectiveDelta`), and at the start of `updateVictoryCollect` (pass the frame time). `updateDying` does not step.
  - Remove `physics.world.timeScale = 1 / speed` from `applyDebugSpeed` and fix its doc comment.
  - Dev timings: time the `stepPhysics` call (`performance.now()` before and after, under `import.meta.env.DEV`) into
    `DevTimings.physics`. In `src/game/systems/DevTimings.ts`, replace `markFrameStart`/`recordPhysicsStepEnd` with
    one `recordPhysics(ms)`, and fix the `physics` and `frame` comments (the `frame` average is the real frame time
    over 30 frames). Remove the `WORLD_STEP` and `PRE_UPDATE` listeners from `wireDevTimings`.

  Tests first:
  - `tests/unit/game/runSceneClock.spec.ts`, with a stubbed world (`update`, `step`, `isPaused`):
    - `stepPhysics(t, 16.7)` → one `update(t, 16.7)` and no `step`;
    - `stepPhysics(t, 50)` → one `update(t, 50 / 3)` and two `step(50 / 3 / 1000)`;
    - `0`, or a paused world → no call.
  - `RunSceneCapture.spec.ts` `createSpeedProbe` (add `update`/`step`/`isPaused` to its world stub at `:1016`):
    - `update(0, 16)` at ×4 dev speed → the world gets `update(_, 16)` + `step(16 / 1000)` × 3 (64 ms in 16 ms slices);
    - at ×1 with a Blink scale of 0.2 → `update(_, 3.2)`;
    - the world steps before the hero moves (record call order);
    - the dying frame makes no world call;
    - a victory begun inside the step (an overlap callback calls `handleVictory`) causes no death and no throw in that
      frame (research R2, "One order change").

    Replace the two assertions on `physics.world.timeScale` (`:1038` expects 0.25, `:1055` expects 1) with assertions
    on the stepped time, with the reason "039: physics steps on game time; Arcade's inverse timeScale is no longer
    used".
  - `tests/unit/systems/DevTimings.spec.ts`: update for `recordPhysics`.
  - Any other RunScene probe that now reaches `stepPhysics` gets the world stubs.
- [X] T006 [P] [US3] Cross-rate simulation in `tests/unit/data/runClockCrossRate.spec.ts`, pure and with no Phaser.
  Drive a frame loop at 30, 60, 120 and 144 fps, and at a 10 fps frame time (100 ms cap), through `capFrameTime` and
  `physicsSlices`, with point bodies integrated per slice:
  - (a) every slice is ≤ 20 ms, and the summed slice time equals the summed frame time (no time lost or added, the
    FR-005 invariant);
  - (b) a projectile at 900 px/s crossing a 24 px-wide body at random offsets (seeded with `createRng` from
    `src/data/rng.ts`) is detected by a per-slice overlap check in 100% of crossings at every rate.

  The "same kills at every rate" part of SC-002 is checked by hand (quickstart step 6).

**Checkpoint**: physics and systems share one step on every screen; dev speed still speeds up everything.

---

## Phase 5: User Story 2 — Void Blink slows everything, only while it lasts (Priority: P1)

**Goal**: the 0.2 Blink scale reaches all game-time movement, bosses included, through the physics delta. Nothing
keeps a changed velocity; every scene tween slows with the world (FR-009–FR-012). Depends on T005.

**Independent test**: the VoidBlink and SpecialSkillSystem regressions and the clock-scale probe below; manually,
quickstart step 2.

- [X] T007 [US2] (research R3, R4; contract "SpecialSkillSystem / VoidBlink" and step 7)
  - `src/game/systems/skills/VoidBlink.ts`:
    - delete the enemy and projectile velocity loops in `update`;
    - remove the `enemies`/`projectiles` constructor parameters and fields if nothing else uses them;
    - rewrite the class doc: "Time is slowed by one time scale on the run's game time; physics and every system move
      on it; no velocity is changed".
  - `src/game/systems/SpecialSkillSystem.ts`:
    - add a separate optional last constructor parameter `onTimeScaleChange?: (scale: number) => void`. Do not add it
      to the shared `SkillCallbacks` in `skillHits.ts`, which `ActiveSkillSystem` and `SkillHits` also use.
    - the Blink's `setTimeScale` hook calls it only when the value actually changes; `tearDownBlink()` calls
      `setTimeScale(1)` on every `clear()`, even with no Blink open.
    - drop the removed VoidBlink arguments.
  - `src/game/scenes/RunScene.ts`:
    - add a field `private blinkScale = 1`, reset to 1 in `create()` before `applyDebugSpeed(1)` (`:477`; the skill
      system is built only at `:654`);
    - add `private applyClockScales(): void`, which sets `this.tweens.timeScale = this.debugSpeed * this.blinkScale`,
      `this.anims.globalTimeScale = this.debugSpeed * this.blinkScale` (enemy walk and attack clips, which time the
      axe window, research R4) and `this.time.timeScale = this.debugSpeed`. It reads nothing from `specialSkills`. Guard `this.tweens` and
      `this.time` with `?.`, as `shutdown()` does for `this.physics?.world?` (`:2269`), because the callback also
      fires from `clear()` during shutdown;
    - call it from `applyDebugSpeed` (replacing the two direct sets);
    - pass `(scale) => { this.blinkScale = scale; this.applyClockScales() }` to `SpecialSkillSystem`;
    - in `update()`, compute `effectiveDelta = simDelta * this.blinkScale` (one source for the Blink scale).

  Tests first:
  - `tests/unit/systems/skills/VoidBlink.spec.ts`: replace the velocity-scaling cases with regressions for 02 #3: no
    enemy or projectile body velocity changes during aiming frames, and a projectile's velocity after the Blink equals
    its fire velocity. The reason goes in a comment.
  - `tests/unit/systems/SpecialSkillSystem.spec.ts`:
    - `onTimeScaleChange` is called once with 0.2 at the Blink start, and once with 1 at the blink, the auto-blink, or
      `clear()` while aiming;
    - `clear()` with no Blink open does not call it.
  - `tests/unit/game/runSceneClock.spec.ts`:
    - an `applyClockScales` probe: debugSpeed 2 and blinkScale 0.2 give tweens 0.4, `anims.globalTimeScale` 0.4 and
      clock 2;
    - `applyDebugSpeed(1)` on a probe with no `specialSkills` does not throw (cold boot, C1);
    - the callback on a probe without `tweens`/`time` does not throw (shutdown).
  - `RunSceneCapture.spec.ts` `createSpeedProbe`: with a Blink scale of 0.2, the frame's `effectiveDelta` reaches the
    world step, the bosses' director and the enemies alike. Bosses are physics bodies with full velocity
    (`Boss.ts:159`), so they move at 0.2× (02 #4). Update the probe's `tweens.timeScale` expectations to
    `debugSpeed × blinkScale`.

**Checkpoint**: during the Blink every body crawls; after it, all move at their normal speed.

---

## Phase 6: User Story 4 — Scenery keeps living while the hero dies (Priority: P3)

**Goal**: the stage look keeps moving on real time until the result screen (FR-013).

**Independent test**: the dying-frame probes below; manually, quickstart step 3.

- [X] T008 [US4] (research R5) Tests first in `tests/unit/game/runSceneDeath.spec.ts`:
  - (a) a dying-frame probe calls `updateDying(16)`; `stageLook.update` is called with 16, with no physics step and no
    enemy update;
  - (b) a death with a 500 ms Died clip sets the dying time to `DEATH_SCREEN_DELAY_MS` (1500); the scene pauses only
    after 1500 ms of dying frames, and `stageLook.update` runs on each of them;
  - (c) a death with no clip (0) still pauses at once.

  Update the existing death tests that pin the dying time to the clip length, with the reason "039 FR-013: the scenery
  moves until the result screen".

  Then, in `src/game/scenes/RunScene.ts`:
  - in `updateDying`, add `this.stageLook?.update(delta)` next to the effects;
  - in `endRun`, set `this.dyingRemainingMs = Math.max(clipMs, DEATH_SCREEN_DELAY_MS)` when
    `clipMs = this.player.playDied()` is above 0;
  - update both doc comments: the hero holds the end pose and the enemies stay frozen.

---

## Phase 7: Polish & cross-cutting

- [X] T009 Docs (FR-014):
  - Add "**Changed by 039:** …" notes, in the style of the 038 notes, in:
    - `docs/unity-rewrite/inventory/01-run-loop.md`: behaviours 32–36, F2, F3, O2, O3;
    - `02-hero-combat.md`: #3, #4;
    - `05-stages-visuals.md`: #2, #3;
    - `10-performance-limits.md`: #2, #3.
  - Make the 039 entry in `12-changes-since-inventory.md` final:
    - drop "(draft, spec stage)";
    - state the 20 ms physics step and the 1.5 s death phase;
    - list the planner defaults from `plan.md` (all seven);
    - add "Rules pack: unchanged (`runClock.rules.ts` holds frame-time helpers, not server rules)".
  - In `docs/unity-rewrite/architecture.md` section 4.1, check the sentence about "the browser game's 120-frame clamp";
    if it reads as a present-day claim about the browser game, add "(removed in the browser game by 039)".
  - Fix code comments that still describe the old clocks: grep `src/` for `fps.target`, `120 fps`,
    `physics.world.timeScale`, `velocity scaling`, `0.2x` and `fixed 60`.
- [X] T010 Verification:
  - `npm run lint && npm run build && npm test`, `npm run typecheck:tests`, and `npm run verify:server` (because of
    T001);
  - the full E2E suite `npm run test:e2e:ci`, with the server set up per README#e2e-tests (this change alters every
    run's frame time).

  Report counts. Known flakes count as expected, and you warn about them without investigating: GoldenWard.spec.ts
  timeouts under load, `accounts.cy.ts` "verification email" under full-suite load, and the run-loot scroll-height
  flake.
- [ ] T011 Manual check by the user (quickstart steps 1–6, iPhone included). Not done by an agent.

---

## Dependencies

- T001 → everything.
- US1: T002 [P], T003, T004 [P].
- US3: T005 after T003 (same files); T006 [P] after T001.
- US2: T007 after T005.
- US4: T008 after T007 (same file).
- T009 after T008; T010 after all; T011 last.

## Parallel examples

- After T001: T002, T004 and T006 together.

## Implementation strategy

MVP = T001–T003: no more half speed on 60 Hz, the bug every player meets. Then T005 and T007 together fix the Blink;
T008 is polish. Suggested batches: (a) T001–T004 Sonnet; (b) T005–T006 Opus xhigh (physics stepping); (c) T007 Opus
xhigh (Blink and scales, logic that must match game time); (d) T008–T009 Sonnet; T010 coordinator.
