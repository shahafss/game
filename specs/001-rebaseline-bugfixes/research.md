# Research: Re-baseline and Bug-Fix Pass

All decisions below were made by reading the current code (2026-10-10). There were no open
`NEEDS CLARIFICATION` items after the spec's Q1 was answered.

## R1. Making heartbeat saves observable (FR-005)

- **Decision**: `RunScene.saveHeartbeatSnapshot()` emits the already-declared
  `run:heartbeat { snapshot }` bridge event right after `useGameState().setActiveRun(snapshot)`.
- **Rationale**: The event type already exists in `BridgeEventMap` and the Cypress helper
  `waitForHeartbeat` already listens for it; only the emit is missing. Emitting the same object
  that was saved gives tests the exact payload without racing the 250 ms debounced write and the
  async Capacitor Preferences call.
- **Alternatives considered**: polling `localStorage` in Cypress (rejected: depends on debounce
  timing and on the storage backend); a dedicated test-only event (rejected: duplicates an
  existing, unused event).

## R2. Dev/test-only real level-up (FR-006, FR-007)

- **Decision**: Add a new command `cmd:debug-grant-xp { amount?: number }` to `BridgeEventMap`.
  `LevelUpDirector` gains a public `grantXp(amount?: number)` method: with no amount it grants
  exactly the XP missing to reach the next level (so `addXp` → `triggerLevelUp` runs the normal
  offer flow). `RunScene.wireCommands()` registers the listener **only** inside
  `if (import.meta.env.DEV)` (Constitution Principle VI; user decision 2026-10-10, plan review
  round 2 W6), and the handler ignores the command while `waitingForStart`, `runEnded`, or the
  scene is paused.
- **Rationale**: The level-up must go through the game's own flow so that `waitingForChoice`
  and `pendingChoiceKeys` are set and the pick is applied. Vite statically replaces
  `import.meta.env.DEV` with `false` in production builds,
  so the whole block, including the `"cmd:debug-grant-xp"` string, is removed by dead-code
  elimination. DEV alone is enough because Cypress runs against the dev server, where
  `import.meta.env.DEV` is `true`; Vitest unit tests do not need the listener, since they call
  `LevelUpDirector.grantXp` directly. A `grep` of `dist/` proves the removal (quickstart step 4).
  (`PhaserBridge` keeps its existing `DEV || MODE === "test"` gate for `window.__bridge__`; that
  line is not touched by this feature.)
- **Alternatives considered**: keep the test-side fake `run:levelup-offer` (rejected: bypasses the
  director, so picks are ignored, which is the current bug); call the director through a
  `window` handle (rejected: violates Constitution Principle I); put the listener inside
  `LevelUpDirector` (rejected: the director cannot tell lobby-idle from in-run, and on cold boot
  it would pause the lobby scene).

## R3. Restart keeps the weapon (FR-009)

- **Decision**: Extract a pure helper `buildRestartRunData()` in
  `src/game/util/buildRestartRunData.ts` that takes the scene's current stage, difficulty, wave
  count and `currentWeaponInfo` and returns the payload for `restartWithData()`, including
  `equippedWeapon` and never `resumeSnapshot`. `RunScene`'s `cmd:restart-run` handler uses it.
- **Rationale**: `RunScene` is excluded from unit tests (Cypress owns it), so the decision logic
  moves into a pure, unit-testable helper (Principle III). `currentWeaponInfo` already holds the
  resumed weapon because `beginRun()` overwrites it from the snapshot, which covers acceptance
  scenario 3. A bare-handed run carries `weaponType: "none"` (`resolveEquippedWeapon` in
  `src/composables/useEquippedWeapon.ts` returns it for an empty slot), and the helper passes it
  through unchanged, so the restarted run punches exactly as a fresh run does (scenario 2).
  `currentWeaponInfo` is `null` only when a run was started without any weapon payload; then the
  helper omits `equippedWeapon` and `beginRun()` applies its existing fallback.
