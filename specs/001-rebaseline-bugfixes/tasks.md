---
description: "Task list for 001-rebaseline-bugfixes"
---

# Tasks: Re-baseline and Bug-Fix Pass

**Input**: Design documents from `specs/001-rebaseline-bugfixes/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/bridge-events.md](contracts/bridge-events.md), [quickstart.md](quickstart.md)

**Tests**: Required. Constitution Principle III (test-first, NON-NEGOTIABLE): every behaviour change starts with a test that fails for the right reason. Each test task MUST be run and seen failing before its implementation task starts. A test that locks existing behaviour and passes immediately is marked "(lock)".

**Verification command** (from `CLAUDE.md`): `npm run lint && npm run build && npm test`. Tasks that touch `cypress/` must also pass `npx tsc -p cypress/tsconfig.json --noEmit`, because Cypress files are neither linted nor covered by the build. Tasks that touch `tests/` must also pass `npx tsc -p tests/tsconfig.json --noEmit`.

**E2E runs**: The Cypress binary is installed (verified 2026-10-10 with `npx cypress verify`), so every Cypress test task MUST be run and seen failing before its implementation task, like unit tests. Run a single spec with `npx cypress run --spec <path>` while `npm run dev` is running, or use `npm run test:e2e:ci`. If `npx cypress verify` fails, do not install anything: report it and continue. The coordinator asks the user.

**Save key in E2E**: on the web the save is stored under `CapacitorStorage.gem-survivor.save.v1` (research R7b). Assertions on stored save content MUST retry (`cy.window().should(...)`), because writes are debounced by 250 ms.

**Seeding a save in E2E**: always seed before the app boots, with `cy.visit("/", { onBeforeLoad: seedSave(save) })` (helper from T004). Never write the save after `cy.visit`: the app's debounced save (`useGameState.ts:222-226`) can overwrite it.

**Imports in `cypress/`**: only `import type` from `src/`. The Cypress bundler does not resolve the `@/` paths, so a runtime import (for example `createEmptySave()`) passes `tsc` but fails at run time. Build seed literals inside `cypress/`.

**Shared E2E helpers (added in T004/T005)**: select heroes only through `cy.selectHero(heroId)` or `cy.startRun({ heroId })`, never raw `[data-testid="hero-card-…"]` clicks; the lobby carousel renders each hero card 3 times. Build seeded runs with `buildSeedRunSnapshot` from `cypress/support/storage.ts` instead of new literals.

**Bridge access in E2E**: use the typed `getBridge(win)` from `cypress/support/bridge.ts` (T005). No `Function` casts and no `cy.*` commands inside a `Cypress.Promise` callback.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: The user story the task belongs to (US1–US5 from spec.md)

---

## Phase 1: Setup

**Purpose**: A reliable, green baseline before any behaviour change.

- [X] T001 Remove the unused `beforeEach` import from `tests/unit/systems/LevelUpDirector.spec.ts` (line 1) and from `tests/unit/systems/SpawnDirector.spec.ts` (line 1). Change nothing else in either file. Confirm that `npm run lint` reports 0 problems (FR-001, R8).
- [X] T002 Fix the intermittent failure in `tests/unit/persistence/persistence.spec.ts` around lines 171–182 ("always uses the latest build thunk…", which fails with `expected +0 to be 3` in about 2 of 30 runs) (R10).
  - Reproduce it with at most 5 file-level runs, each with a hard timeout (macOS has no `timeout`, so use `perl -e 'alarm 30; exec @ARGV'`): `for i in 1 2 3 4 5; do perl -e 'alarm 30; exec @ARGV' npx vitest run tests/unit/persistence/persistence.spec.ts || break; done`. One run takes about 2 s. Never loop the full suite. If it does not reproduce in 5 runs, inspect the test for timer/state leaks by reading the code, fix any isolation issue you find, and report that it could not be reproduced.
  - Find the cause: a debounced timer, fake/real timer mixing, or module-level saver state leaking between tests in the file or across files.
  - Fix the test isolation (for example `vi.useFakeTimers()`/`vi.useRealTimers()` pairing, `cancel()`/`flush()` in `afterEach`, or a fresh saver per test). Do NOT change what the test asserts or loosen its expectations.
  - Afterwards the 5-run loop and `npm test` must both pass. Report the root cause.
  - If the root cause is in `src/` (for example in `createDebouncedSaver`), stop and report it without changing `src/`. The coordinator asks the user.

**Checkpoint**: `npm run lint && npm run build && npm test` passes reliably on the unchanged game code.

---

## Phase 2: Foundational

**Purpose**: Bridge event types and shared Cypress infrastructure that several stories depend on.

- [X] T003 Add three entries to `BridgeEventMap` in `src/types/events.ts`. Give each a doc comment summarising its contract in `specs/001-rebaseline-bugfixes/contracts/bridge-events.md`:
  - `"cmd:debug-grant-xp": { amount?: number }` (dev builds only: registered under `import.meta.env.DEV`)
  - `"cmd:debug-emit-cooldown": Record<string, never>` (dev builds only: registered under `import.meta.env.DEV`)
  - `"run:special-cooldown": { remainingMs: number; cooldownMs: number }` (invariants `0 <= remainingMs <= cooldownMs`, `cooldownMs > 0`)
  Also update the existing `"run:heartbeat"` comment to say it is emitted by `RunScene.saveHeartbeatSnapshot()` after every save. Do not rename or remove any existing event.
- [X] T004 [P] Create `cypress/support/storage.ts` with a comment pointing to research R7b. It exports:
  - `SAVE_STORAGE_KEY = "CapacitorStorage.gem-survivor.save.v1"`.
  - `readSave(win: Window): SaveFileV1 | null`.
  - `seedSave(save: SaveFileV1): (win: Window) => void`, which returns an `onBeforeLoad` callback that writes the save under `SAVE_STORAGE_KEY` (no `cy` calls inside).
  - `buildSeedSave(overrides: Partial<SaveFileV1>): SaveFileV1`, which builds a valid save from the shape used in `lobby-only.cy.ts`. Build the literal here; do not import `createEmptySave()` or any other runtime value from `src/`.
  - `buildWeaponItem(weaponType: "sword" | "bow" | "staff", overrides?: Partial<Item>): Item`, which returns a full item literal such as `{ id: "test-bow", baseId: "dex_bow", slot: "weapon", rarity: "common", level: 1, baseStats: { atk: 12, attackSpeed: 0.25 }, investedDiamonds: 0, weaponType: "bow" }` (`baseId` is `dex_<weaponType>`).

  Then update `cypress/e2e/lobby-only.cy.ts` to seed with `cy.visit("/", { onBeforeLoad: seedSave(…) })` instead of writing its local `SAVE_KEY` after the visit and reloading (W5). Imports in `cypress/` are relative, as in the existing specs.
- [X] T005 Rewrite the helpers in `cypress/support/commands.ts` (research R7; depends on T004):
  - Create `cypress/support/bridge.ts` exporting a `TestBridge` type (typed `on`, `once` and `emit` over `BridgeEventMap`, matching `PhaserBridge`) and `getBridge(win: Window): TestBridge`. Use it everywhere instead of inline casts.
  - No `cy.*` command may run inside a `Cypress.Promise` callback. Register a one-shot `once` listener that resolves a Promise held in a local variable, issue the `cy` action, then `cy.wrap(promise, { timeout })`. Apply this to `startRun`, `reloadAndResume` and `waitForHeartbeat`; `waitForHeartbeat` keeps yielding the snapshot as alias `@heartbeat`.
  - `beginRun()` saves its first heartbeat *before* it emits `run:started` (`RunScene.ts:427` vs `:439`). So `startRun` and `reloadAndResume` also register a `run:heartbeat` listener before their click and alias that first snapshot as `@startSnapshot`.
  - Add `restartRun()`: emit `cmd:pause`, register `run:started` and `run:heartbeat` listeners, click `[data-testid="pause-restart"]`, wait for `run:started`, and yield the restarted run's first snapshot.
  - Note: `restartRun()` needs the `pause-restart` test id from T011. Until T011 lands, the helper is only type-checked.
  - Replace `forceLevelUp`: it yields the offered card keys (`string[]`). If `[data-testid="levelup-modal"]` already exists (a natural level-up from a real kill), read the keys from the `[data-testid^="levelup-card-"]` elements and emit nothing. Otherwise register a `run:levelup-offer` listener, emit `cmd:debug-grant-xp` `{}`, and yield the offered keys. Do the modal check (`win.document.querySelector(…)`), the listener registration and the emit inside one `cy.window().then`, so no game frame runs between them and the check never fails the test (B2 review S2). Delete the stale default keys (`base_arrow_dmg`, …) and the fake-card construction.
  - Add `requestCooldown()`: register a `run:special-cooldown` listener, emit `cmd:debug-emit-cooldown` `{}`, and yield the payload.
  - Add `waitForEnemyKill({ timeout })`: register a `run:enemy-killed` listener and yield the payload of the first real kill emitted by the game.
  - Delete `killEnemyViaBridge`: it emits a fake `run:enemy-killed` that nothing in `src/` listens to, and T007 replaces its only use (Constitution VI, dead code).
  - Update the `declare global` Chainable typings. Keep the file free of `any`.
  - Rewrite `cypress/e2e/run-end-flow.cy.ts` (C1). It runs `cy.*` inside `new Cypress.Promise(...)` twice today, which Cypress rejects.
    - Start the run with `cy.startRun()`.
    - For surrender: register a one-shot `run:ended` listener, click `[data-testid="pause-surrender"]`, then `cy.wrap(promise)`.
    - Replace the `Function` casts with `getBridge`.
    - Replace the final check with a retrying `cy.window().should((win) => { … })` on `readSave(win)`: the save exists and `activeRun === null`. Remove the `if (raw)` guard that made it pass without testing anything.

**Checkpoint**: `npx tsc -p cypress/tsconfig.json --noEmit` and the verification command pass.

---

## Phase 3: User Story 1 – Trustworthy quality gate (Priority: P1) 🎯 MVP

**Goal**: The E2E happy path passes through the real game flow: observable heartbeats and a real level-up via the dev-only command.

**Independent Test**: `happy-path.cy.ts` passes 3 out of 3 times with no numeric `cy.wait`; the production bundle contains no `debug-grant-xp`.

### Tests for User Story 1

- [X] T006 [US1] Add a `describe("grantXp")` block to `tests/unit/systems/LevelUpDirector.spec.ts`, reusing the file's stub factories (FR-006). Cases:
  - (a) `grantXp()` with no amount on a fresh director emits exactly one `run:levelup-offer` with 3 cards and calls `scene.scene.pause`.
  - (b) After (a), emitting `cmd:select-levelup-card` with the first offered key emits `run:levelup-applied` with that key, adds it to `getActiveUpgradesSnapshot()`, and calls `scene.scene.resume`.
  - (c) `grantXp(3)` at level 1 (threshold 10) emits no offer and raises `getCurrentXp()` by 3.
  - (d) While an offer is pending, `grantXp()` emits no second offer and does not change `getCurrentXp()`.
  - (e) `grantXp(0)` and `grantXp(-5)` change nothing.
  Confirm the block fails because `grantXp` does not exist.
- [X] T007 [US1] Rewrite Acts 1–6 of `cypress/e2e/happy-path.cy.ts` (depends on T004, T005):
  - Act 1: seed a save before boot with `seedSave(buildSeedSave(…))`. The seed holds a strong test bow, `buildWeaponItem("bow", { baseStats: { atk: 9999, attackSpeed: 2 } })`, in `inventory`, with `heroEquipment.warrior.weapon` set to its id. This is the user's decision (2026-10-10): a real kill with a strong loadout, no change to `src/`. `resolveEquippedWeapon` reads the damage from the item's `baseStats.atk`, and the bow's 520 px range reaches enemies early. Add a comment explaining why the loadout is strong.
  - Act 2: before `cy.startRun({ heroId: "warrior" })`, check that `cmd:debug-grant-xp` is ignored before a run starts (S6). Register a `run:levelup-offer` listener that sets a flag, emit the command, and assert the flag is still false in the same `.then`; bridge emits are synchronous, so no wait is needed. After the start, `@startSnapshot` (the `beginRun()` heartbeat) has `currentLevel === 1` and `currentXp === 0`.
  - Act 3: `cy.waitForEnemyKill({ timeout: 20000 })`, waiting for a real kill emitted by the game. Remove the `killEnemyViaBridge` calls. Report how long the kill took. If the kill can trigger a natural level-up before Act 4 (XP gems collected by the stationary hero), report it rather than working around it.
  - Act 4: call `cy.forceLevelUp()` and take the first yielded key as the picked key. Assert `[data-testid="levelup-modal"]` is visible, click `[data-testid="levelup-card-<pickedKey>"]`, then assert the modal no longer exists.
  - Act 5: `cy.waitForHeartbeat()`, then assert that `@heartbeat.activeUpgrades` includes the picked key. Assert with a retrying `cy.window().should(...)` that `readSave(win)?.activeRun?.activeUpgrades` includes it.
  - Act 6: `cy.reloadAndResume()`, then assert the canvas is visible and the resume modal is gone, and that `@startSnapshot.activeUpgrades` (the resumed run's first heartbeat) still includes the picked key.
  - Remove `TEST_CARD_KEYS` and the local `SAVE_KEY`. Use no `cy.wait(<number>)`.
  Run it and confirm it fails today (no `run:heartbeat`, and no reaction to `cmd:debug-grant-xp`).

### Implementation for User Story 1

- [X] T008 [US1] Add a public method `grantXp(amount?: number): void` to `src/game/systems/LevelUpDirector.ts`. When `amount` is undefined, grant `this.xpRequired - this.xp`. When it is a positive finite number, grant that much. Ignore values `<= 0` and non-finite values (`NaN`, `±Infinity`; added after the B3 review). Route through the existing `addXp` so that the normal `triggerLevelUp` flow and the pending-choice guard apply. Add an English doc comment saying it backs the dev-only `cmd:debug-grant-xp`. T006 must pass.
- [X] T009 [US1] In `src/game/scenes/RunScene.ts` (depends on T003, T008):
  - (a) In `saveHeartbeatSnapshot()`, emit `phaserBridge.emit("run:heartbeat", { snapshot })` right after `useGameState().setActiveRun(snapshot)` (FR-005).
  - (b) In `wireCommands()`, add a block `if (import.meta.env.DEV) { … }` (Constitution VI; user decision 2026-10-10: DEV only, since Cypress runs against the dev server). Inside it, register `cmd:debug-grant-xp`. The listener returns early when `this.waitingForStart || this.runEnded || this.scene.isPaused()`, and otherwise calls `this.levelUpDir.grantXp(event.amount)`. Push the unsubscribe into `this.unsubs` (FR-006, FR-007).
  - (c) Fix the stale comment at the top of `wireCommands()` that references `GameRoot.ts`: the persistent `cmd:start-run` listener lives in `PhaserBridge.bootEngine()`.
  - (d) In `cypress/support/commands.ts`, make `startRun` and `reloadAndResume` fail clearly when no `run:heartbeat` arrived before `run:started` (assert the captured snapshot is not `null`). Now that the emit exists, a missing `beginRun()` heartbeat breaks FR-005 (B2 review W1).
  Add no new import from `src/composables/`. T007 must pass.

**Checkpoint**: The verification command passes, plus `happy-path.cy.ts`.

---

## Phase 4: User Story 2 – Restart keeps my weapon (Priority: P1)

**Goal**: `cmd:restart-run` starts the new run with the restarting run's weapon.

**Independent Test**: `buildRestartRunData.spec.ts` and `restart-weapon.cy.ts` pass.

### Tests for User Story 2

- [X] T010 [P] [US2] Create `tests/unit/util/buildRestartRunData.spec.ts` against `buildRestartRunData` from `@/game/util/buildRestartRunData`, which does not exist yet (data-model.md "RestartRunData"):
  - (a) `stageId: null` → `null`.
  - (b) `waveCount: undefined` → `null`.
  - (c) A weapon `{ weaponType: "bow", damage: 12, cooldown: 1000, range: 520 }` → `{ stageId, difficulty, waveCount, equippedWeapon }`, with `equippedWeapon` deep-equal to the input.
  - (d) `weapon: null` → the result has no `equippedWeapon` key.
  - (e) The result never has a `resumeSnapshot` key.
  - (f) A bare-handed weapon `{ weaponType: "none", damage: 0, cooldown: …, range: … }` (what `resolveEquippedWeapon` returns for an empty slot) is passed through unchanged as `equippedWeapon` (S3).
  Confirm it fails because the module is missing.
- [X] T011 [US2] Add `data-testid="pause-restart"` to the Restart button in `src/components/game/PauseOverlay.tsx` (around line 162). Then create `cypress/e2e/restart-weapon.cy.ts` (depends on T004, T005; research R11). SC-003 is automated here (user decision 2026-10-10):
  - **Case 1, fresh run, one `it` per weapon** (generated from the list `["sword", "bow", "staff", "none"]`):
    1. `cy.visit("/", { onBeforeLoad: seedSave(buildSeedSave(…)) })`. For `sword`/`bow`/`staff`, put `buildWeaponItem(weaponType)` in `inventory` and set `heroEquipment.warrior.weapon` to its id. For `none`, leave the weapon slot empty.
    2. `cy.startRun({ heroId: "warrior" })`, then record `@startSnapshot.equippedWeapon` and assert its `weaponType` matches the case (`"none"` for bare hands).
    3. Ten times in a row: `cy.restartRun()`, then assert the restarted run's first snapshot has an `equippedWeapon` that deep-equals the recorded one (SC-003: 10 of 10 per weapon type).
  - **Case 2, resumed run (US2 scenario 3):**
    1. Seed a save whose weapon slot is empty, plus an `activeRun` whose `equippedWeapon` is a bow.
    2. `cy.reloadAndResume()`.
    3. `cy.restartRun()`.
    4. The restarted run's first snapshot has `equippedWeapon.weaponType === "bow"`. This proves the run's weapon is used, not the lobby loadout.
  No numeric waits. Report the spec's duration. Run it and confirm it fails today: the restarted snapshot has no weapon (FR-009).

### Implementation for User Story 2

- [X] T012 [US2] Create `src/game/util/buildRestartRunData.ts`: a pure function `buildRestartRunData(input: { stageId: StageId | null; difficulty: Difficulty; waveCount: number | undefined; weapon: EquippedWeaponInfo | null })` that returns `{ stageId: StageId; difficulty: Difficulty; waveCount: number; equippedWeapon?: EquippedWeaponInfo } | null`, exactly per data-model.md. Use type-only imports, no Phaser or Vue imports, and an English doc comment. T010 must pass.
- [X] T013 [US2] In `src/game/scenes/RunScene.ts`, change the `cmd:restart-run` handler in `wireCommands()` to call `buildRestartRunData({ stageId: this.currentStageId, difficulty: this.currentDifficulty, waveCount: this.currentWaveCount, weapon: this.currentWeaponInfo })`. Return when the result is `null`; otherwise call `this.restartWithData(result)`. This depends on T009 and T012 (same file as T009). T011 must pass.

**Checkpoint**: The verification command passes, plus `restart-weapon.cy.ts` and the existing Cypress specs.

---

## Phase 5: User Story 3 – Special skill cooldown is fair and accurate (Priority: P2)

**Goal**: The game enforces the cooldown on play time, holds it during Void Blink targeting, and reports it; the HUD only displays it.

**Independent Test**: The `SkillCooldown`, `SpecialSkillSystem` and `HudLayer` specs pass, and `special-cooldown.cy.ts` passes.

### Tests for User Story 3

- [X] T014 [P] [US3] Create `tests/unit/systems/SkillCooldown.spec.ts` against `SkillCooldown` from `@/game/systems/SkillCooldown` (data-model.md "SkillCooldown"). Cases:
  - A new instance with `cooldownMs: 5000` is ready.
  - `tryActivate()` → `true` and `remainingMs === 5000`. A second `tryActivate()` → `false`, with no change.
  - `update(2000)` → 3000; `update(4000)` → 0, never negative. `update(0)` and `update(-5)` change nothing.
  - `hold()` then `update(3000)` → unchanged and `isHeld === true`; `release()` then `update(1000)` decrements. `release()` when not held is a no-op.
  - `tryActivate()` while held → `false`.
  - `reset()` → ready and not held.
  - The constructor throws for `cooldownMs <= 0`.
  Confirm it fails because the module is missing (FR-010, FR-011).
- [X] T015 [P] [US3] Create `tests/unit/systems/SpecialSkillSystem.spec.ts`. Use `createSceneStub`, `createEnemyPoolStub` and `createProjectilePoolStub` from `tests/helpers/phaserStub.ts`, and `spyOnBridge` from `tests/helpers/bridgeHelpers.ts`.
  - **Phaser mock**: extend the shared mock `tests/__mocks__/phaser.ts`, as its header asks ("add the stub rather than importing real Phaser"). Add a named export `Math` with `Clamp(value, min, max)`, because `SpecialSkillSystem` uses `import * as Phaser` and calls `Phaser.Math.Clamp` in `executeVoidBlink`. Use `globalThis.Math` inside the mock to avoid shadowing. Do not use a file-local `vi.mock("phaser")`.
  - **Stub extensions** (local to the file): `scene.tweens.add` returns `{ stop: vi.fn(), remove: vi.fn() }`, because `tearDownBlink` calls `blinkAuraTween.stop()` and `.remove()`. on the scene, `input: { once: vi.fn(), off: vi.fn() }` and `time.delayedCall: vi.fn((_ms, cb) => cb())` (Arrow Storm uses it). Give the enemy pool an `all` array and the projectile pool a `pool.all` array (read by the Void Blink velocity loop). The player stub needs `heroId`, `atk`, and a `container` with `x`, `y`, `setPosition` and a `body`.
  - **Hero config**: give the warrior a distinct `cooldownMs: 3000`, so the test proves where the length comes from. As implemented: the spec patches `getHeroConfig("warrior").specialSkill.cooldownMs` in `beforeEach` and restores it in `afterEach`. `vi.mock("@/data/heroes.config")` cannot work, because `tests/setup.ts` imports `PhaserBridge` → `RunScene` → `SpecialSkillSystem`, which loads the real config before the spec's mock registers (accepted in the B5 review).
  Cases:
  - (a) Warrior: the first `cmd:use-special-skill` emits `run:special-cooldown` `{ remainingMs: 3000, cooldownMs: 3000 }`.
  - (b) A second command before any `update` emits nothing.
  - (c) `update(50)` twice emits exactly one progress event (100 ms throttle).
  - (d) `update(3000)` emits `{ remainingMs: 0 }` once, after which the next command is accepted.
  - (e) Mage: the first command enters targeting. `update(1500)` (below the FR-020 2 s targeting limit; was `update(2000)` under the original 3 s limit) emits no progress and the cooldown stays full (held). A second command is rejected and emits nothing. Invoking the captured `input.once` pointer handler (the blink) releases the hold; a following `update(100)` emits a progress event with `remainingMs < cooldownMs`.
  - (f) `disable()` makes later commands emit nothing.
  - (g) `emitCooldownNow()` emits the current state.
  - (h) The hero comes from `player.heroId`, not `useGameState`: with `player.heroId = "archer"`, the command uses Arrow Storm (`projectiles` pool `acquire` is called).
  Confirm the cases fail for the right reason (FR-010 to FR-013).
- [X] T016 [P] [US3] Create `tests/unit/components/HudLayer.spec.ts`. Mount `HudLayer` (`@vue/test-utils`) and drive it through `phaserBridge`:
  - (a) After `run:started` `{}` and `run:special-cooldown` `{ remainingMs: 2500, cooldownMs: 5000 }`, `[data-testid="hud-special"]` shows `3s` and is not ready.
  - (b) A pointerdown in that state emits no `cmd:use-special-skill`.
  - (c) After `{ remainingMs: 0, cooldownMs: 5000 }` it is ready, and a pointerdown (`pointerType: "touch"`) emits exactly one `cmd:use-special-skill`.
  - (d) With `vi.useFakeTimers()`: after `run:special-cooldown` `{ remainingMs: 2500, cooldownMs: 5000 }`, advancing the timers 10 s leaves the button not ready and still showing `3s`. The HUD keeps no timer of its own.
  Confirm it fails against the current interval-based HUD (FR-012).
- [X] T017 [US3] Create `cypress/e2e/special-cooldown.cy.ts` (depends on T004, T005, T009 for `cmd:debug-grant-xp` and heartbeats, and T011 for the `pause-restart` test id; research R9, R11). Steps:
  1. Register a `run:special-cooldown` listener, then `cy.startRun()`. Assert the first event after `run:started` has `remainingMs: 0` (FR-013).
  2. Emit `cmd:use-special-skill` twice back to back and assert exactly one event with `remainingMs === cooldownMs` (FR-010).
  3. Emit `cmd:pause`. Phaser 4 queues `scene.pause()` until the next SceneManager step (`node_modules/phaser/src/scene/ScenePlugin.js:539-546`), so wait 2 `requestAnimationFrame` ticks in the window (a `cy.window().then` returning a Promise that resolves after two rAF callbacks; this waits on a frame signal, not a fixed delay). Then `cy.requestCooldown()` → R1, and assert `R1.remainingMs > 0`.
  4. `cy.wait(1500)`, with a comment that this is the documented FR-011 stimulus (real time passing), not a wait for game logic.
  5. `cy.requestCooldown()` → R2, and assert `R1.remainingMs - R2.remainingMs <= 34` (at most one frame at 30 fps, matching SC-004 "within one frame") and `R2.remainingMs > 0`.
  6. While still paused, check that `cmd:debug-grant-xp` is ignored (S6). Register a `run:levelup-offer` listener that sets a flag, emit the command, and assert the flag is still false in the same `.then` (bridge emits are synchronous).
  7. Emit `cmd:resume` and assert a later progress event has `remainingMs < R2.remainingMs`.
  8. Repeat steps 3–5 with a level-up offer open, triggered via `cy.forceLevelUp()` (use the skill first so it is cooling down). Assert `R1.remainingMs > 0` here too. Pick a card to close the offer.
  9. Restarted run (FR-013, S5): wait for a `run:special-cooldown` event with `remainingMs === 0` (ready). Then use the skill and assert an event with `remainingMs === cooldownMs` (so it is really cooling down). Then `cy.restartRun()`, and assert that the first `run:special-cooldown` after the new `run:started` has `remainingMs: 0`.
  10. Resumed run (FR-013, S5): use the skill, `cy.waitForHeartbeat()`, then `cy.reloadAndResume()`. Register the `run:special-cooldown` listener in `onBeforeLoad` or before the resume click, and assert that the first event after `run:started` has `remainingMs: 0`.
  Steps 9 and 10 live here, not in `restart-weapon.cy.ts` or the happy path, so the US1 and US2 checkpoints do not depend on US3 code. In step 10 too, first make sure the skill is cooling down (as in step 9). Run it and confirm it fails today.

### Implementation for User Story 3

- [X] T018 [US3] Create `src/game/systems/SkillCooldown.ts`, exactly per data-model.md: a constructor taking `cooldownMs` (throws when `<= 0`), plus `tryActivate()`, `update(deltaMs)`, `hold()`, `release()`, `reset()` and the getters `remainingMs`, `cooldownMs`, `isReady`, `isHeld`. Pure TypeScript with no Phaser or Vue imports; allocation-free. T014 must pass.
- [X] T019 [US3] Update `src/game/systems/SpecialSkillSystem.ts` and its single caller in `src/game/scenes/RunScene.ts` (depends on T003, T013, T018):
  - Remove the `useGameState` import and read the hero from `this.player.heroId`.
  - Own a `SkillCooldown` built from `getHeroConfig(this.player.heroId)?.specialSkill.cooldownMs ?? 5000`.
  - In the command handler, check in this order: not disabled → scene active → `!this.blinkActive` → `cooldown.tryActivate()`. Then dispatch the hero skill and emit `run:special-cooldown`.
  - For the Mage, call `cooldown.hold()` on activation and `cooldown.release()` in `executeVoidBlink()`. In `tearDownBlink()` (also reached from `destroy`), release if still held.
  - `update()` becomes `update(deltaMs: number)`: advance the cooldown, emit progress at most once per 100 ms of cooldown progress, and emit exactly once on reaching 0. Keep the Void Blink velocity logic unchanged. Per-frame code must be allocation-free (scalar fields only); a payload object is created only when an emit happens (≤10 Hz).
  - Add `emitCooldownNow()` and `disable()`.
  - In `RunScene.update()` (around line 655), change the call to `this.specialSkills.update(delta)`, passing the raw `delta`, not `effectiveDelta`. This keeps the build green after this task (round 3 C1).
  T015 must pass, and so must the verification command.
- [X] T020 [US3] In `src/game/scenes/RunScene.ts` (depends on T019; same file). The `update(delta)` call moved to T019.
  - (a) In `beginRun()`, call `this.specialSkills.emitCooldownNow()` right after `phaserBridge.emit("run:started", …)`.
  - (b) In `endRun()`, call `this.specialSkills.disable()` before `this.scene.pause()`.
  - (c) Inside the existing `if (import.meta.env.DEV)` block from T009, register `cmd:debug-emit-cooldown`. It returns early when `this.waitingForStart`, otherwise calls `this.specialSkills.emitCooldownNow()`, and is pushed into `this.unsubs` (FR-011, FR-013, FR-019).
  T017 must pass.
- [X] T021 [US3] Update `src/components/game/HudLayer.tsx` (depends on T003):
  - Delete `SPECIAL_SKILL_COOLDOWN_MS`, the `cooldownTimer` interval and `startSpecialCooldown`.
  - Subscribe through the existing `bridge.on` (cleaned up by `useBridge`) to `run:special-cooldown` and store `remainingMs`/`cooldownMs`. Start at the ready state `{ remainingMs: 0, cooldownMs: 1 }`, and use the same values when resetting on `run:started`/`run:ended`. Define ready as `remainingMs === 0`, not as `cooldownRatio >= 1`. In the render, derive `cooldownRatio = cooldownMs > 0 ? 1 - remainingMs / cooldownMs : 1` (never `NaN`) and seconds left `= Math.ceil(remainingMs / 1000)`.
  - `handleSpecialSkill` emits only when ready and starts no local timer. Keep resetting to ready on `run:started` and `run:ended`.
  T016 must pass.

**Checkpoint**: The verification command passes, plus `special-cooldown.cy.ts` and the existing Cypress specs.

---

## Phase 6: User Story 4 – Players never see developer tools (Priority: P2)

**Goal**: The grant buttons and DEV STATS render only when `import.meta.env.DEV` is true.

**Independent Test**: The component specs pass with DEV stubbed on and off; the quickstart §4 grep of `dist/` finds nothing.

### Tests for User Story 4

- [X] T022 [P] [US4] Create `tests/unit/components/EnhancementView.spec.ts`. With `vi.stubEnv("DEV", false)`, `EnhancementView` renders none of "+ Random Item", "+ 25 Diamonds", "+ 500 Gold"; with `vi.stubEnv("DEV", true)` all three render. Use `vi.unstubAllEnvs()` in `afterEach`, and stub heavy child components, but do NOT stub `@/components/shared/Button`: the grant labels render inside it (`EnhancementView.tsx:252-259`). Confirm the DEV=false case fails today (FR-014).
- [X] T023 [US4] Extend `tests/unit/components/HudLayer.spec.ts` (same file as T016; depends on T016). After `run:started`, "DEV STATS" is absent with `vi.stubEnv("DEV", false)` and present with `vi.stubEnv("DEV", true)`. Use `vi.unstubAllEnvs()` in `afterEach`. Confirm the DEV=false case fails (FR-015).
- [X] T024 [P] [US4] (lock) Create `tests/unit/components/PerformanceOverlay.spec.ts`: with `vi.stubEnv("DEV", false)`, mounting `PerformanceOverlay` renders no element (its Stats toggle included). Expected to pass immediately, because it locks existing behaviour (FR-015 "toggle").

### Implementation for User Story 4

- [X] T025 [P] [US4] In `src/components/meta/EnhancementView.tsx`, render the debug row (the `debugRowStyle` div with the three grant buttons) only when `import.meta.env.DEV` is true, using an inline `import.meta.env.DEV && (…)` in the JSX. Keep the handlers (plan.md "Dev-only code"). T022 must pass.
- [X] T026 [US4] In `src/components/game/HudLayer.tsx` (depends on T021; same file), render the Dev Stats Panel block (the `devPanelStyle` div) only when `import.meta.env.DEV` is true, using an inline JSX conditional. T023 must pass.

**Checkpoint**: The verification command passes.

---

## Phase 7: User Story 5 – Level-up choices feel balanced (Priority: P3)

**Goal**: The stat-boost cards apply exactly the FR-016 values, and their text matches exactly.

**Independent Test**: `skillsCatalog.spec.ts` and the LevelUpDirector specs pass.

### Tests for User Story 5

- [X] T027 [P] [US5] Create `tests/unit/data/skillsCatalog.spec.ts`:
  - For each of the 7 stat-boost cardKeys in data-model.md, assert the exact `effect` (kind and values) and `maxLevel` with `toEqual`.
  - Assert `levelDescriptions` with exact `toEqual` against the data-model.md strings, and `description === levelDescriptions[0]`.
  - Assert that `twin_fang`, `arcane_orb` and `shuriken` still have effect kind `new-weapon` and `maxLevel: 4`.
  Confirm it fails against the current values (FR-016, FR-017).
- [X] T028 [US5] Add a test to `tests/unit/systems/LevelUpDirector.spec.ts` (same file as T006; depends on T006). Constructing the director with `initialState.upgrades: ["sharper_strikes", "sharper_strikes", "rapid_fire"]` must:
  - call `player.addRunBonus` twice with `{ atk: 3 }`,
  - call `player.addRunMultiplier` once with `{ attackSpeed: 0.25 }`,
  - emit no `run:levelup-offer`.
  Confirm it fails against the current values (FR-018).

### Implementation for User Story 5

- [X] T029 [US5] Update the 7 stat-boost cards in `src/data/skills.catalog.ts` to the data-model.md effects and exact `description`/`levelDescriptions` strings. Keep `maxLevel`, `weight` and `rarity` unchanged, and do not touch the weapon cards.
  In the same task, update the three existing assertions in `tests/unit/systems/LevelUpDirector.spec.ts` that encode the old values (around lines 195 `moveSpeed: 150`, 206 `atk: 150`, 217 `attackSpeed: 2`) to `45`, `3` and `0.25`. Add a short comment: "Values per FR-016 rebalance (specs/001-rebaseline-bugfixes)". This is Constitution III: the test changes with the behaviour, with the reason stated.
  T027, T028 and the full LevelUpDirector spec must pass.

**Checkpoint**: The verification command passes.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T030 Run `npm run lint && npm run build && npm test`, `npx tsc -p cypress/tsconfig.json --noEmit` and `npx tsc -p tests/tsconfig.json --noEmit`. Record wall-clock times and the test count (SC-001).
- [X] T031 Run quickstart §4: `npm run build`, then grep `dist/assets/*.js` for `debug-grant-xp`, `debug-emit-cooldown`, `DEV STATS`, `+ Random Item`, `+ 25 Diamonds` and `+ 500 Gold`. Expect no matches; report the output (FR-007, FR-014, FR-015, FR-019, SC-005).
- [X] T032 Run `npm run test:e2e:ci` 3 times and report the pass counts and the happy-path duration (SC-001, SC-002). Run `grep -n "cy.wait(" cypress/e2e/*.cy.ts`: the only numeric wait allowed is the documented one in `special-cooldown.cy.ts` (FR-004).
- [X] T033 [P] Update `ARCHITECTURE.md` §2 "BridgeEventMap". List `run:heartbeat` (emitted on every save), `run:special-cooldown`, and the dev-only `cmd:debug-grant-xp` and `cmd:debug-emit-cooldown`. Documentation only.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (T001–T002)** → **Foundational (T003–T005)** → user-story phases → **Polish**.
- `src/game/scenes/RunScene.ts` is edited strictly in the order **T009 → T013 → T019 → T020**.
- `src/components/game/HudLayer.tsx`: **T021 → T026**. `tests/unit/components/HudLayer.spec.ts`: **T016 → T023**.
- `tests/unit/systems/LevelUpDirector.spec.ts`: **T001 → T006 → T028 → T029**.
- `cypress/support/storage.ts` (T004) → `bridge.ts`, `commands.ts` and `run-end-flow.cy.ts` (T005) → every other Cypress spec task (T007, T011, T017).
- `SpecialSkillSystem.ts`: T019 → T038. `SpecialSkillSystem.spec.ts`: T015 → T035. `special-cooldown.cy.ts`: T017 → T036. `ARCHITECTURE.md`: T033 → T041.
- `tests/__mocks__/phaser.ts` is extended in T015 only (shared by every unit spec, so the full `npm test` must stay green).

### Story dependency graph

```text
T001, T002 → T003 ─┬─ T004 → T005 (Cypress infra)
                   ├─ US1: T006 → T008 ; T007 ; T009 (after T003, T008)
                   ├─ US2: T010 → T012 ; T011 ; T013 (after T009, T012)
                   ├─ US3: T014 → T018 ; T015 → T019 (after T013) ; T016 → T021 ; T017 (after T009, T011) ; T020 (after T019)
                   ├─ US4: T022 → T025 ; T023 (after T016) → T026 (after T021) ; T024
                   └─ US5: T027, T028 (after T006) → T029
Polish: T030–T033 after all stories
FR-020: T034 → T037 ; T035 → T038 (after T037) ; T036 → T038
Cleanups: T039, T040 (independent); T041 (after T038) → T042
```

## Parallel Opportunities

- After T003: T004 → T005 (Cypress infra), T010, T014, T015, T016, T022, T024 and T027 are all independent files.
- T012 and T018 are independent new modules; T025 is independent of the HudLayer chain.
- The coordinator runs implementer batches one at a time (global workflow), so [P] marks independence for review rather than concurrent execution.

## Implementation Strategy

1. **MVP = Phases 1–3 (US1)**: a reliable green gate and a passable happy path. Validate there.
2. Then US2 → US3 → US4 → US5, with the verification command at each checkpoint.
3. Suggested implementer batches: B1 = T001–T003; B2 = T004–T005; B3 = T006–T009; B4 = T010–T013; B5 = T014–T021; B6 = T022–T026; B7 = T027–T029; B8 = T030–T033; B9 = T034–T038 (FR-020); B10 = T039–T042 (cleanups and re-check).

---

## Phase 9: Void Blink targeting time limit (FR-020, added 2026-10-11 from user testing)

**Goal**: Void Blink targeting lasts at most 3 s of play time. Without a tap, the Mage auto-blinks to a random spot inside the visible view, at least 200 px away. The aura ring shrinks as time runs out.

**Independent Test**: `pickAutoBlinkTarget.spec.ts`, the new `SpecialSkillSystem.spec.ts` cases and the new Mage case in `special-cooldown.cy.ts` pass.

### Tests for FR-020

- [X] T034 [P] [US3] Create `tests/unit/util/pickAutoBlinkTarget.spec.ts` against `pickAutoBlinkTarget` from `@/game/util/pickAutoBlinkTarget`, which does not exist yet (data-model.md "Void Blink auto-target", research R12). Use a seeded deterministic `random` (for example a small LCG or a fixed array of values); do not use `Math.random`. Views use `{ left, right, top, bottom }`, where "top" is the smaller y (Phaser's y axis points down). Unless a case says otherwise, clamp is 1450 and minDistance is 200. Cases:
  - (a) Phone view 390×844 centred on the hero at (0, 0), margin 24, clamp 1450, minDistance 200. For 50 different seeds, every result lies inside the view inset by the margin and is at least 200 px from the hero.
  - (b) Same inputs and seed → same result (deterministic).
  - (c) Hero **outside** the allowed rectangle: hero at (1480, 0), view `{ left: 1110, right: 1500, top: -422, bottom: 422 }` (camera pinned at the world edge), margin 24, clamp 1450. For 50 seeds every result has x in [1134, 1450], y in [-398, 398], and is at least 200 px from the hero.
  - (d) Tiny view where no spot 200 px away fits: view `{ left: -50, right: 50, top: -50, bottom: 50 }`, margin 24, hero at (10, 5). For 20 seeds, the result lies inside the inset view [-26, 26] × [-26, 26], and it equals the 16th candidate computed from that seed's random sequence (no qualifying candidate, so the last random sample is returned).
  - (e) Empty inset rectangle (view 40×40, margin 24): the result is inside the un-inset view.
  - (f) A `random` that always returns 0.5 on the phone view centred on the hero, so every candidate is the hero's own position: the helper stops after 16 samples (no infinite loop; `random` called exactly 32 times) and returns the view centre (0, 0).
  - (g) Last fallback: a view entirely outside the clamp (for example `{ left: 1460, right: 1500, top: 0, bottom: 40 }`): the result is the hero position clamped to ±1450.
  Confirm it fails because the module is missing.
- [X] T035 [US3] Update `tests/unit/systems/SpecialSkillSystem.spec.ts` for FR-020.
  - **Shared setup:** first extend `makeSystem` itself, because existing tests now call `update()` during targeting. Give the aura graphics stub a `setScale` spy, and give the scene `cameras.main.worldView` as `{ left: -195, right: 195, top: -422, bottom: 422 }` around the player. Restore any `Math.random` spy in `afterEach` (`vi.restoreAllMocks()`); `vitest.config.ts` has no `restoreMocks`.
  - **Existing test (e)** now stays below the limit (`update(2000)` instead of `update(10000)`), so it still proves that a second command is rejected *while targeting is open*. Add the comment "FR-020: targeting is capped at 3 s (specs/001-rebaseline-bugfixes)" as the stated reason (Constitution III). The T015(e) text above is already updated.
  - **New `describe("Void Blink time limit")` block**, using `vi.spyOn(Math, "random")` for determinism:
    - (a) (lock) Mage activation, then `update(2999)` in pieces (for example 2000 + 999): no teleport (`player.container.setPosition` not called), the cooldown is still held, and no progress event is emitted.
    - (b) One more `update(1)`: the blink fires once. `setPosition` is called with a point at least 200 px from the pre-blink position and inside `worldView`. `input.off` is called with the pointer handler. The next `update(100)` emits a progress event with `remainingMs < cooldownMs`.
    - (c) (lock) A tap (the captured `input.once` handler) after 1000 ms fires the blink at the tapped point. Any later `update(5000)` causes no second teleport (`setPosition` called exactly once).
    - (d) The aura scale shrinks steadily. The aura is the first `scene.add.graphics()` result after activation, so `makeSystem` overrides `add.graphics` to return a stub with a `setScale` spy. The last `setScale` call after a total of `update(1500)` is 0.625, after `update(2999)` it is `toBeCloseTo(0.25025)`, and no call is ever below 0.25.
    - (f) The auto-blink blast lands at the target (US3-6): an enemy stub with an `applyDamage` spy placed at the auto-target point is damaged when the auto-blink fires.
    - (e) (lock) Only `update` deltas count, not wall-clock time (the paused scene does not call `update`). Use `vi.useFakeTimers()`: activation, `update(2000)`, then `vi.setSystemTime(Date.now() + 10_000)`, then `update(999)` → still no teleport. Restore real timers afterwards.
  Cases (a), (c) and (e) lock behaviour that already holds and pass immediately; they guard against a wrong implementation of T038. Confirm that (b) and (d) fail for the right reason (no auto-blink and no `setScale` today).
- [X] T036 [US3] Add two Mage cases to `cypress/e2e/special-cooldown.cy.ts` (FR-020, SC-007). Neither uses a numeric `cy.wait` except the documented `PAUSED_REAL_TIME_MS` stimulus.
  - **Auto-blink:**
    1. `cy.startRun({ heroId: "mage" })`, and record `@startSnapshot.heroPosition`.
    2. Register one listener before emitting. It records `Date.now()` *inside* the listener for the first `run:special-cooldown` with `0 < remainingMs < cooldownMs`, and sets a failure flag if a `run:levelup-offer` arrives during the window (a natural level-up pauses the scene).
    3. Record `Date.now()` and emit `cmd:use-special-skill`.
    4. Wait (timeout 15000) for the recorded timestamp, asserting inside the retrying wait that the level-up flag is not set, so a natural level-up fails at once with "level-up during targeting". Then assert elapsed ≥ 2900 ms. There is no upper bound: Phaser's game time can run slower than wall time (frame-delta cap while unfocused or after start), and the exact 3 s limit is proven by T035.
    5. `cy.waitForHeartbeat()` and assert `heroPosition` is at least 150 px from the recorded one. The idle hero can be nudged by enemy contact, so the E2E bound is loose; the exact 200 px rule is proven by T034 and T035(b).
  - **Pause freezes the targeting window** (spec edge case):
    1. Mage run, register the same listener, emit `cmd:use-special-skill`, then emit `cmd:pause` and wait 2 animation frames.
    2. `cy.requestCooldown()` shows `remainingMs === cooldownMs` (held).
    3. `cy.wait(PAUSED_REAL_TIME_MS)`, the documented stimulus.
    4. `cy.requestCooldown()` is still full and no blink has fired (no recorded timestamp).
    5. Emit `cmd:resume`, then wait for the auto-blink event as above. Assert the elapsed time since activation is ≥ 2900 + `PAUSED_REAL_TIME_MS` − 100 ms.
  Run them and confirm they fail today: no auto-blink, so the waits time out.

### Implementation for FR-020

- [X] T037 [US3] Create `src/game/util/pickAutoBlinkTarget.ts`, a pure function exactly per data-model.md and research R12: 16 candidate samples, the last-candidate fallback, and the empty-rectangle fallbacks. Use type-only imports, no Phaser or Vue imports, and an English doc comment. T034 must pass.
- [X] T038 [US3] Update `src/game/systems/SpecialSkillSystem.ts` (depends on T037). Add `BLINK_TARGETING_LIMIT_MS = 3000`, `BLINK_AUTO_MIN_DISTANCE = 200`, `BLINK_AUTO_VIEW_MARGIN = 24` and `BLINK_AURA_MIN_SCALE = 0.25` next to the other `BLINK_*` constants.
  - In `update(deltaMs)`, after `advanceCooldown` and while `blinkActive`, advance a scalar targeting-time field by the raw delta. Set the aura scale to `BLINK_AURA_MIN_SCALE + (1 - BLINK_AURA_MIN_SCALE) * (1 - elapsed / limit)`, clamped to at least `BLINK_AURA_MIN_SCALE`.
  - When the time reaches the limit:
    - remove the pointer handler (`scene.input.off("pointerdown", handler)`);
    - compute a target with `pickAutoBlinkTarget` from `scene.cameras.main.worldView` (`left`/`right`/`top`/`bottom`), `WORLD_CLAMP`, the player position and `Math.random`;
    - call `executeVoidBlink(x, y)` and **return**, so the blink velocity scaling does not run that frame.
  - `tearDownBlink()` resets the targeting time and already removes the pointer handler, so the explicit `input.off` on timeout is optional (keep one of the two). Read `Math.random` at the moment of the auto-blink, so a test spy takes effect. Update the `update()` doc comment to mention the time limit and the aura shrink.
  - Per-frame work stays allocation-free. The helper's allocation and the blink VFX happen once per auto-blink (recorded in Complexity Tracking). The aura's existing alpha-pulse tween stays.
  T035 and T036 must pass, along with all existing Void Blink tests.

**Checkpoint**: The verification command passes, plus `special-cooldown.cy.ts`.

---

## Phase 10: Review cleanups (from the B7/B8 review, added 2026-10-11)

- [X] T039 [P] In `src/components/game/HudLayer.tsx`, replace the inline IIFE in the DEV STATS branch with a `computed<CharacterStats>(() => runStats.value ?? gearStats.value)` declared in `setup()`. Read it as `devStats.value` inside the `import.meta.env.DEV && (…)` branch (Constitution IV prefers `computed()`). The production build must still not track or evaluate it, which holds because a computed is lazy. `HudLayer.spec.ts` must pass, and the quickstart §4 grep must stay clean.
- [X] T040 [P] In `cypress/support/commands.ts`, reword the `restartRun` doc comment: any heartbeat saved after the first frame, timer or level-up, has `elapsedTime > 0`, while only `beginRun()` saves at 0. Comment only.
- [X] T041 In `ARCHITECTURE.md` §2, reword the `cmd:use-special-skill` line to "ignored unless the skill is ready (run active, no Void Blink targeting open, cooldown at 0)". Also add to the `run:special-cooldown` line that the Mage hold lasts at most 3 s of play time (FR-020). Documentation only. Depends on T038 for the FR-020 wording.
- [X] T042 Re-run the Polish checks: the verification command, both `tsc` checks, the quickstart §4 production grep, and `npm run test:e2e:ci` **3 times** (SC-001: 3 of 3 must pass, since FR-020 adds timing-sensitive Cypress cases). Also re-run `grep -n "cy.wait(" cypress/e2e/*.cy.ts` (FR-004: only the documented paused-time stimulus is allowed) and report the happy-path duration (SC-002). Report the results and durations.

---

## Phase 11: Shorter Void Blink window and HUD test gap (from user testing, added 2026-10-11)

**Goal**: After manual testing, the user shortened the Void Blink targeting window from 3 s to 2 s (FR-020, SC-007, US3-6 now say 2 seconds). This supersedes the 3 s / 3000 ms values in the Phase 9–10 task text above. It also closes the test gap found in the B10 review: the DEV STATS panel's live-run-stats-over-gear-stats priority is not tested.

- [X] T043 [US3] Update the FR-020 tests for the 2 s window, test-first, before T044.
  - `tests/unit/systems/SpecialSkillSystem.spec.ts`:
    - Existing test (e) (second command rejected while targeting is open): use `update(1500)` instead of `update(2000)` so it stays below the limit, and change its comment to "FR-020: targeting is capped at 2 s (specs/001-rebaseline-bugfixes)".
    - `describe("Void Blink time limit")`: (a) `update(1999)` in pieces (for example 1000 + 999) → no teleport, cooldown still held, no progress event; (b) one more `update(1)` → the auto-blink fires (same assertions as before); (d) the last `setScale` after a total of `update(1000)` is 0.625 and after `update(1999)` is `toBeCloseTo(0.250375)`, never below 0.25; (e) fake timers: `update(1500)`, `vi.setSystemTime(Date.now() + 10_000)`, `update(499)` → still no teleport. Update the test names from 3000 ms to 2000 ms. (c) and (f) need no change unless their deltas cross the new limit by accident.
  - `cypress/e2e/special-cooldown.cy.ts`: `MIN_TARGETING_ELAPSED_MS = 1900`, and the comment and test title say 2 s. The pause case's bound stays `MIN_TARGETING_ELAPSED_MS + PAUSED_REAL_TIME_MS - 100`.
  - Confirm that the updated (b) and (d) fail against the current 3000 ms constant for the right reason. The Cypress change cannot fail first, because the E2E has no upper bound (the exact limit is proven by the unit tests), so it is a (lock).
- [X] T044 [US3] In `src/game/systems/SpecialSkillSystem.ts`, set `BLINK_TARGETING_LIMIT_MS = 2_000` (depends on T043). Change nothing else in its logic. In `ARCHITECTURE.md` §2, change "at most 3 s of play time" to "at most 2 s of play time" on the `run:special-cooldown` line. T043 must pass, along with all existing Void Blink tests.
- [X] T045 [P] (lock) In `tests/unit/components/HudLayer.spec.ts`, `describe("HudLayer developer stats panel")`, add a case with `vi.stubEnv("DEV", true)`: the ATK pill shows the gear-only value before any `run:stats-changed`. After `phaserBridge.emit("run:stats-changed", …)` with a full `CharacterStats` whose `atk` is a distinctive value (for example 987), the ATK pill shows 987. After `run:ended`, it falls back to the gear-only value. Find the ATK pill by its label text; do not add a test id to production code. It passes immediately because it locks existing behaviour. To prove it guards the priority, temporarily swap the operands of the `??` in `devStats` (`HudLayer.tsx`), confirm the new case fails, then restore the original line exactly.
- [X] T046 Re-run the Polish checks, as in T042: the verification command, both `tsc` checks, the quickstart §4 production grep, `grep -n "cy.wait(" cypress/e2e/*.cy.ts`, and `npm run test:e2e:ci` **3 times** (SC-001: 3 of 3 must pass). Report the results and durations, including the happy-path duration (SC-002).

**Checkpoint**: The verification command passes, plus 3 of 3 E2E runs.
