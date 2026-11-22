# Implementation Plan: One clock

**Branch**: `039-one-clock` | **Date**: 2026-11-21 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/039-one-clock/spec.md`

## Summary

Make the run use one clock, in the cheap form the user agreed to (decision #2, no fixed-step loop):

1. **Frame time.** Phaser hands scenes the raw frame time (`smoothStep: false`, no `target: 120`). RunScene caps it
   at 100 ms (`src/data/runClock.rules.ts`).
2. **Physics.** RunScene steps Arcade physics itself (config `customUpdate: true`, `fixedStep: false`) at the same
   point in the frame, on the same game-time delta as the systems, in equal slices of at most 20 ms (one slice for any
   frame from 50 to 144 fps).
3. **Void Blink.** With physics on game time, the Blink's per-frame velocity multiply goes. Enemies, bosses,
   projectiles and knockback slow at 0.2× and stop being slowed when the Blink ends.
4. **Tweens and sprite animations.** They run at `debugSpeed × Blink scale`, so the Mage's swing, glow and aura slow
   with the slash, and enemy walk and swing clips (which time the axe hits) slow with the enemies.
5. **Scenery.** It is stepped on raw time while the hero dies.
6. **Dev overlay and docs.** The overlay and the comments show the real frame time and the real cap. The inventory gets
   "Changed by 039" notes and the 039 entry.

## Technical Context

**Language/Version**: TypeScript 5 (strict), Vue 3 TSX, Phaser 4.0.0

**Primary Dependencies**: Phaser 4.0.0 (Arcade physics, TimeStep, TweenManager); no new dependency

**Storage**: N/A (no save or server change)

**Testing**: Vitest (`tests/unit/**`), Cypress E2E (existing run specs as regression)

**Target Platform**: Browser (desktop 60/120/144 Hz, iPhone)

**Project Type**: Web game (Vue lobby + Phaser run) with an independent NestJS server (untouched)

**Performance Goals**: no fps drop in a crowded stage on the reference iPhone (SC-006). Physics cost per frame is no
higher than today's fixed loop: one step per frame at 50–144 fps. 120 Hz screens go from 60 to 120 steps per second,
which US3 intends; the peak per frame is unchanged.

**Constraints**: hot paths allocation-free (constitution V); stage clock within 0.2 s of real time over 10 s on 60 Hz
(SC-001)

**Scale/Scope**: about 8 source files (`PhaserBridge.ts`, `RunScene.ts`, `VoidBlink.ts`, `SpecialSkillSystem.ts`,
`DevTimings.ts`, `EnemyBoltSystem.ts` comment, new `src/data/runClock.rules.ts`), their tests, and 5 inventory files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Status |
|---|---|---|
| I. Bridge-only boundary | No bridge event changes; all inside Phaser. | Pass |
| II. Server-owned state | No player state touched. | Pass |
| III. Test-first | Each task starts with failing tests: pure rules, scene stepping probes, the Blink regression (02 #3, #4), the dying scenery. Tests that encode the old timing (0.2ⁿ, the unslowed boss) are updated in the same task, with the reason. | Pass |
| IV. Strict TS & style | Plain TS, no `any`; Phaser types for the world calls. | Pass |
| V. Mobile-first performance | The slice loop allocates nothing (a scratch object). At 60 Hz it is one step per frame, as today (20 ms slice limit, research R2). Systems still run once per frame. | Pass |
| VI. Simplicity | One new pure file of 3 helpers and 2 constants; the scene clock and heartbeat are left as they are (R4); dead Blink loops and the `WORLD_STEP` listener are removed. | Pass |
| VII / VIII | Not touched. | Pass |
| IX. Portable run logic | Frame-time rules are pure in `src/data/`; randomness unchanged (no draw order touched). | Pass |

Post-design re-check: unchanged, pass.

## Project Structure

### Documentation (this feature)

```text
specs/039-one-clock/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R9
├── data-model.md        # clocks and frame values
├── quickstart.md        # validation scenarios
├── contracts/
│   └── run-clock.md     # runClock.rules API + RunScene frame contract
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── data/runClock.rules.ts                 # NEW: FRAME_TIME_CAP_MS, PHYSICS_SLICE_MAX_MS, capFrameTime, physicsSlices
├── game/PhaserBridge.ts                   # fps: smoothStep false, no target
├── game/scenes/RunScene.ts                # cap, manual physics step, tweens scale, dying scenery, comments
├── game/systems/SpecialSkillSystem.ts     # onTimeScaleChange callback
├── game/systems/skills/VoidBlink.ts       # remove velocity multiply loops, doc
├── game/systems/DevTimings.ts             # physics span = manual step, comments
└── game/systems/EnemyBoltSystem.ts        # comment only
tests/unit/
├── data/runClock.rules.spec.ts            # NEW
├── data/runClockCrossRate.spec.ts         # NEW (SC-002 pure simulation)
├── game/runSceneClock.spec.ts             # NEW scene probes (stepping, scales, dying scenery)
├── systems/skills/VoidBlink.spec.ts       # updated
└── systems/SpecialSkillSystem.spec.ts     # updated
docs/unity-rewrite/inventory/              # 01, 02, 05, 10 "Changed by 039" notes; 12 entry
```

**Structure Decision**: Single web project; the change stays in `src/game/` with one pure helper in `src/data/`. The
server is not touched.

## Implementation notes

- **Order in the main frame** (FR-007): compute `frameMs = capFrameTime(delta)`, `simDelta`, `effectiveDelta`; step
  physics on `effectiveDelta`; then everything as in 01 behaviour 34. `runElapsedMs`, HUD throttles, damage numbers and
  dev timings use `frameMs` where they used `delta`. The dying and victory frames get `frameMs` too.
- **Physics stepping helper**: a private `stepPhysics(time, gameDeltaMs)` in RunScene. It skips when the world is
  paused or the delta is 0. It calls `world.update(time, slice)` once and `world.step(slice / 1000)` for the rest. It
  stays a scene method because only the scene owns the world; the slice maths is pure.
- **Where `customUpdate` and `fixedStep` are set**: in the game config in `PhaserBridge.ts`, so they hold from the
  first frame and don't depend on the order inside `create()`. A paused world (`endRun`) is respected: `world.update`
  returns early when paused, and since `world.step` doesn't check for a pause, the helper checks `world.isPaused`
  itself.
- **Blink scale to tweens**: `SpecialSkillSystem` gets a separate optional constructor parameter
  `onTimeScaleChange?: (scale) => void`, not a field of the shared `SkillCallbacks`. It is called only when the Blink's
  time scale actually changes. RunScene stores the value in `blinkScale` (reset to 1 in `create()` before
  `applyDebugSpeed(1)`, because the skill system is built later). `applyClockScales()` sets
  `tweens.timeScale = debugSpeed * blinkScale` and `time.timeScale = debugSpeed`, with `?.` guards for shutdown.
- **VoidBlink**: delete the two loops. If `enemies`/`projectiles` then have no other use in the class, remove them from
  the constructor and from `SpecialSkillSystem`'s call (and from the tests).
- **No new tunnelling**: a slice is at most 20 ms of game time (today 16.67 ms). A 900 px/s projectile moves 18 px per
  slice against bodies at least 24 px wide. Arrow narrow-phase checks still run per overlap callback, i.e. per slice.
- **Death phase length**: `endRun` sets `dyingRemainingMs = Math.max(player.playDied(), DEATH_SCREEN_DELAY_MS)`
  when the clip is longer than 0 (R5).
- **Docs**: add "Changed by 039" notes to 01 O2, O3 and behaviours 32–36 and F2, F3; to 10 #2, #3; to 02 #3, #4; to
  05 #2, #3. Turn the draft 039 entry in `12-changes-since-inventory.md` into the final one. Update architecture 4.1's
  sentence "the browser game's 120-frame clamp is gone" only if it reads as a present-day browser claim.

## Planner defaults (reported at the gate)

1. **Scene clock unchanged** (R4): the scene clock keeps the dev speed only (heartbeat, bow release, hit flash, 150 ms
   re-show). Only the Mage has the Blink, and nothing of the Mage's on that clock needs to slow.
2. **All scene tweens follow game time** (R4), not only the hero's: chest and drop pops, the boss entry, the arena wall
   fade and the Cleave swing slow with the Blink too.
3. **The death phase lasts until the result screen** (R5): it runs for 1.5 s (`DEATH_SCREEN_DELAY_MS`) instead of the
   500 ms Died clip, so the scenery keeps moving until the result screen. The hero holds the fallen pose and the enemies
   stay frozen, as today.
4. **Animations after a hitch** (R1): after a hitch over 100 ms, tweens and sprite clips catch up the full real time
   while the game drops what is over 100 ms. With `smoothStep: false` Phaser applies no lag limit of its own; a hidden
   tab stops the loop (corrected in Phase C review).
5. **Physics slices only** (R2): movement and hit checks are sliced (at most 20 ms each, so a 60 Hz frame is one step);
   the other systems still tick once per frame on the same total time.
6. **The overlay's frame time** shows the real, uncapped frame time, so hitches show in full.
7. **The dev speed now also reaches enemy sprite animations** (it did not before), as part of "everything speeds up
   together".

## Complexity Tracking

No violations.
