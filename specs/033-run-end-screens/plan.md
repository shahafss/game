# Implementation Plan: Run end and run screens

**Branch**: `033-run-end-screens` | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/033-run-end-screens/spec.md`

## Summary

Bring Unity decisions #4, #5 and #14 into the browser game. No saved-data change, no schema change, no rules-pack
change. **Revised 2026-11-15 (user):** a surrender counts exactly like a death on the server (best time, rewards,
history entry); the only server change is that rule in `RunsService.end`, and the result screen still labels it
"🏳 SURRENDERED".

- **#4 Surrender:** `run:ended` carries the run's outcome (`victory`, `death` or `surrender`) instead of a victory flag.
  The pause menu's Surrender (`cmd:end-run`) ends the run as `surrender`, and the end report sends exactly that.
  The server then treats `surrender` exactly like `death` (research R1).
- **#5 Result screen:** the badge and title come from the server's `RunResultDto.outcome` through one small mapping
  helper. While the report is on its way, the badge is a neutral "⏳ SAVING". A surrender shows "🏳 SURRENDERED /
  Battle Report" (spec clarification) (R2).
- **#14 Controls:**
  - A new `run:joystick-enabled` event from `RunScene` turns the touch joystick on only while a run is going and
    nothing pauses it; the lobby is inert (R3).
  - The keyboard is added to the joystick and clamped to full speed (R4).
- **#14 Run screens:** one composable, `onRunOver`, closes the pause menu and the level-up/chest screen on `run:ended`
  and whenever the game leaves the run. The "connection lost" screen already follows the run (R5).
- The changes file gets a 033 entry (FR-011).

## Technical Context

**Language/Version**: TypeScript (strict), Vue 3 TSX, Phaser 4.0.0

**Primary Dependencies**: Vue 3, `@emotion/css`, Phaser 4 (`RunScene`, `InputAdapter`)

**Storage**: N/A. The run record's `pendingEnd.outcome` already allows `"surrender"`; the record's shape doesn't change.

**Testing**: Vitest + happy-dom (`tests/unit/**`), server Vitest (`server/test/runEnd.spec.ts`), Cypress (`cypress/e2e/run-end-flow.cy.ts`, plus outcome assertions in `hero-art.cy.ts` and `run-loot.cy.ts`) against the local server

**Target Platform**: mobile web portrait first, desktop browser (keyboard)

**Project Type**: web application (client `src/`; in `server/`, only the surrender rule in `runs.service.ts` and its tests, plus the generated
`src/shared` copy of `src/types/events.ts`)

**Performance Goals**:
- `readVector` stays allocation-free (runs every frame).
- The new event fires only on run start, pause transitions and run end, never per frame.

**Constraints**: FR-012 (nothing else changes); the Bridge-only boundary (constitution I); house style (IV)

**Scale/Scope**: about 10 client source files and 1 server source file (`runs.service.ts`), about 14 test files (most only switch `victory` to `outcome` in `run:ended`
payloads), 1 Cypress spec, 1 doc

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: still passes.*

| Principle | Status | Notes |
|---|---|---|
| I. Bridge-only boundary | ✅ | Two bridge changes, both declared in `BridgeEventMap`: `run:ended.victory` → `run:ended.outcome` (type from `@/types/api`), and the new `run:joystick-enabled`. Vue still talks to Phaser only through the bridge; the new composable uses `useBridge` and `useRunSession`. |
| II. Server-owned state | ✅ | The result screen now shows the server's outcome instead of the client's guess (this is the point of #5). The surrender rule changes only on the server. No player state changes on the client. |
| III. Test-first | ✅ | Every change starts with a failing test (R8). The server's surrender rule is changed test-first in `runEnd.spec.ts`; the pause-menu surrender gets an E2E regression test that fails today (R6). Tests that encode old behaviour (right beats left; the victory flag on the result screen) are updated in the task that changes the behaviour, with the reason stated. |
| IV. House style | ✅ | TSX `defineComponent`, Emotion object styles at the bottom, `rem` units, no template directives, `import type` for the outcome type. |
| V. Mobile-first performance | ✅ | No per-frame work added. `readVector` keeps writing into `out`. Every new `bridge.on` goes through `useBridge` (automatic cleanup); the `inRun` watcher stops on unmount. |
| VI. Simplicity | ✅ | One new composable (`useRunOver.ts`) with a stated need: four end paths, two screens, one rule (R5). One new pure helper (`resultHeading.ts`) so three outcomes are tested as a table. One new event, needed because only Phaser knows all pause reasons (R3). No new dependency. |
| VII. Security | ✅ | No auth change. The server still validates and caps the report as today; a surrender can't earn more than a death. |
| VIII. Fair economy | ✅ | A surrender is paid exactly what a death with the same time and gold is paid (no new source of gold or XP). The result screen no longer claims a victory the server refused. |
| IX. Portable run logic | ✅ | No new gameplay rule. The input sum matches architecture §4.6, so Unity and the browser compute the same move vector. |

No violations; Complexity Tracking is empty.

## Design by change

| # | Change | FR / oddity | Files | Research |
|---|---|---|---|---|
| 1 | `run:ended` carries `outcome: RunEndOutcome` (replaces `victory`); `RunScene.endRun(outcome, died)`: HP 0 → `death`, victory collection and DEV victory → `victory`, `cmd:end-run` → `surrender`; doc comments for `cmd:end-run` and the scene header updated | FR-001, FR-002, 01 O1, 09 #4 | `src/types/events.ts`, `src/game/scenes/RunScene.ts` | R1, R7 |
| 1b | Server: a surrender takes the death path (best time, `run_end` ledger row under the death condition, same XP); outcome still stored and returned as `surrender` | FR-002 (revised) | `server/src/runs/runs.service.ts`, `server/test/runEnd.spec.ts` | R1 |
| 2 | The end report takes `event.outcome`; a delivered report publishes `saved` for any outcome unless the Resume dialog's Surrender is waiting; `RunSyncResult` drops `victory`; an account switch that finds a live run returns to the lobby | FR-001, FR-005, FR-009 | `src/composables/useRunSync.ts` | R1, R2, R5 |
| 2b | The guest reminder arms on a server-recorded victory | FR-004 (decision #5) | `src/components/meta/GuestReminder.tsx` | R2 |
| 3 | Result header from the server outcome: `resultHeadingOf` table; neutral "⏳ SAVING" badge while saving; new surrender badge style | FR-004–FR-006, 06 #1 | new `src/components/game/resultHeading.ts`, `src/components/game/RunResultModal.tsx` | R2 |
| 4 | `run:joystick-enabled { enabled }` emitted on start, on each pause transition, at run end and at shutdown | FR-007, 06 #3 | `src/types/events.ts`, `RunScene.ts` | R3 |
| 5 | Joystick starts only when enabled and in a run; disable resets it | FR-007, 06 #3 | `src/components/game/JoystickOverlay.tsx` | R3 |
| 6 | Keyboard and joystick summed, clamped to length 1, opposite keys cancel | FR-008, 06 #4 | `src/game/input/InputAdapter.ts` | R4 |
| 7 | `onRunOver(callback)`: on `run:ended` and on `inRun` true → false | FR-009 | new `src/composables/useRunOver.ts` | R5 |
| 8 | Pause menu closes on run over (question closed, restart error cleared); the level-up/chest screen closes on run over (timers cleared, no late command) | FR-009, FR-010, 06 #2 | `src/components/game/PauseOverlay.tsx`, `src/components/game/LevelUpModal.tsx` | R5 |
| 9 | Changes-file entry for 033; the 032 entry's "unchanged until feature 033" line points to it; `ARCHITECTURE.md` run-end lines | FR-011, SC-007 | `docs/unity-rewrite/inventory/12-changes-since-inventory.md`, `08-server-contract.md`, `00-index.md`, `docs/unity-rewrite/architecture.md`, `ARCHITECTURE.md` | — |

Not changed: `ReconnectingOverlay` (it already follows the run, R5; tests prove it). Also unchanged: the Resume
dialog's Surrender, the server's routes and schema, the death delay before the result screen, and the "results deferred" path.

## Decisions for the user (plan gate)

Settled 2026-11-15: the user accepted the badges and asked for fewer questions; decision 3 taken as recommended.


1. **Badges (R2).** While saving: "⏳ SAVING" in a dim neutral tone. Surrender: "🏳 SURRENDERED" in parchment on the
   panel's dark fill with a muted border, so it looks neither gold (victory) nor red (death). Title "Battle Report"
   (from the spec). Recommendation: as planned.
2. ~~Guest progress after a 0-gold surrender~~: moot since the 2026-11-15 revision (a surrender now counts as
   progress whenever a death would).
3. **The guest reminder follows the server's victory (R2, plan review round 2).** Today the one-time "add an email"
   reminder is armed by the device's victory, even before the server answers. After this change it is armed only
   when the server records a victory. A victory the server refuses no longer shows it. In the rare case where a
   guest's first victory can't be saved within 15 s (the "results saved later" path), it shows after their next
   saved victory instead. Recommendation: accept; it follows decision #5 (the server's word counts).

## Project Structure

### Documentation (this feature)

```text
specs/033-run-end-screens/
├── plan.md              # This file
├── research.md          # Phase 0: R1–R8
├── data-model.md        # Phase 1: event and UI state changes
├── quickstart.md        # Phase 1: how to check each change
├── contracts/
│   └── ui-behaviour.md  # Phase 1: bridge events, visible states, test ids
├── checklists/
│   └── requirements.md  # From /speckit-specify
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
src/
├── types/events.ts                 # run:ended.outcome, run:joystick-enabled
├── game/
│   ├── scenes/RunScene.ts          # endRun(outcome), joystick-enabled emits
│   └── input/InputAdapter.ts       # summed input
├── composables/
│   ├── useRunSync.ts               # report outcome, RunSyncResult, account-switch return
│   └── useRunOver.ts               # NEW: onRunOver(callback)
└── components/game/
    ├── resultHeading.ts            # NEW: outcome → badge, title, tone
    ├── RunResultModal.tsx          # header from the server outcome, saving badge
    ├── JoystickOverlay.tsx         # enabled gate
    ├── PauseOverlay.tsx            # closes on run over
    └── LevelUpModal.tsx            # closes on run over
src/components/meta/GuestReminder.tsx   # arms on the server's victory

tests/unit/                         # new and updated specs (research R8)
cypress/e2e/run-end-flow.cy.ts      # surrender best time, result headers
docs/unity-rewrite/inventory/{12-changes-since-inventory,08-server-contract,00-index}.md, docs/unity-rewrite/architecture.md
server/src/runs/runs.service.ts     # surrender follows the death rules
server/test/runEnd.spec.ts
```

**Structure Decision**: the existing layout; no new folders. In `server/`, only `runs.service.ts` and `test/runEnd.spec.ts` change.

## Verification

- Every task: `npm run lint && npm run build && npm test`. Where tests change, also `npm run typecheck:tests`; where
  Cypress changes, also `npm run typecheck:cypress`.
- The task that edits `src/types/events.ts` and the server task also run `npm run verify:server` (the shared copy is
  regenerated, R7).
- E2E: `run-end-flow.cy.ts` and the specs that use `surrenderFromPause` (accounts, enhancement, hero-art,
  hero-leveling, run-loot) run headless against the local server (CLAUDE.md, README#e2e-tests).
- Manual check (quickstart.md): lobby touches with the touch emulator, keys plus joystick, a Restart that fails.

## Complexity Tracking

None.