- **Alternatives considered**: re-resolving the weapon from the lobby loadout via
  `useGameState` (rejected: adds a new Phaser→composable dependency and would use the lobby
  loadout instead of the run's weapon).

## R4. Authoritative special-skill cooldown (FR-010 to FR-013)

- **Decision**:
  1. New pure class `SkillCooldown` (`src/game/systems/SkillCooldown.ts`) with
     `tryActivate(): boolean`, `update(deltaMs)`, `hold()`, `release()`, `reset()`,
     `remainingMs`, `cooldownMs`, `isReady`, `isHeld`. While held, `update` does not decrement
     (Mage Void Blink "hold, then count", user decision 2026-10-10).
  2. `SpecialSkillSystem` owns one `SkillCooldown` built from
     `getHeroConfig(player.heroId).specialSkill.cooldownMs` (5000 ms). The command handler checks,
     in order: scene active → not in Void Blink targeting → `tryActivate()`; only then does it
     fire the skill. For the Mage, activation also calls `cooldown.hold()`, and
     `executeVoidBlink()` calls `cooldown.release()` once the blink fires. The cooldown stays at
     full while targeting is open, so the HUD shows "not ready" for exactly as long as the game
     rejects taps.
  2b. `SpecialSkillSystem.disable()` is called from `RunScene.endRun()` and makes the command
     handler reject everything afterwards. This closes the window where `scene.pause()` is queued
     for the next frame and `isActive()` is still true (plan review W6).
  3. `SpecialSkillSystem.update(deltaMs)` receives the **raw** frame delta from
     `RunScene.update()` (play time, not the Void Blink slowed delta) and advances the cooldown.
     Because `RunScene.update()` does not run while the scene is paused (pause menu and level-up
     offer both call `scene.pause()`) or after `runEnded`, the cooldown freezes automatically.
  4. New Phaser→Vue event `run:special-cooldown { remainingMs, cooldownMs }`, emitted on
     activation, then at most every 100 ms while cooling, once when it reaches 0, and once at run
     start (ready).
  5. `HudLayer` drops its `setInterval` timer and its `SPECIAL_SKILL_COOLDOWN_MS` constant, and
     renders from the last `run:special-cooldown` payload. Its local "is ready" check stays only
     to avoid sending pointless commands; the game remains the authority.
  6. `SpecialSkillSystem` reads the hero from `this.player.heroId` instead of
     `useGameState().state.selectedHeroId`, which removes that file's Phaser→composable import
     (Principle I debt reduction).
- **Rationale**: A pure cooldown class is trivially unit-testable with fake deltas; driving it
  from the scene's update loop gives "freeze while paused" for free without wall-clock time.
  Cooldown is not persisted, so resumed runs start ready (FR-013).
- **Alternatives considered**: `scene.time.addEvent` timer (works but is harder to unit test and
  to report progress from); persisting cooldown in `MidRunSnapshot` (rejected: spec says not
  persisted, and it would change the save schema).

## R5. Developer-only UI (FR-014, FR-015)

- **Decision**: Wrap the Blacksmith debug row (`EnhancementView`, the three grant buttons) and the
  HUD "DEV STATS" panel in inline `import.meta.env.DEV && (…)` conditionals. Component tests
  mount each component with `vi.stubEnv("DEV", false)` and `vi.stubEnv("DEV", true)`.
- **Rationale**: An inline `import.meta.env.DEV` is replaced at build time and removed from the
  production bundle; in Vitest it is a runtime value that `vi.stubEnv` can flip. The existing
  `PerformanceOverlay` already uses `import.meta.env.DEV`. The spec's "toggle" refers to that
  overlay's Stats toggle, which is already dev-only and needs no change.
- **Alternatives considered**: a shared `isDevBuild()` helper (rejected: no stated need, and a
  function call is not guaranteed to be removed from the bundle).

## R6. Skill-card rebalance (FR-016 to FR-018)

- **Decision**: Update `src/data/skills.catalog.ts` stat-boost cards to the FR-016 table and
  rewrite `description` and `levelDescriptions` so they match the applied numbers.
  `Rapid Fire` becomes `{ kind: "stat-multiplier", multipliers: { attackSpeed: 0.25 } }`
  because `Player.addRunMultiplier` applies `value *= 1 + m`. The current `attackSpeed: 2` actually
  triples attack speed while its text claims +200%, which is a second FR-017 violation. Crit
  chance uses fractions (`+0.05` per pick).
- **Existing tests**: `tests/unit/systems/LevelUpDirector.spec.ts` asserts the old values at lines ~195 (`moveSpeed: 150`), ~206 (`atk: 150`) and ~217 (`attackSpeed: 2`). These assertions are updated to `45`, `3` and `0.25` in the same task that changes the catalog. The reason is FR-016 (Constitution III: tests encoding outdated behaviour change with the behaviour, with the reason stated).
- **Rationale**: Data-only change. A new catalog test pins the table values and checks each
  description against the numbers. `LevelUpDirector.applySkill` reads the catalog at apply time,
  so resumed runs automatically re-apply the new values (FR-018), and the snapshot only stores
  card keys, so old saves load unchanged.
- **Alternatives considered**: per-hero scaling (rejected: out of scope).

## R7. End-to-end happy path (FR-004, FR-008)

- **Decision**: Rewrite `cypress/support/commands.ts` helpers so no `cy.*` command runs inside a
  `Cypress.Promise` (today `startRun`, `reloadAndResume` and `run-end-flow.cy.ts` call
  `cy.get().click()` inside one, which Cypress forbids). The pattern: register a one-shot bridge
  listener that resolves a Promise held in a local variable, issue the `cy` action, then
  `cy.wrap(promise)`. Bridge access goes through one typed `getBridge(win)` helper
  (`cypress/support/bridge.ts`) instead of `Function` casts. `forceLevelUp` emits
  `cmd:debug-grant-xp`, waits for the real `run:levelup-offer`, and yields its cards. The happy
  path clicks the first offered card's `data-testid` and asserts that key in the next heartbeat
  and in `localStorage`. The stale `base_arrow_*` default keys are removed.
- **Act 3 (kill)**: the happy path waits for a **real** `run:enemy-killed` emitted by the game
  (`RunScene.ts:830`, `:852`) with a 20 s timeout, instead of emitting a fake one that nothing
  listens to. To keep it fast and stable, the test seeds a strong loadout before boot: a
  `dex_bow` with `baseStats: { atk: 9999, attackSpeed: 2 }` equipped on the warrior. Weapon
  damage comes from the item's `baseStats.atk` (`resolveEquippedWeapon`), and the bow's 520 px
  range reaches enemies early. No `src/` change (user decision 2026-10-10). The unused
  `killEnemyViaBridge` helper is deleted.
- **Seeding**: every seeded save is written in `cy.visit`'s `onBeforeLoad`, before the app boots.
  Writing after `cy.visit` races the app's 250 ms debounced save (`useGameState.ts:222-226`).
- **First heartbeat**: `beginRun()` saves its first heartbeat before emitting `run:started`
  (`RunScene.ts:427` vs `:439`), so `startRun`, `reloadAndResume` and the new `restartRun` helper
  register the heartbeat listener before their click and expose that snapshot as `@startSnapshot`.
  This also makes 10 restarts in a row fast, since no 3 s heartbeat wait is needed.
- **Natural level-up**: a real kill with the strong bow can raise a natural level-up offer. If an
  offer is already open, `forceLevelUp` uses its cards instead of emitting `cmd:debug-grant-xp`
  (which the paused scene would ignore), so the happy path cannot hang.
- **Negative checks**: `cmd:debug-grant-xp` before a run starts (happy path) and while paused
  (`special-cooldown.cy.ts`) must not raise an offer. Bridge emits are synchronous
  (`PhaserBridge.emit`), so the test sets a flag from a `run:levelup-offer` listener, emits, and
  asserts the flag in the same callback, with no wait.
- **Rationale**: The spec forbids fixed waits and requires the real flow.
- **Alternatives considered**: a `cy.wait(ms)` before assertions (rejected by FR-004).

## R7b. Save storage key used by E2E assertions (plan review C1)

- **Decision**: All Cypress code reads and seeds the save under
  `CapacitorStorage.gem-survivor.save.v1`, exported once as `SAVE_STORAGE_KEY` from
  `cypress/support/storage.ts`. Assertions on stored save content use a retrying
  `cy.window().should((win) => { … })` callback, because the write is debounced by 250 ms and
  goes through async Preferences.
- **Rationale**: On the web, `@capacitor/preferences` stores keys under a `CapacitorStorage.`
  prefix (`node_modules/@capacitor/preferences/dist/esm/web.js`, `prefix` getter), so the plain
  `gem-survivor.save.v1` key is never written. `usePersistence.readRaw()` falls back to the plain
  key on read, which is why seeding with it happens to work. The existing assertions in
  `happy-path.cy.ts` and `run-end-flow.cy.ts` (the latter wrapped in `if (raw)`, so it passes
  without testing anything) read the wrong key.

## R8. Lint baseline (FR-001)

- **Decision**: Remove the unused `beforeEach` imports from
  `tests/unit/systems/LevelUpDirector.spec.ts` and `tests/unit/systems/SpawnDirector.spec.ts`.
- **Rationale**: These are the only two lint errors (verified with `npm run lint` on 2026-10-10).

## R9. Dev/test-only cooldown inspection hook (FR-011, FR-019)

- **Decision**: Add a new command `cmd:debug-emit-cooldown` (no payload). `RunScene` registers it
  only in DEV builds, inside the same `import.meta.env.DEV` guard as `cmd:debug-grant-xp`. It
  calls `specialSkills.emitCooldownNow()`, which emits `run:special-cooldown` with the current
  state even while the scene is paused, because bridge listeners do not depend on the update
  loop. A new Cypress spec `cypress/e2e/special-cooldown.cy.ts` then does the following:
  1. Activate the skill.
  2. Pause, wait 2 `requestAnimationFrame` ticks, and request the state (R1, which must be > 0).
     Phaser 4 queues `scene.pause()`/`resume()` until the next SceneManager step
     (`node_modules/phaser/src/scene/ScenePlugin.js:539-546`), so reading R1 right away could
     catch one more frame of progress.
  3. Let real time pass with a deliberate `cy.wait(1500)`. The passage of time is the test's
     stimulus, not a wait for game logic.
  4. Request the state again (R2) and assert `R1.remainingMs - R2.remainingMs <= 34` ms, at most
     one frame at 30 fps (SC-004 "within one frame"). A strict equality would be flaky.
  5. Resume and assert that the next progress event is lower.
  6. Repeat with a level-up offer open (via `cmd:debug-grant-xp`).
  7. Check FR-013 for restarted and resumed runs: the first `run:special-cooldown` after
     `run:started` has `remainingMs: 0`. These checks live in this spec, so the US1/US2 specs do
     not depend on US3 code.
- **Rationale**: User decision 2026-10-10 (automated over manual). The fixed wait is confined to
  this spec and documented; FR-004's no-fixed-wait rule applies to the happy path.
- **Alternatives considered**: `cy.clock()` (rejected: Phaser's loop runs on
  `requestAnimationFrame`/`performance.now`, which `cy.clock` does not drive reliably); manual
  verification only (rejected by the user).

## R10. Flaky persistence unit test (plan review W1)

- **Decision**: Add a Setup task. It reproduces the intermittent failure of
  `tests/unit/persistence/persistence.spec.ts` "always uses the latest build thunk…"
  (`expected +0 to be 3`, about 2 in 30 runs), finds the leak (most likely a debounced
  timer or module-level saver state carried between tests), and fixes the isolation without
  changing what the test asserts.
- **Rationale**: SC-001 requires reliably green runs; a flaky baseline would make every later
  checkpoint unreliable.

## R11. Regression tests for restart and cooldown at the seam (plan review C3)

- **Decision**:
  - Restart gets a failing Cypress spec, `cypress/e2e/restart-weapon.cy.ts`, written before
    the `RunScene` change. It seeds a save with an equipped bow under `SAVE_STORAGE_KEY`, starts
    a run, records `equippedWeapon` from the first heartbeat, pauses, clicks
    `[data-testid="pause-restart"]` (a new test id on the PauseOverlay Restart button), waits for
    `run:started` and the next heartbeat, and asserts that `equippedWeapon` deep-equals the
    recorded one. This fails today because the snapshot of the restarted run has no weapon.
  - `special-cooldown.cy.ts` (R9) also covers FR-010 (two back-to-back `cmd:use-special-skill`
    emits produce exactly one `remainingMs === cooldownMs` event) and FR-013 (the first
    `run:special-cooldown` after `run:started` has `remainingMs: 0`).
  - SC-003 is automated (user decision 2026-10-10, plan review round 3): `restart-weapon.cy.ts`
    runs 10 restarts in a row for each of sword, bow, staff and bare hands (`weaponType:
    "none"`), plus one resumed-run case.
- **Rationale**: Constitution III names Cypress for Vue↔Phaser seams; `RunScene` is excluded
  from unit-test coverage, not from testing.

## R12. Void Blink targeting time limit (FR-020, user feedback 2026-10-11)

- **Decision**:
  - `SpecialSkillSystem` counts targeting time in `update(deltaMs)` using the **raw** frame delta it already receives. That is real time while the game runs, and it freezes automatically while the scene is paused (pause menu, level-up offer), because `RunScene.update()` does not run then.
  - When 2000 ms have passed with no tap, it removes the one-shot pointer handler (`scene.input.off("pointerdown", handler)`), picks a destination, calls the existing `executeVoidBlink(x, y)`, and returns from `update()` for that frame, so the blink velocity scaling does not run after the blink has ended. The blast, teleport, `tearDownBlink()` and cooldown release are therefore identical to a tapped blink. A tap before the limit clears the timer, because `tearDownBlink()` resets the targeting state.
  - The destination comes from a new pure helper `pickAutoBlinkTarget()` in `src/game/util/pickAutoBlinkTarget.ts`. Its inputs are:
    - the camera's `worldView` as `{ left, right, top, bottom }`, the shape the codebase already reads (`SpawnDirector.ts:259-262`) and the shared test stub provides;
    - a margin to inset it by, so the landing is visible;
    - the world clamp (±1450);
    - the hero position;
    - the minimum distance (200 px);
    - an injectable `random` function.
  - **The hero may stand outside the allowed rectangle.** `Player.move` clamps the hero to ±1487 (`Player.ts:47`, `:232-235`), while the rectangle stops at ±1450 and is inset from the view. So the helper does not cast rays from the hero. It samples candidate **points inside the allowed rectangle** (16 attempts, using `random`) and accepts the first one at least 200 px from the hero.
  - If no candidate qualifies (tiny view, or hero near the world edge), the helper returns the last sampled candidate: a random spot inside the rectangle, even if it is closer than 200 px (user decision 2026-10-11). HUD-covered areas are not excluded (user decision 2026-10-11). If the inset rectangle is empty, it falls back to the un-inset view intersected with the clamp. If that is also empty, it returns the hero position clamped to ±1450.
  - On a 390×844 phone view centred on the hero, about 60% of the rectangle qualifies, so 16 attempts practically always succeed.
  - The aura ring shrinks steadily: `setScale(0.25 + 0.75 * (1 - elapsed / limit))` each frame, from 1 at the start to 0.25 at the auto-blink (user decision 2026-10-11). That is scalar work, allocation-free.
  - The constants `BLINK_TARGETING_LIMIT_MS = 2000` (first 3000; shortened to 2000 on 2026-10-11 after user testing), `BLINK_AUTO_MIN_DISTANCE = 200`, `BLINK_AUTO_VIEW_MARGIN = 24` and `BLINK_AURA_MIN_SCALE = 0.25` sit next to the existing `BLINK_*` constants in `SpecialSkillSystem.ts`, matching the surrounding code.
- **Rationale**: Reusing the scene's update loop gives "freeze while paused" for free, as for the cooldown (R4). A pure helper keeps the geometry unit-testable with a seeded `random`. Sampling points rather than rays is correct wherever the hero stands.
- **Alternatives considered**:
  - `scene.time.delayedCall(2000)` (rejected): harder to unit test and to drive the ring shrink from.
  - Casting rays from the hero (rejected in plan review): wrong when the hero is outside the allowed rectangle.
  - A countdown on the HUD button (rejected by the user in favour of the ring).
