# Research: Run end and run screens

**Feature**: 033-run-end-screens | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

All findings were read from the code on `dev` at `bee9327` (032 merged). No open unknowns remain.

## R1. How the pause menu's Surrender reaches the server (FR-001–FR-003)

**Today.** `PauseOverlay.handleSurrender` emits `cmd:end-run` → `RunScene` (`wireCommands`, `RunScene.ts:978-983`) calls
`endRun(false)` → `run:ended { victory: false, … }` → `useRunSync.handleRunEnded` (`useRunSync.ts:757-781`) builds the
end report with `outcome: event.victory ? "victory" : "death"`. Phaser cannot tell a quit from a death in the event, so
Vue reports `death`. The Resume dialog's Surrender (`surrenderRun`, `useRunSync.ts:1110-1143`) builds its report from the
saved snapshot with `outcome: "surrender"` and does not go through Phaser.

**Decision.** `run:ended` carries `outcome: RunEndOutcome` (`"victory" | "death" | "surrender"`, already in
`src/types/api.ts`) **in place of** `victory: boolean`. `RunScene.endRun(outcome, died = false)`:
- the hero's HP reaching 0 → `endRun("death", true)`;
- the victory collection finishing (and the DEV `cmd:debug-trigger-victory` path) → `endRun("victory")`;
- `cmd:end-run` → `endRun("surrender")`.

`heroXpForRun(stageTimeMs, outcome === "victory")` keeps today's numbers. `handleRunEnded` copies `event.outcome` into
the end report. `cmd:end-run` keeps its name (its only sender is the pause menu's Surrender, and its doc comment in
`BridgeEventMap` says so).

**Rationale.** Phaser is the side that knows why the run ended; one typed field cannot contradict itself.

**Alternatives rejected.**
- A flag set in Vue ("the next `run:ended` is a surrender"): hidden coupling between two components and a race with
  a death in the same frame.
- Keeping `victory` and adding `surrendered`: two fields that can disagree.
- A new `cmd:surrender-run`: `cmd:end-run` already means exactly that.

**What the server does with it (revised 2026-11-15, user: surrender = death; `server/src/runs/runs.service.ts:315-362`).**
Today a surrender earns `heroXpForRun(stageTimeMs, false)` (the XP a death earns) and keeps the claimed loot, but it
never raises `bestStageTimeMs`, writes a `run_surrender` ledger row, and writes it only when the kill gold isn't 0
(a death also writes a zero-gold `run_end` row from 1 s of stage time, which marks a guest as having progress). Both
buttons already use the one end request (`POST /runs/:id/end`); claims (items) are saved as they are picked up, so
items are kept on any end.

**Decision.** In `RunsService.end`, a surrender takes the death path in every rule: `bestStageTimeMs` rises with the
stage time, the ledger row is `run_end` under the same condition (kill gold not 0, or at least 1 s of stage time), and
the same XP as today. Only `isVictory` unlocks stages and raises the highest cleared stage (unchanged). The stored
`runs.endReason`, the ledger row's `details.outcome` and the returned `RunResultDto.outcome` stay `surrender`, so the
result screen can label it. The `isSurrender` branches go away.

- The `run_surrender` ledger reason stays in the schema's enum and check constraint (old rows; no migration), but
  nothing writes it any more. Its schema test is unchanged.
- No DTO, route or shared-type change. `end-caps.ts` is unchanged (it only touches `victory`).
- Server tests (`server/test/runEnd.spec.ts`, `describe("surrender")`): the two tests that assert "leaves the best
  time" and the `run_surrender` row are rewritten to assert the death behaviour (best time rises, a `run_end` row with
  `details.outcome: "surrender"`, a 0-gold surrender at ≥ 1 s still writes the row, no unlock even late in the stage).
  The claims-total tests stay.

**Alternatives considered.**
- Client sends `death` for a surrender: the server could no longer tell the result screen it was a surrender, and the
  user kept the badge.
- Remove `surrender` from `RunEndOutcome`: same problem, plus a shared-type and schema change for nothing.

**Publishing the result (plan review round 1, C1).** `finishEndDelivered` (`useRunSync.ts:643-659`) today skips
publishing the `saved` phase for any report whose outcome is `surrender`, because only the Resume dialog sent one, and
that dialog shows no result screen. With the pause menu now sending `surrender`, that rule would leave the result
screen on "Saving" forever: the 15 s fallback is cleared on delivery, and the saving panel has no button. The rule
becomes: publish `saved` whenever the result shown is in its `saving` phase and `surrenderWaiting` is false.
`surrenderWaiting` is true only while the Resume dialog's `surrenderRun` waits, and that path never publishes a
`saving` result, so the Resume dialog still shows no screen. The "results saved" notice keeps its rule (a late
success tells the player; the Resume dialog's own wait doesn't).

