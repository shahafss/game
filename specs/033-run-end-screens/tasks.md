---

description: "Task list for feature 033: run end and run screens"
---

# Tasks: Run end and run screens

**Input**: Design documents from `specs/033-run-end-screens/`

**Prerequisites**: plan.md, spec.md (approved 2026-11-14), research.md (R1–R8), data-model.md,
contracts/ui-behaviour.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first). Each task first writes or updates its tests and
sees them fail for the right reason, then changes the code. A test that encodes the old behaviour is updated in the
task that changes the behaviour, with the reason in the test name or a comment ("feature 033: …"). Examples of old
behaviour: Right beating Left, the result header following the device's victory flag, a pause-menu Surrender
reported as `death`. No test is skipped, weakened or deleted.

**Gates for every task**: `npm run lint && npm run build && npm test`. Add `npm run typecheck:tests` when a task changes
`tests/`, and `npm run typecheck:cypress` when it changes `cypress/`. A task that edits `src/types/events.ts` also runs
`npm run verify:server` (the server's generated shared copy follows it, research R7). Run the commands one after
another, each with a timeout; never start a watch-mode or dev-server command. Cypress specs run headless with the self-terminating command
`npx start-server-and-test dev http://localhost:5173 "cypress run --spec <spec>"` (it starts and stops Vite itself;
`npm run test:e2e:ci -- --spec` does not pass the flag through) against the local API server described in CLAUDE.md
(rebuilt after T004). The coordinator starts that server
before batch 1 (US1) and keeps it up for T002, T003, T008 and T016. Implementers never start it; if it is down, they
say so. US1 runs in two batches: 1a (T001, T004, server only) and 1b (T002 → T003). Between them the coordinator rebuilds the server (`npm --prefix server run build`) and restarts it, so the E2E runs against the new surrender rule. US1's checkpoint is met only once T002's spec has failed before T003 (on `outcome: "death"`) and passed after it (constitution III). No git changes; the user commits.

**House rules**:
- UI: TSX `defineComponent` with named exports, no template directives, `@emotion/css` object notation with styles at
  the bottom of the file, `rem` units, colours from `src/styles/tokens.ts` or the file's existing constants, no
  semicolons.
- Every `bridge.on` goes through `useBridge` in Vue (automatic cleanup).
- `import type` for type-only imports.
- Phaser code imports nothing from Vue (constitution I).
- FR-012: change nothing beyond the task.

**Wording (exact)**: badges `★ VICTORY!`, `☠ RUN ENDED`, `🏳 SURRENDERED`, `⏳ SAVING`; titles `Stage Cleared`, `Battle
Report` (contract C3).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story (US1–US3 in spec.md)
- **[USER]**: a step only the user does

---

## Phase 1: Setup

- [X] T001 Record the baseline: run `npm run lint && npm run build && npm test` and `npm run verify:server` on the
  untouched branch, and write the pass counts in the task report (no file changes)

---

## Phase 2: User Story 1 - Surrender means the same everywhere (Priority: P1) 🎯 MVP

**Goal**: the pause menu's confirmed Surrender is reported as `surrender`, and the server treats every surrender
exactly like a death: best time, rewards, items and history entry (FR-001–FR-003, FR-002 revised 2026-11-15).

**Independent Test**: as a fresh guest, play about 5 s, pause, Surrender, confirm. The end request says `surrender`, the
response's `outcome` is `surrender`, and the server's `bestStageTimeMs` equals the run's accepted stage time.

- [X] T004 [US1] Runs before T002 and T003 (batch 1a). Server: a surrender counts exactly like a death (FR-002 revised
  2026-11-15, research R1). Test first in `server/test/runEnd.spec.ts`: in `describe("surrender")` rewrite "grants only
  the kill gold and the XP of the stage time, and leaves the best time" and "does not change the best stage time or
  unlock stages, even late in the stage"; in `describe("caps")` update "keeps a surrender a surrender when its stage
  time is cut" (~line 1116-1135; its `bestStageTimeMs` must now be the allowed time); fix the file header comment
  (~lines 31-32). Assert the death behaviour and add a 0-gold case:
  - a surrender raises `bestStageTimeMs` to the accepted stage time (and keeps a higher existing one);
  - it writes a `run_end` ledger row with `goldDelta` = kill gold and `details.outcome: "surrender"` (no
    `run_surrender` row);
  - a surrender with 0 kill gold and at least 1 s of stage time still writes that `run_end` row, like a death, and a
    guest has progress afterwards (`hasProgress` true, as a death gives);
  - XP is `heroXpForRun(stageTimeMs, false) × xpFactor` (as today); no stage is unlocked and the highest cleared
    stage doesn't change, even late in the stage;
  - `runs.endReason` and the returned `result.outcome` stay `"surrender"`; the claims-total tests stay as they are.
  See them fail, then in `server/src/runs/runs.service.ts`, private `finish` (~lines 315-360), remove the
  `isSurrender` branches: the best time is
  `Math.max(state.bestStageTimeMs, stageTimeMs)` for every outcome; the ledger condition is
  `killGold !== 0 || stageTimeMs >= 1000` with reason `run_end` for every outcome; update the comments ("Rewards. A
  death and a surrender are treated the same; only a victory unlocks…"), plus the `end` JSDoc (~lines 217-218,
  `applySurrender`) and the comment at ~lines 348-350. Do not change the schema, the `run_surrender`
  enum value, migrations, DTOs, routes or `end-caps.ts`. Check `server/test` for other tests asserting the old
  surrender rule (grep `surrender`) and update them the same way. Run `npm run verify:server`.

- [X] T002 [US1] Write the failing E2E regression test in `cypress/e2e/run-end-flow.cy.ts`: a new `it` (fresh guest,
  best time 0) starts a run, waits until the stage clock (`data-testid="hud-timer"`) shows at least 3 s, pauses, and calls `cy.surrenderFromPause()`.
  It spies on `POST /runs/*/end` with `cy.intercept` (pass-through) and asserts the request body's `outcome` is
  `"surrender"` and the response's `result.outcome` is `"surrender"`. After Continue, it asserts `cy.playerState()`
  has `bestStageTimeMs` equal to the response's `result.stageTimeMs` (and greater than 0): a surrender records the
  best time like a death (FR-002 revised). Reuse the file's existing helpers. The result screen's button is
  `data-testid="run-result-return"`. Today the test fails on the outcome (`death`). Run `npm run typecheck:cypress`, run the spec, and report the failure you see.
- [X] T003 [US1] Make `run:ended` carry the outcome (research R1, data-model §1, contract C1–C2):
  - in `src/types/events.ts`, replace `victory: boolean` with `outcome: RunEndOutcome` (`import type` from
    `@/types/api`), and update the doc comments of `run:ended` and `cmd:end-run` ("sent only by the pause menu's
    confirmed Surrender; ends the run as `surrender`");
  - in `src/game/scenes/RunScene.ts`, change `endRun(victory: boolean, died = false)` to
    `endRun(outcome: RunEndOutcome, died = false)`: HP 0 → `endRun("death", true)`; the victory collection's
    `onDone` and DEV `cmd:debug-trigger-victory` → `"victory"`; the `cmd:end-run` listener → `"surrender"`; and
    `heroXpForRun(stageTimeMs, outcome === "victory")`. Update the class header comment (lines ~186-190);
  - in `src/composables/useRunSync.ts` `handleRunEnded`, set `outcome: event.outcome` in `pendingEnd`. Until T007,
    keep `RunSyncResult.victory` filled as `event.outcome === "victory"`;
  - in `useRunSync.ts` `finishEndDelivered`, publish `phase: "saved"` whenever the shown result is in its `saving`
    phase and `surrenderWaiting` is false, whatever the outcome (research R1, "Publishing the result"). Today it
    skips every `surrender`, which would leave a pause-menu Surrender on "Saving" forever. The "results saved"
    notice rule is unchanged;
  - in Cypress, switch the three `run:ended.victory` assertions to `outcome`: `cypress/e2e/hero-art.cy.ts:90` →
    `"death"`, `hero-art.cy.ts:119` → `"surrender"`, `cypress/e2e/run-loot.cy.ts:628` → `"victory"`.

  Tests first:
  - `tests/unit/game/RunSceneCapture.spec.ts` and/or `tests/unit/game/runSceneDeath.spec.ts`: death → `"death"`,
    `cmd:end-run` → `"surrender"`, victory → `"victory"`, with the XP unchanged;
  - `tests/unit/composables/useRunSync.spec.ts`: a `run:ended` with `outcome: "surrender"` persists and sends
    `pendingEnd.outcome === "surrender"`. Once that report is delivered, `lastRunResult.phase === "saved"` with the
    result, and no "results saved" notice is set. The Resume dialog's `surrenderRun` still publishes no result;
  - switch every other `run:ended` payload in `tests/unit/**` from `victory: true|false` to the matching `outcome`
    (`useGameplaySync`, `HudLayer`, `GroundTooltip`, `PauseOverlay`, `RunResultModal`, `VoidBlink` specs and any
    others the type checker lists).

  Gates plus `npm run typecheck:tests`, `npm run typecheck:cypress` and `npm run verify:server`. Run T002's spec; it
  must pass now (T004 is already done and the coordinator has restarted the server with it).

**Checkpoint**: both Surrender buttons report `surrender`; the result screen still looks as before.

---

## Phase 3: User Story 2 - The result screen tells the truth (Priority: P1)

**Goal**: the badge and title come from the server's outcome; neutral badge while saving (FR-004–FR-006).

**Independent Test**: a victory, a death, a surrender and a refused victory each show the header in contract C3.

- [X] T005 [P] [US2] Create `src/components/game/resultHeading.ts` with `resultHeadingOf(outcome: RunEndOutcome):
  ResultHeading`. `ResultHeading = { badge: string; title: string; tone: "victory" | "defeat" | "surrender" }`. Also
  export a `SAVING_BADGE = "⏳ SAVING"` constant. The exact table is in data-model §5: victory `★ VICTORY!` /
  `Stage Cleared` / victory; death `☠ RUN ENDED` / `Battle Report` / defeat; surrender `🏳 SURRENDERED` /
  `Battle Report` / surrender. Write `tests/unit/components/resultHeading.spec.ts` first (a table over all three
  outcomes). Gates plus `npm run typecheck:tests`.
- [X] T006 [US2] Depends on T003 and T005. Rebuild the header of `src/components/game/RunResultModal.tsx` (research
  R2, contract C3):
  - **saving phase:** one badge element `data-testid="run-result-badge"` with `data-tone="saving"` and text
    `⏳ SAVING` in a dim neutral style (new `savingBadgeStyle`, built like the existing badge styles), no title, then
    today's `run-result-saving` line;
  - **saved phase:** the badge from `resultHeadingOf(published.result.outcome)` with `data-tone` set to the tone, and
    the `h2` title gets `data-testid="run-result-title"`;
  - **styles:** victory and defeat keep today's styles; surrender gets a new `surrenderBadgeStyle` (parchment text,
    the panel's dark fill, a muted border: `colors.parchment`, `colors.bgPanel`, `colors.border` or the closest
    existing tokens);
  - nothing else in the modal changes; the `saving` → `saved` switch keeps the same panel (same `seq`, no
    hide/reopen).

  Tests first in `tests/unit/components/RunResultModal.spec.ts`:
  - saving shows `⏳ SAVING` and no victory or defeat badge, even when the device reported a victory;
  - each server outcome shows its badge and title;
  - **a refused victory:** `run:ended` with `outcome: "victory"`, then a result with `outcome: "death"` and
    `capped: true`, shows `☠ RUN ENDED`, `Battle Report` and the "couldn't be fully verified" line;
  - existing tests that expected the header to follow the device's flag are updated, with the reason.

  Gates plus `npm run typecheck:tests`.
- [X] T007 [US2] Depends on T006. In `src/composables/useRunSync.ts`, remove `victory` from `RunSyncResult` and from
  the value `handleRunEnded` publishes (data-model §3). Its other reader, `src/components/meta/GuestReminder.tsx:26`,
  arms the reminder on `result?.phase === "saved" && result.result?.outcome === "victory"`. Tests first in
  `tests/unit/components/GuestReminder.spec.ts`: a server victory arms it; a refused victory (device victory, server
  `death`) does not; a `saving` → `unavailable` result (deferred) does not (plan gate decision 3); its `RunSyncResult` fixtures drop `victory`. Update the `tests/unit/composables/useRunSync.spec.ts`
  expectations that listed `victory`. Gates plus `npm run typecheck:tests`.
- [X] T008 [US2] Depends on T002, T006. E2E in `cypress/e2e/run-end-flow.cy.ts`:
  - T002's surrender test also asserts `[data-testid="run-result-badge"]` reads `🏳 SURRENDERED` and
    `[data-testid="run-result-title"]` reads `Battle Report`;
  - a new `it` for a **refused victory**: `cy.intercept("POST", "**/runs/*/end", …)` passes the request through and
    rewrites the response's `result.outcome` to `"death"` and `result.capped` to `true`. The run is ended with the existing DEV victory command
    `cy.triggerVictory()` (it emits `cmd:debug-trigger-victory`). Assert `☠ RUN ENDED`, `Battle Report` and `[data-testid="run-result-capped"]`.

  Check that `cypress/e2e/run-loot.cy.ts` "keeps the Stage Cleared title …" still holds (a real dev victory). Run
  `npm run typecheck:cypress` and the spec.

**Checkpoint**: US1 and US2 together: decisions #4 and #5 done.

---

## Phase 4: User Story 3 - Controls and run screens belong to the run (Priority: P2)

**Goal**: joystick only in an unpaused run, keys + joystick summed, run screens close at any run end (FR-007–FR-010).

**Independent Test**: lobby touches do nothing; keys + joystick move along their sum; a forced end (failed restart,
ended elsewhere) leaves no pause menu or level-up screen over the lobby.

- [X] T009 [P] [US3] In `src/game/input/InputAdapter.ts`, `readVector` sums the inputs (research R4, contract C5):
  - `x = joystick.x + (right ? 1 : 0) − (left ? 1 : 0)`, and `y` the same with down and up;
  - if the length is above 1, scale the vector to length 1;
  - it still writes into `out` and allocates nothing;
  - fix the doc comment.

  Tests first in `tests/unit/game/InputAdapter.spec.ts`: every row of contract C5's table. Replace the old
  "right beats left" expectation, with the reason stated (feature 033, decision #14). Gates plus
  `npm run typecheck:tests`.
- [X] T010 [US3] Depends on T003 (same files). Add `"run:joystick-enabled": { enabled: boolean }` to `BridgeEventMap`
  in `src/types/events.ts`, with a doc comment that states the rule in data-model §2. In `src/game/scenes/RunScene.ts`,
  emit it:
  - `{ enabled: true }` right after `run:started` when `!this.pauseReasons.paused`;
  - in `onPauseTransition`, `{ enabled: !this.pauseReasons.paused }` while `!this.runEnded && !this.waitingForStart`
    (the hook runs after the reason set changed);
  - `{ enabled: false }` in `endRun`, before `run:ended`;
  - `{ enabled: false }` in `shutdown`, after the double-run guard (`RunScene.ts:~2281`) and before
    `this.input$?.destroy()`, so it fires once per teardown.

  Never emit it per frame. Tests first (research R3, "Test harness"; `RunScenePauseReasons.spec.ts` can't see
  RunScene's emits):
  - the start emit in `tests/unit/game/runSceneObstacles.spec.ts`, whose `createBeginRunProbe` (lines ~491-546) runs
    `beginRun` to the end. Add `pauseReasons: { paused: false }` to that probe;
  - pause transitions, end and shutdown in `tests/unit/game/RunSceneCapture.spec.ts`, with its bare-prototype probe:
    a player pause, resume, a level-up pause, end (`false` before `run:ended`), shutdown;
  - `tests/unit/game/runSceneDeath.spec.ts`: its `buildProbe` (lines ~767-784 call `onPauseTransition()`) gets a
    `pauseReasons` from `createPauseReasons()`.

  The probe additions are setup changes; no assertion is weakened. Gates plus `npm run typecheck:tests` and `npm run verify:server`.
- [X] T011 [US3] Depends on T010. In `src/components/game/JoystickOverlay.tsx`, gate the joystick (research R3,
  contract C4):
  - add `enabled = ref(false)`, set from `run:joystick-enabled` through `useBridge`;
  - `handleDown` returns early unless `enabled.value && inRun.value` (`useRunSession().inRun`);
  - when the event says `false`, call `resetAll()`;
  - a touch that started while disabled stays ignored until it is lifted: `handleDown` returns early, so no move
    listeners are attached. Don't add pointer tracking for disabled touches.

  Tests first in a new `tests/unit/components/JoystickOverlay.spec.ts` (happy-dom; dispatch `PointerEvent`s with
  `pointerType: "touch"` on `document`, and spy on `cmd:apply-joystick`):
  - inert at mount, inert with `inRun` false, inert after `enabled: false`;
  - works with `enabled: true` and `inRun` true;
  - a live joystick is reset (one zero vector, ring hidden) on `enabled: false`.

  Gates plus `npm run typecheck:tests`.
- [X] T012 [P] [US3] Create `src/composables/useRunOver.ts` exporting `onRunOver(callback: () => void): void`, used
  inside a component's `setup` (research R5, data-model §7). It calls `callback` on the bridge's `run:ended` (through
  `useBridge`) and when `useRunSession().inRun` changes from `true` to `false` (a `watch` with the default flush, never `flush: "sync"`: `startRun()` sets `inRun` false then true in one tick, and a sync watcher would fire on every run start; stopped `onUnmounted`). Add a test that `startRun()` during a run does not fire the callback.
  Tests first in a new `tests/unit/composables/useRunOver.spec.ts`:
  - it fires on `run:ended`, and on `inRun` true → false;
  - it doesn't fire on false → true;
  - nothing fires after unmount.

  Gates plus `npm run typecheck:tests`.
- [X] T013 [US3] Depends on T003, T012. Close the run screens on run over (research R5, contract C6):
  - `src/components/game/PauseOverlay.tsx`: call `onRunOver` to set `visible = false`, `confirmingSurrender = false`
    and `restartError = null`. In `handleRestart`, set `restartError` after the `await` only while
    `useRunSession().inRun.value` is still true, because a failed start has already left the run (research R5,
    ordering trap). Remove its own `run:ended` listener (`onRunOver` covers it). Keep `run:resumed` and
    `run:started`;
  - `src/components/game/LevelUpModal.tsx`: call `onRunOver` to set `visible = false`, `chestMode = false`,
    `chestClosing = false` and `pickedCardId = null`, and to clear the entrance, pick and chest-exit timers without
    emitting their commands.

  Tests first:
  - setup change in `tests/unit/components/PauseOverlay.spec.ts`: call `useRunSession().startRun()` in the shared
    setup (`beforeEach` or `mountPaused`) and `useRunSession().endRun()` in `afterEach` (the composable is a module
    singleton). Otherwise the existing "keeps the overlay and shows the reason when the run could not be restarted"
    test (lines ~384-393) fails under the new `inRun` guard. The behaviour it tests is unchanged. The `inRun`
    watcher runs asynchronously, so assertions after `endRun()` wait for `await nextTick()`;
  - `tests/unit/components/PauseOverlay.spec.ts`: open the pause menu and the Surrender question, then set `inRun`
    false (through `useRunSession().endRun()`), and the menu and question are gone. The same with `run:ended`. A
    failed restart whose `restartRun` mock calls `useRunSession().endRun()` before it resolves `{ ok: false }` leaves
    no `pause-restart-error` at the next run's `run:paused`;
  - `tests/unit/components/LevelUpModal.spec.ts`: an open offer, a pick mid-animation and a chest mid-Continue all
    close on run over, and no `cmd:select-levelup-card` / `cmd:close-skill-chest` is emitted after;
  - `tests/unit/components/ReconnectingOverlay.spec.ts`: with `connectionLost` set, `useRunSession().endRun()` hides
    it (no code change expected; if this fails, report it instead of changing the component).

  Gates plus `npm run typecheck:tests`.
- [X] T014 [US3] Depends on T007 (same file). In `src/composables/useRunSync.ts` `abandonForAccountSwitch`: when the
  path that is not paused for an ended session found a live run, it also calls `returnToLobby()`. Capture
  `liveRun !== null` at entry, before the function sets `liveRun = null` (line ~1193), and call `returnToLobby()`
  inside the `finally`, after the cleanup `if` (the `try` has early `return`s, so code after the `try/finally` would be skipped), guarded by the captured live-run flag and only when no newer run has started meanwhile (`liveRun === null` at that point). The `pausedForEndedSession` path already does. Tests first in
  `tests/unit/composables/useRunSync.spec.ts`: an account switch with a live run leaves `inRun` false and emits
  `cmd:return-to-lobby`; one without a live run doesn't. Also add or confirm one test per forced end that ends with
  `inRun` false: restart abandon succeeds but start fails, ended elsewhere, and an account switch while the run is
  paused for an ended session (SC-006). The restart and ended-elsewhere tests also assert the lobby notice is set as
  today (FR-010). Gates plus `npm run typecheck:tests`.

**Checkpoint**: decision #14 done; all three stories work independently.

---

## Phase 5: Polish & Cross-Cutting

- [X] T015 Add the "033 Run end and run screens" entry to `docs/unity-rewrite/inventory/12-changes-since-inventory.md`,
  in the 032 entry's style. Affects: 01-run-loop, 06-in-run-ui, 08-server-contract, 09-state-persistence. Lines:
  - 01 O1 and 09 #4: both Surrender buttons report `surrender`, and the server treats a surrender exactly like a death
    (best time, rewards, items, a `run_end` ledger row; `run_surrender` no longer written); only the result badge
    differs;
  - 08 (server contract): behaviour 76 and the formulas at ~lines 291, 431-432 of `08-server-contract.md` (best time
    "not on surrender", `bestStageTimeMs = surrender ? old : max(...)`, the `!surrender` ledger condition) no longer
    hold: a surrender follows the death rules. Also correct those lines in `08-server-contract.md` itself;
  - 06 #1: the badge and title come from the server outcome, with `⏳ SAVING` while saving and `🏳 SURRENDERED` for
    a surrender;
  - 06 #2: run screens close at any run end;
  - 06 #3: the joystick only in an unpaused run;
  - 06 #4: input summed and clamped, opposite keys cancel;
  - the bridge change: `run:ended.outcome` and the new `run:joystick-enabled`;
  - Rules pack: unchanged.

  Update the Unity decision record for #4 so the rewrite does the same: `docs/unity-rewrite/inventory/00-index.md`
  decision 4 (add "Revised 2026-11-15 (feature 033): a surrender counts exactly like a death on the server; only the
  result badge differs"), and in `docs/unity-rewrite/architecture.md` the decision-table row "Surrender reports
  `surrender` from both buttons" and the "Not needed: any server change for decisions … #4 (the server already accepts
  `surrender`)" note (the server change is done by feature 033).

  In the 032 entry, change "The outcome is unchanged until feature 033." to "The outcome changed in feature 033."
  Also update `ARCHITECTURE.md`: line ~126 `endRun(true)` → `endRun("victory")`; line ~162 "Surrender: UI emits
  `cmd:end-run` → … (`endRun(false)`)" → ends the run as `surrender` (`endRun("surrender")`). Add one line for
  `run:joystick-enabled` (the joystick works only while a run is going and unpaused).
- [X] T016 Full verification:
  - `npm run lint && npm run build && npm test`, `npm run typecheck:tests`, `npm run typecheck:cypress` and
    `npm run verify:server`; compare the counts with T001;
  - with the local server up (CLAUDE.md), run headless: `run-end-flow.cy.ts`, `accounts.cy.ts`,
    `enhancement.cy.ts`, `hero-art.cy.ts`, `hero-leveling.cy.ts` and `run-loot.cy.ts` (the specs that use
    `surrenderFromPause` or result titles);
  - report each spec's result. Flaky failures: at most 5 single-file reruns with a hard timeout, then report.
- [ ] T017 [USER] Manual check on a phone or with touch emulation (quickstart.md checks 1, 4, 5): the Surrender badge,
  no joystick in the lobby or on pause screens, keys plus joystick together.

---

## Dependencies & Execution Order

- T001 first.
- US1: T004 (server, batch 1a) → server rebuild and restart by the coordinator → T002 → T003 (batch 1b).
- US2: T005 can start any time (it's [P]); T006 needs T003 and T005; T007 needs T006; T008 needs T002 and T006.
- US3:
  - T009 and T012 can start any time (they're [P]);
  - T010 needs T003 (both edit `events.ts` and `RunScene.ts`), and T011 needs T010;
  - T013 needs T003 and T012;
  - T014 needs T007 (both edit `useRunSync.ts`).
- Polish: T015 any time after its facts are final; T016 after all; T017 by the user.

Files touched by more than one task, so those tasks run in order:
- `src/types/events.ts`, `RunScene.ts`: T003 → T010;
- `useRunSync.ts`: T003 → T007 → T014;
- `run-end-flow.cy.ts`: T002 → T008;
- `RunResultModal.spec.ts` and the other test specs updated by T003: T003 before T006 and T013.

## Parallel Opportunities

- T005, T009 and T012 touch separate new or isolated files and can run beside the US1 work.
- Batches for the implementer (one at a time, per the coordinator workflow):
  1a. T001, T004 (US1, server);
  1b. T002–T003 (US1, client), after the coordinator rebuilds and restarts the server;
  2. T005–T008 (US2);
  3. T009–T014 (US3);
  4. T015–T016.

## Implementation Strategy

- **MVP**: US1 (T001–T004). Both Surrender buttons are a surrender, and a surrender counts exactly like a death.
- Then US2 (the truthful header), then US3 (controls and run screens), then the records and the full verification.
