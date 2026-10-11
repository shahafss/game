# Implementation Plan: Re-baseline and Bug-Fix Pass

**Branch**: `001-rebaseline-bugfixes` | **Date**: 2026-10-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-rebaseline-bugfixes/spec.md`

## Summary

Make the project's safety net trustworthy and fix four gameplay bugs. Lint goes green. The E2E
happy path becomes passable through two game-side hooks: heartbeat saves are announced on the
bridge (`run:heartbeat`), and a dev-only `cmd:debug-grant-xp` drives a real level-up.
Restart carries the run's weapon through a pure `buildRestartRunData` helper. The special-skill
cooldown moves into the game, in a pure `SkillCooldown` class driven by the scene's update loop
and mirrored to the HUD via `run:special-cooldown`. The Mage's Void Blink holds the cooldown at full until the blink fires. Targeting is capped at 3 s of play time, after which the Mage auto-blinks to a random on-screen spot at least 200 px away, chosen by a pure `pickAutoBlinkTarget` helper (FR-020, added 2026-10-11), and a dev-only `cmd:debug-emit-cooldown` lets E2E tests read the cooldown state across pauses. The Blacksmith grant buttons and the HUD
DEV STATS panel render only in dev builds. Stat-boost skill cards are rebalanced to the FR-016
table. See [research.md](research.md) for each decision.

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), TSX via `@vitejs/plugin-vue-jsx`

**Primary Dependencies**: Vue 3.5, Phaser 4.0 (Arcade, WebGL), `@emotion/css`, Vite 8. No new dependencies.

**Storage**: Capacitor Preferences with a `localStorage` fallback. On the web the key is `CapacitorStorage.gem-survivor.save.v1` (research R7b). The save schema is unchanged.

**Testing**: Vitest 4 + happy-dom + `@vue/test-utils` (`tests/unit/**/*.spec.ts`, Phaser aliased to a mock); Cypress 15 (`cypress/e2e/*.cy.ts`, 390×844).

**Target Platform**: Mobile-first web (portrait); later Capacitor iOS/Android.

**Project Type**: Single-page game client (Vue lobby + Phaser gameplay), no backend.

**Performance Goals**: No new per-frame allocations. The cooldown event is throttled to ≤10 Hz, matching the existing HP emit cadence.

**Constraints**: Bridge-only boundary (Principle I); offline; production bundle must not contain debug UI or the debug command.

**Scale/Scope**: 10 source files (incl. `PauseOverlay.tsx` test id), `ARCHITECTURE.md`; 7 new and 3 changed unit-test files (incl. the shared `tests/__mocks__/phaser.ts`); 4 Cypress files changed and 4 new (`support/storage.ts`, `support/bridge.ts`, `e2e/restart-weapon.cy.ts`, `e2e/special-cooldown.cy.ts`). FR-020 amendment: +1 source util (`pickAutoBlinkTarget.ts`), +1 unit spec, changes to `SpecialSkillSystem.ts`, its spec and `special-cooldown.cy.ts`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: still passing. Re-checked for the FR-020 amendment (2026-10-11): still passing.*

| Principle | Status | How this plan complies |
| --- | --- | --- |
| I. Bridge-Only Boundary | Pass (debt reduced) | New behaviour crosses the seam only through `BridgeEventMap` events (`run:heartbeat`, `run:special-cooldown`, `cmd:debug-grant-xp`, `cmd:debug-emit-cooldown`). `SpecialSkillSystem` stops importing `useGameState`. No new cross-imports. `RunScene`'s existing `useGameState` import remains (see Complexity Tracking). |
| II. State Ownership & Save Integrity | Pass | `SaveFileV1`/`MidRunSnapshot` unchanged. The cooldown is ephemeral run state owned by Phaser and not persisted. Rebalanced cards re-apply from card keys, so old saves load (FR-018), with a regression test. |
| III. Test-First | Pass | Each behaviour change has a failing test first. Unit: `SkillCooldown.spec`, `buildRestartRunData.spec`, `LevelUpDirector.spec` (grantXp, resume with new values, old-value assertions updated with the reason), `skillsCatalog.spec`, `SpecialSkillSystem.spec`, `HudLayer.spec`, `EnhancementView.spec`. Seam (Cypress): `restart-weapon.cy.ts` (FR-009 regression), `special-cooldown.cy.ts` (FR-010, FR-011 via the debug hook, FR-013), the rewritten happy path. FR-020: `pickAutoBlinkTarget.spec` (geometry, hero outside the rectangle, fallbacks), new `SpecialSkillSystem.spec` time-limit cases ((b), (d) and (f) fail first; (a), (c) and (e) are lock tests; existing case (e) shortened below the limit, with the reason stated), and two Mage cases in `special-cooldown.cy.ts` (auto-blink; pause freezes the window). The flaky `persistence.spec` is fixed first, without weakening it. Verification gate: `npm run lint && npm run build && npm test`, plus `npx tsc -p cypress/tsconfig.json --noEmit` for Cypress tasks and `npx tsc -p tests/tsconfig.json --noEmit` for test tasks. |
| IV. Strict TS & House Style | Pass | No `any`; TSX conditional rendering with `&&`; Emotion unchanged; English comments. |
| V. Mobile-First Performance | Pass (one recorded exception) | Cooldown math is scalar, allocation-free, and runs in `update`. The emit is throttled to ≤10 Hz and allocates one small payload per emit (see Complexity Tracking). HUD state is driven by events, with no polling timer (the `setInterval` is removed). New bridge listeners are added to existing `unsubs` / `useBridge` cleanup. FR-020: the targeting timer and the aura `setScale` are scalar per-frame work; the auto-blink's one-off allocation is recorded in Complexity Tracking. |
| VI. Simplicity & Small Systems | Pass (one recorded deviation) | Small new units (`SkillCooldown`, `buildRestartRunData`, and for FR-020 `pickAutoBlinkTarget`) keep logic out of `RunScene` and `SpecialSkillSystem`. The four new `BLINK_*` tuning constants stay next to the existing ones in `SpecialSkillSystem.ts` (see Complexity Tracking). Debug UI and both debug commands are gated behind `import.meta.env.DEV` only (user decision 2026-10-10; Cypress runs against the dev server). |

## Project Structure

### Documentation (this feature)

```text
specs/001-rebaseline-bugfixes/
├── spec.md
├── plan.md              # This file
├── research.md          # Phase 0 decisions R1–R12
├── data-model.md        # Phase 1: cooldown state, restart payload, card values
├── quickstart.md        # Phase 1: validation guide
├── contracts/
│   └── bridge-events.md # Phase 1: new/changed bridge events
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
src/
├── types/events.ts                          # + cmd:debug-grant-xp, + cmd:debug-emit-cooldown,
│                                            #   + run:special-cooldown; run:heartbeat comment
├── data/skills.catalog.ts                   # FR-016 values + descriptions
├── game/
│   ├── scenes/RunScene.ts                   # emit run:heartbeat; restart via helper; dev-only
│   │                                        #   debug-grant-xp listener; pass delta to
│   │                                        #   specialSkills.update; emit ready cooldown at start
│   ├── systems/
│   │   ├── SkillCooldown.ts                 # NEW pure cooldown class (with hold/release)
│   │   ├── SpecialSkillSystem.ts            # cooldown gating + Mage hold, run:special-cooldown
│   │   │                                    #   emits, disable(), heroId from player
│   │   │                                    #   (drops the useGameState import)
│   │   └── LevelUpDirector.ts               # + grantXp(amount?)
│   ├── util/buildRestartRunData.ts          # NEW pure restart payload builder
│   └── util/pickAutoBlinkTarget.ts          # NEW pure Void Blink auto-target picker (FR-020)
└── components/
    ├── game/HudLayer.tsx                    # render cooldown from event; DEV-only stats panel
    ├── game/PauseOverlay.tsx                # + data-testid="pause-restart" 
    └── meta/EnhancementView.tsx             # DEV-only grant buttons

tests/unit/
├── systems/SkillCooldown.spec.ts            # NEW
├── systems/SpecialSkillSystem.spec.ts       # NEW
├── persistence/persistence.spec.ts          # isolation fix for the flaky debounce test
├── systems/LevelUpDirector.spec.ts          # lint fix; + grantXp; + resume with new values;
│                                            #   old-value assertions → FR-016 values
├── systems/SpawnDirector.spec.ts            # lint fix only
├── util/buildRestartRunData.spec.ts         # NEW
├── util/pickAutoBlinkTarget.spec.ts         # NEW (FR-020 geometry)
├── data/skillsCatalog.spec.ts               # NEW
├── components/HudLayer.spec.ts              # NEW (cooldown rendering from events; DEV STATS on/off)
├── components/EnhancementView.spec.ts       # NEW (grant buttons DEV on/off)
└── components/PerformanceOverlay.spec.ts    # NEW (lock: renders nothing when DEV is false)

tests/__mocks__/phaser.ts                     # + Math.Clamp stub (used by SpecialSkillSystem)

cypress/
├── support/storage.ts                       # NEW SAVE_STORAGE_KEY, readSave, seedSave (onBeforeLoad),
│                                            #   buildSeedSave
├── support/bridge.ts                        # NEW typed TestBridge + getBridge(win)
├── support/commands.ts                      # no cy-in-Promise; forceLevelUp via debug command;
│                                            #   waitForEnemyKill; killEnemyViaBridge deleted
├── e2e/happy-path.cy.ts                     # strong seeded bow; real kill; click real offered card;
│                                            #   assert heartbeat + save
├── e2e/lobby-only.cy.ts                     # seed in onBeforeLoad under SAVE_STORAGE_KEY
├── e2e/run-end-flow.cy.ts                   # no cy-in-Promise; real assertion (no `if (raw)`)
├── e2e/restart-weapon.cy.ts                 # NEW FR-009/SC-003: 10 restarts × sword/bow/staff/none
│                                            #   + resumed run
└── e2e/special-cooldown.cy.ts               # NEW FR-010/011/013 (+ restart/resume ready)
```

**Structure Decision**: Existing single-project layout. New logic goes into
`src/game/systems/` and `src/game/util/` per Principle VI. Tests mirror the source paths under
`tests/unit/`.

## Implementation Notes

- **Ordering**: The lint fix comes first so the gate is meaningful for every later task. The
  bridge event types come before the producers and consumers that use them.
- **`run:special-cooldown` emission**: on successful activation (`remainingMs = cooldownMs`),
  then whenever ≥100 ms of cooldown progress has passed since the last emit, once on reaching 0,
  and once from `beginRun()` after `run:started` (ready). Never emitted while paused, because
  `update` does not run then.
- **HUD**: `cooldownRatio = 1 - remainingMs / cooldownMs`; seconds left =
  `ceil(remainingMs / 1000)`. The HUD keeps resetting to ready on `run:started` and `run:ended`.
- **Debug command guard** (in `RunScene`): ignore when `waitingForStart || runEnded ||
  scene.isPaused()`. `LevelUpDirector.grantXp` itself ignores calls while `waitingForChoice`
  (via `addXp`).
- **Production bundle check**: after `npm run build`, `dist/` must contain none of
  `debug-grant-xp`, `debug-emit-cooldown`, `DEV STATS`, `+ Random Item`, `+ 25 Diamonds`, `+ 500 Gold`
  ([quickstart.md](quickstart.md) step 4).
- **E2E environment**: the Cypress binary must be installed locally (`npx cypress install`).
  This is an environment step, not a task.
- **Save key in E2E**: on the web the save lives under `CapacitorStorage.gem-survivor.save.v1`
  (see research R7b). Stored-save assertions retry, because writes are debounced by 250 ms.
- **Happy-path kill**: Act 3 waits for a real `run:enemy-killed` from the game. The test seeds a
  strong bow (`atk: 9999`) before boot so the kill is fast and stable without any `src/` change
  (user decision 2026-10-10, research R7).
- **Pause timing in E2E**: Phaser 4 applies `scene.pause()` on the next SceneManager step, so
  `special-cooldown.cy.ts` waits 2 animation frames before reading the paused cooldown, and
  compares the two paused readings within one frame (34 ms), per SC-004.
- **Fixed wait in `special-cooldown.cy.ts`**: the documented paused-time stimulus
  (`cy.wait(PAUSED_REAL_TIME_MS)`, 1500 ms, used for FR-011 and for the FR-020 pause case) is real
  time passing, not a wait for game logic. FR-004's no-fixed-wait rule covers
  the happy path, and the happy path stays free of numeric waits.
- **End of run**: `RunScene.endRun()` calls `specialSkills.disable()` so commands arriving before
  the queued `scene.pause()` takes effect are rejected.
- **Void Blink constants**: `BLINK_TARGETING_LIMIT_MS`, `BLINK_AUTO_MIN_DISTANCE`, `BLINK_AUTO_VIEW_MARGIN` and `BLINK_AURA_MIN_SCALE` live next to the existing `BLINK_*` constants in `SpecialSkillSystem.ts`, matching the surrounding code. Principle VI's "tuning lives in `src/data/`" is not a MUST; moving all `BLINK_*` tuning to `src/data/` is left for a later refactor.
- **Void Blink time limit (FR-020)**: targeting time is accumulated from the raw `update(deltaMs)` deltas, so it is real time while running and freezes while paused. On timeout, `SpecialSkillSystem` removes the pointer handler and calls the existing `executeVoidBlink()` with a point from `pickAutoBlinkTarget()` (research R12). The aura scale shrinks each frame without allocating.
- **Unreachable edge case**: restart while a level-up offer is open cannot happen, because
  `cmd:pause` returns early when the scene is already paused, so the pause menu cannot open during
  an offer. No task is needed.
- **Dev-only code**: the `EnhancementView` grant handlers and the `HudLayer` `DevPill`/dev styles stay
  in the source, because they are used by dev builds. Production strips the JSX that references
  them; the handlers are tiny and not worth restructuring.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| `SpecialSkillSystem.update` allocates one `{ remainingMs, cooldownMs }` payload per `run:special-cooldown` emit, at most 10 Hz (Principle V) | Each event must carry its own values; listeners (the HUD, Cypress helpers that collect payloads) may keep a reference | Reusing one mutable payload object would make collected payloads change under their consumers. Same pattern as the existing throttled HP emit; user decision 2026-10-10 |
| The Void Blink auto-blink (FR-020) fires from inside `SpecialSkillSystem.update()`: it allocates one target point and runs `executeVoidBlink()`, whose VFX create graphics objects (Principle V) | The time limit has to be checked every frame, and the auto-blink must behave exactly like a tapped blink | Deferring the blink out of `update` (for example with a delayed call) still runs in the game loop and adds a frame of lag. It happens at most once per cooldown (at least 5 s apart), so it is not a per-frame cost. Same code path as the tap. |
| The four new FR-020 `BLINK_*` tuning constants live in `SpecialSkillSystem.ts`, not `src/data/` (Principle VI) | All existing Void Blink tuning (`BLINK_TIME_SCALE`, `BLINK_BLAST_RADIUS`, …) already lives there; splitting one skill's tuning across two files would be harder to read | Moving every `BLINK_*` constant to `src/data/` is a refactor outside this bug-fix pass; it is a candidate for a later cleanup feature |
| `RunScene.ts` is modified but keeps its `useGameState` import (Principle I debt) | Removing it means rerouting stats, rewards and the heartbeat writes through bridge events, which the spec explicitly scopes out | Doing it here would turn a bug-fix pass into an architecture refactor and blur review; it is the planned next feature ("bridge-only persistence") |