**Saved data.** The run record's `pendingEnd.outcome` already allows `"surrender"`. The record's shape doesn't change.

## R2. Result screen header from the server outcome (FR-004–FR-006)

**Today.** `RunResultModal.tsx:115-169` uses `published.victory` (copied from `run:ended`) for both phases. The server's
`RunResultDto.outcome` (`src/types/api.ts:305`) is never read.

**Decision.**
- `RunSyncResult` (the `lastRunResult` value, `useRunSync.ts:82-96`) drops `victory`. Its readers are
  `RunResultModal` and `GuestReminder` (`src/components/meta/GuestReminder.tsx:26`). `GuestReminder` arms the
  one-time guest reminder after a victory; it now arms on `phase === "saved" && result.outcome === "victory"`, so a
  victory the server refused no longer counts (decision #5).
- `run:ended.victory` is also read by three Cypress assertions: `cypress/e2e/hero-art.cy.ts:90` (a death),
  `hero-art.cy.ts:119` (after `surrenderFromPause`, so it becomes `"surrender"`) and `cypress/e2e/run-loot.cy.ts:628`
  (a victory). They switch to `outcome` in the task that changes the event.
- A pure helper `resultHeadingOf(outcome: RunEndOutcome): { badge, title, tone }` in a new
  `src/components/game/resultHeading.ts` maps:
  - `victory` → `★ VICTORY!` / `Stage Cleared`, victory tone (today's style);
  - `death` → `☠ RUN ENDED` / `Battle Report`, defeat tone (today's style);
  - `surrender` → `🏳 SURRENDERED` / `Battle Report`, surrender tone (new: parchment text on the panel's dark
    fill with a muted border, so it reads as neither a win nor a defeat).
- **Saving phase:** a neutral `⏳ SAVING` badge (dim tone, no title) above today's "Saving your results…" line. The
  `saving` → `saved` change keeps the same `seq` (existing rule, `RunResultModal.tsx:44`), so the panel updates in
  place and the reveal timer isn't restarted.
- The reveal delay (`revealDelayMs` from `run:ended.deathAnimMs`) is unchanged: a death on the device waits for the
  fall, even if the server later calls it something else. Kills, time, XP, loot, the "couldn't be fully verified"
  line, unlocks and Continue are unchanged.

**Rationale.** Architecture §6.4 decides the neutral badge. A pure helper lets one table test cover all three outcomes
without mounting the modal.

**Alternatives rejected.** Keeping the client's guess for the saving phase: it is wrong exactly when the server
downgrades a victory, which is what decision #5 fixes.

## R3. The joystick only during an unpaused run (FR-007)

**Today.** `JoystickOverlay` listens for `pointerdown` on `document` (`JoystickOverlay.tsx:82-110`) and is always
mounted inside `Battlefield`, which stays mounted under the lobby (`App.tsx:95-103`, hidden by CSS). Any lobby touch
that doesn't start on a button, link or `role="button"` element tracks a joystick and emits `cmd:apply-joystick`. While
paused, a new touch outside the screen's buttons also starts one; on resume the scene resets input
(`RunScene.resetAllInputs`), but a finger held from the pause into the resume keeps steering.

**Decision.** A new Phaser→Vue event `run:joystick-enabled { enabled: boolean }`, emitted by `RunScene` from one rule,
"a run is going and no pause reason is set":
- `true` right after `run:started`, when no pause reason is set;
- on every pause transition: `RunScene.onPauseTransition` (the `PauseReasons` hook, called after the reason set has
  changed and before the scene pauses or resumes) emits `enabled: !this.pauseReasons.paused` while the run hasn't
  ended. `PauseReasons` itself doesn't change;
- `false` in `endRun`, before `run:ended`, and in `shutdown` (Restart, return to lobby).

`JoystickOverlay` keeps `enabled` (default `false`, so the cold-boot lobby is inert). `handleDown` returns early unless
`enabled && inRun` (`useRunSession().inRun`). A switch to `false` runs today's `resetAll` (hide, release the pointer,
send a zero vector once). Touches that start while disabled are ignored until lifted. A touch already steering when
the run pauses is reset, as today.

**Test harness (plan review rounds 1–2).** `RunScenePauseReasons.spec.ts` tests `PauseReasons` with a stub scene, so it
can't see `RunScene`'s emits.
- The start emit is tested with `createBeginRunProbe` in `tests/unit/game/runSceneObstacles.spec.ts`, which runs
  `beginRun` to the end; it gets `pauseReasons: { paused: false }`.
- Pause transitions, end and shutdown are tested with the bare-prototype probe of
  `tests/unit/game/RunSceneCapture.spec.ts` (`Object.create(RunScene.prototype)` plus `pauseReasons`, `runEnded`,
  `waitingForStart`, `input$`, `groundTooltip` and what `endRun`/`shutdown` already read).
- `runSceneDeath.spec.ts`'s `buildProbe` calls `onPauseTransition()`, so it gets a `pauseReasons` too.

**Rationale.** `PauseReasons` already knows every reason (player, level-up, skill chest, connection). Rebuilding that
set in Vue from five events would duplicate it. `inRun` is a second guard, so the lobby is inert even if an event is
missed.

**Alternatives rejected.**
- Unmounting the joystick in the lobby: it is cheap, but it doesn't cover pauses, and `Battlefield` must stay mounted
  for the Phaser canvas.
- Deriving "paused" in Vue from `run:paused`, `run:levelup-offer`, `run:skill-chest-opened` and `connectionLost`:
  there is no event for the level-up and chest pauses ending.

## R4. Keyboard and joystick combine (FR-008)

**Today.** `InputAdapter.readVector` (`InputAdapter.ts:75-102`) starts from the joystick and then **overwrites** each
axis with `±1` for a held key, with Right beating Left and Down beating Up. Its doc comment says "additively combines".

**Decision.** `x = joystick.x + (right ? 1 : 0) − (left ? 1 : 0)`, and the same for `y`. If the length is above 1, the
vector is scaled to length 1 (as today). Opposite keys cancel. A joystick pushed alone part of the way still gives a
slower hero. Two keys on a diagonal give `(0.707, 0.707)` as today. The method still allocates nothing (it writes into
`out`).

**Rationale.** Architecture §4.6: "the move vector is the sum of the joystick, the keyboard and the controller stick,
clamped to length 1".

## R5. Run screens close when the run ends (FR-009, FR-010)

**Today (06 #2).**
- `PauseOverlay` hides on `run:resumed`, `run:started` and `run:ended`, but not when the game leaves the run without
  `run:ended`.
- `LevelUpModal` hides only on a pick or on Continue.
- `ReconnectingOverlay` follows `connectionLost`.

`returnToLobby()` (`useRunSync.ts:258-265`) calls `useRunSession().endRun()` (`inRun` → `false`, `connectionLost` →
`false`) and then stops the scene, which emits nothing. Three paths reach it with a run screen open:
- Restart ends the old run but can't start a new one (`useRunSync.ts:1171-1176`);
- the run was ended on another device (`endedElsewhere`, `:290-302`);
- an account switch while the run is paused for an ended session (`abandonForAccountSwitch`, `:1186-1207`).

**Decision.** There is one rule, "the run is over", in a new composable `src/composables/useRunOver.ts`:
`onRunOver(callback)` calls the callback on the bridge's `run:ended` and whenever `useRunSession().inRun` goes from
`true` to `false`. It removes both listeners on unmount (through `useBridge`'s automatic cleanup and the watcher's
stop). The run screens use it:
- **`PauseOverlay`:** hide, close the Surrender question, and clear `restartError` (otherwise a failed restart's
  message would show again in the next run's pause menu). Ordering trap (plan review W1): when the abandon succeeds
  but the new start fails, `restartRun` calls `returnToLobby()` **before** it returns, so the run-over callback runs
  before `handleRestart` resumes after its `await`. `handleRestart` therefore sets `restartError` only if the run is
  still going (`useRunSession().inRun.value`). The test's `restartRun` mock calls `useRunSession().endRun()` itself
  before it resolves `{ ok: false }`.
- **`LevelUpModal`:** hide, leave chest mode, clear the picked card and all three timers (entrance, pick, chest exit).
  A pick or chest-close command still waiting on a timer is **not** sent, so it can't reach the next run.
- **`ReconnectingOverlay`:** no code change. `connectionLost` is cleared on every way back to the lobby
  (`resetRunState`), and `run:ended` cannot happen while it is set (the scene is paused, and `markConnectionLost`
  needs a live run). Tests cover both.

`run:started` keeps closing the pause menu as today (`LevelUpModal`'s `run:started` handler only warms the icon
sheet; no path relies on it to close the screen). The result screen isn't a run screen. The
lobby notices for a failed restart and for a run ended elsewhere (`notice.value = …`) are unchanged (FR-010).

**Account switch with a live run that isn't paused for an ended session.** The UI can't reach this today: the account
screens live in the lobby, which is hidden during a run. If it happened, the run record would be deleted while the
scene kept playing. `abandonForAccountSwitch` therefore also calls `returnToLobby()` when it found a live run (one
line, covered by a unit test), so "account switch" is a run end in every path.

**Rationale.** Architecture §4.7 names one owner that closes every run screen. In Vue that owner is the composable;
each screen only says what "close" means for it.

**Alternatives rejected.** A central list of screen-close functions in `useRunSync`: it would make the sync layer
import components' internals. A `watch(inRun)` copied into each component without `run:ended`: that misses the normal
end, and the trigger would be duplicated in each one.

## R6. Developer and test hooks

- DEV `cmd:debug-trigger-victory` keeps ending as `victory`.
- **A refused victory can't be produced with a dev run.** DEV builds start runs with `dev: true`, which skips the
  server's end caps (inventory 08 #1), so the server keeps the victory. The E2E test therefore intercepts the end
  response (`cy.intercept` on `POST /runs/*/end`) and changes `result.outcome` to `"death"`. Unit tests feed the modal
  a `RunResultDto` with `outcome: "death"` after the device reported a victory.
- **The surrender check (revised 2026-11-15).** A fresh guest has `bestStageTimeMs = 0`. After a few seconds of stage
  time, a pause-menu Surrender must send `surrender`, get `surrender` back, and raise the best time to the accepted
  stage time, like a death. Today the request says `death`, so this test fails before the change.

## R7. Shared types reach the server

`src/types/events.ts` is copied into `server/src/shared/` by `server/scripts/sync-shared.mjs` (it runs before the
server's build, lint, typecheck and tests). The `run:ended` change is a client-only event, but the copy changes, so the
task that edits `events.ts` also runs `npm run verify:server`. The only server source change is the surrender rule (R1).

## R8. Tests (constitution III)

Each change starts with a failing test:

| Change | Test (new or updated) |
|---|---|
| R1 outcome on `run:ended` | `tests/unit/game/RunSceneCapture.spec.ts` / `runSceneDeath.spec.ts` (death → `"death"`, `cmd:end-run` → `"surrender"`, victory → `"victory"`); `tests/unit/composables/useRunSync.spec.ts` (report outcome copied from the event; a pause-menu surrender's delivered report publishes `saved`; the Resume dialog's `surrenderRun` still publishes no result) |
| R2 guest reminder | `tests/unit/components/GuestReminder.spec.ts` (a server victory arms it; a refused victory does not) |
| R1 server | `server/test/runEnd.spec.ts` (surrender: best time rises, `run_end` row with `details.outcome: "surrender"`, 0-gold surrender at ≥ 1 s writes the row and gives a guest progress, no unlock; the caps test's best time) |
| R1 E2E | `cypress/e2e/run-end-flow.cy.ts`: pause-menu Surrender → the end request's body and the response say `surrender`, the best time rises to the run's time, the result shows `🏳 SURRENDERED` |
| R2 header | new `tests/unit/components/resultHeading.spec.ts` (table); `RunResultModal.spec.ts` (neutral saving badge, all three outcomes, a refused victory shows the death header); `run-end-flow.cy.ts` (intercepted refused victory) |
| R3 joystick | new `tests/unit/components/JoystickOverlay.spec.ts` (inert before enabled, in the lobby, after `enabled:false`; works when enabled and in a run; reset on disable); the RunScene probe specs named in R3 "Test harness" (event on start, pause, resume, end) |
| R4 input sum | `tests/unit/game/InputAdapter.spec.ts` (sum, clamp, opposite keys cancel; the old "right beats left" expectation is replaced, with the reason stated) |
| R5 run screens | `PauseOverlay.spec.ts`, `LevelUpModal.spec.ts`, `ReconnectingOverlay.spec.ts` (closes on `run:ended` and on `inRun` → false; no command sent after); new `tests/unit/composables/useRunOver.spec.ts`; `useRunSync.spec.ts` (account switch with a live run returns to the lobby) |

About ten existing unit specs build `run:ended` payloads with `victory: …` (`useGameplaySync`, `useRunSync`,
`runSceneDeath`, `RunSceneCapture`, `HudLayer`, `GroundTooltip`, `PauseOverlay`, `RunResultModal`, `VoidBlink`;
`GuestReminder` builds a `RunSyncResult` with it). They
switch to `outcome` in the same task that changes the type, because the type checker requires it.
