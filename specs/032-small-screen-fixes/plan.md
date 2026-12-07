# Implementation Plan: Small screen fixes

**Branch**: `032-small-screen-fixes` | **Date**: 2026-11-12 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/032-small-screen-fixes/spec.md`

## Summary

Bring the ten small UI decisions of `docs/unity-rewrite/architecture.md` section 6.4 (work item S10) into the browser
game, and make the Blacksmith tab usable on a phone. Client only: Vue components, one Phaser system
(`LevelUpDirector`, for when chest Megas are announced), tests, and one new doc. No server change, no saved-data
change, no rules-pack change.

The Blacksmith bug is confirmed in the running game at 375 × 812: the anvil keeps its full height and the inventory
gets what is left, which is less than one row of tiles (0 px in a dev build, ~84 px in production; research R1). The
fix makes the tab work like the Character tab below 54rem: the page scrolls, the inventory has no frame (so tiles
get the Character tab's size), and the item grid's own 312 px scroll box (two full rows and part of a third) is the
only inner scroller. The wide layout stays as it is. A new Cypress spec reproduces the bug first.

## Technical Context

**Language/Version**: TypeScript (strict), Vue 3 TSX, Phaser 4.0.0

**Primary Dependencies**: Vue 3, `@emotion/css`, Phaser 4 (only `LevelUpDirector` changes on the Phaser side)

**Storage**: N/A (one in-memory UI value, R8; nothing saved or sent)

**Testing**: Vitest + happy-dom (`tests/unit/**`), Cypress (`cypress/e2e/**`, 390 × 844), a phone-size layout
check in the built-in browser

**Target Platform**: mobile web portrait first (iPhone sizes 375 × 812 and 390 × 844), desktop browser

**Project Type**: web application (client `src/`; the `server/` project is untouched)

**Performance Goals**: no new per-frame work. The Mega change adds one array push per chest Mega; the HUD queue is a
counter. The cooldown circle keeps its update rate (≤ 10/s).

**Constraints**: FR-016 (nothing else on these screens changes); the Bridge-only boundary (constitution I); house
style (constitution IV)

**Scale/Scope**: 13 changes in ~13 source files, ~12 test files, 1 new doc

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: still passes.*

| Principle | Status | Notes |
|---|---|---|
| I. Bridge-only boundary | ✅ | The only cross-side change is the timing of `run:skill-mega` for chest Megas (payload unchanged, already in `BridgeEventMap`; its doc comment is updated). The HUD keeps listening through `useBridge`. No new imports across the seam. |
| II. Server-owned state | ✅ | No player-state change. The "shown stage" value (R8) is UI memory, never saved or sent. |
| III. Test-first | ✅ | Every change starts with a failing test (R13). The P1 bug gets a Cypress regression spec that fails on today's build (R1, `blacksmith-phone.cy.ts`), because happy-dom cannot lay out. Tests that encode the old behaviour (cooldown gradient, chest Mega timing, one-tap Surrender, two currency bars, anvil refusal banners) are updated in the task that changes the behaviour, with the reason stated. |
| IV. House style | ✅ | TSX `defineComponent`, Emotion object styles at the bottom of files, `rem` units, no template directives. The cooldown gradient stays an inline dynamic style (allowed: dynamic size value). |
| V. Mobile-first performance | ✅ | The fix is for touch/portrait. No hot-path allocations: chest Megas are collected once per chest open, outside update loops. The flash and spinner animate opacity/transform only. Every new `bridge.on` goes through `useBridge` (auto cleanup). |
| VI. Simplicity | ✅ | One new shared style module (`busySpinner.ts`) with a stated need (R5: four buttons share one busy look). One new shared value in an existing composable (R8). No new dependency. |
| VII. Security | ✅ | N/A (no server, auth or credentials). |
| VIII. Fair economy | ✅ | Odds are still shown before the player commits; the anvil shows "Max level" only where no attempt is possible. |
| IX. Portable run logic | ✅ | No new gameplay rule. The Mega deferral is presentation timing inside an existing system. |

No violations; Complexity Tracking is empty.

## Design by change

Each line names the spec requirement, the inventory oddity, and the research entry with the full reasoning.

| # | Change | FR / oddity | Files | Research |
|---|---|---|---|---|
| 1 | Blacksmith phone layout: page scroll in an inner wrapper below 54rem (the root keeps the banner), frameless inventory panel, the item grid's own 312 px scroll box as the only inner scroller, anvil under it; wide layout unchanged; Cypress regression spec | FR-001–003 | `src/components/meta/BlacksmithView.tsx`, new `cypress/e2e/blacksmith-phone.cy.ts` | R1 |
| 2 | Remove the Blacksmith header's currency bar | FR-009, 07 #6 | `BlacksmithView.tsx`; `src/components/meta/CurrencyBar.tsx` gets a `data-testid` only (for the Cypress count) | R2 |
| 3 | Cooldown circle: start at 12 o'clock, clear part grows clockwise | FR-004, 06 #6 | `src/components/game/HudLayer.tsx` | R3 |
| 4 | Chest Megas announced when the chest screen closes; the HUD plays queued flashes one after another and drops them at run end | FR-005, 06 #7 | `src/game/systems/LevelUpDirector.ts`, `HudLayer.tsx`, `src/types/events.ts` (comment only) | R4 |
| 5 | Restart busy state (disabled, spinner, "Restarting…") | FR-006, 06 #16 | `src/components/game/PauseOverlay.tsx`, new `src/components/shared/busySpinner.ts`, `src/components/meta/HomeView.tsx` (uses the moved style) | R5 |
| 6 | Resume dialog: both buttons disabled while either runs; the pressed one shows the spinner and "Resuming…" / "Surrendering…" | FR-007, 07 #19 | `src/components/meta/ResumeRunModal.tsx` | R5 |
| 7 | Surrender confirmation in the pause menu ("Surrender this run?", Surrender / Cancel; Escape cancels; closes with the overlay) | FR-008, 06 #16 | `PauseOverlay.tsx`, `cypress/support/commands.ts` (+ its type declaration), 6 Cypress specs | R6 |
| 8 | Frontier chip active when the frontier is shown | FR-010, 07 #16 | `src/components/meta/StageJumpBar.tsx` | R7 |
| 9 | Scroll tooltip uses the last stage shown in the carousel | FR-011, 07 #17 | `src/composables/useStageManager.ts`, `HomeView.tsx`, `src/components/meta/MaterialTooltip.tsx` | R8 |
| 10 | Slot picker: jewelry rows glow like the others | FR-012, 07 #10 | `src/components/meta/PaperDollView.tsx` | R9 |
| 11 | Upgrade anvil header reads "Max level" at +15 | FR-013, 07 #13 | `src/components/meta/UpgradeAnvil.tsx` | R10 |
| 12 | Upgrade/enhancement notices shown above the anvil's buttons, once (the anvil drops its own copy of the same text); cleared on mode switch, item change and leaving the tab | FR-014, 07 #8 | `UpgradeAnvil.tsx`, `src/components/meta/EnhanceAnvil.tsx`, `BlacksmithView.tsx` | R11 |
| 13 | Changes file with the 032 entry; index line | FR-015, SC-006 | `docs/unity-rewrite/inventory/12-changes-since-inventory.md` (new), `docs/unity-rewrite/inventory/00-index.md` | R12 |

Kept on purpose (spec Context): the result screen has no button while results are saving (06 #12).

Not in this feature: what Surrender reports to the server (feature 033); the Shop's currency display; the Resume
dialog's "Surrender & Collect" confirmation; the Mega flash's z-index inside the HUD (R4.3); the pause menu left
over the lobby in the paths of 06 #2 (the Surrender confirmation shares the pause menu's lifetime there, R6).

Known limit accepted: a second Mega flash from the same chest plays 1.8 s after the chest closes and can be covered
by a pause or a level-up offer in that window, like any card Mega today (R4).

## Decisions for the user (plan gate)

**Approved by the user on 2026-11-12: all three as recommended, and scroll odds follow the last stage shown in
the Home carousel (R8).**

1. **Refusal texts on the anvils (R11).** The upgrade and enhance buttons are already greyed out when the player is
   short of gold or materials, so these texts appear only when the server can't be reached, while another action is
   still running ("please wait"), or while a run is going on another device. Today an upgrade shows them as a pop-up
   titled "Cannot Upgrade" (or "Dismantle Failed") for 2 seconds, and the Enhance anvil as a red line. The plan shows
   the text as a notice line just above the anvil's buttons, the same as notices elsewhere in the lobby (it stays
   until tapped, the next try, another item, the other mode or leaving the tab; a "please wait" also disappears as
   soon as the other action finishes, which can be a fraction of a second, where today's pop-up stays 2 seconds),
   and the pop-up/red line no longer repeats the same text. Upgrade results (success, held, dropped a level) keep their pop-ups. Recommendation: as
   planned (one message, next to the button). The alternative is to show both.
2. **Busy labels (R5).** While a request runs, the pressed button swaps its icon for the spinning ring Start Battle
   uses and reads "Restarting…", "Resuming…" or "Surrendering…" (as Start Battle reads "Starting…"). Recommendation:
   as planned.
3. **Surrender wording (R6).** "Surrender this run?" with "Surrender" and "Cancel". Escape closes the question
   instead of resuming. Recommendation: as planned.

## Project Structure

### Documentation (this feature)

```text
specs/032-small-screen-fixes/
├── plan.md              # This file
├── research.md          # Phase 0: R1–R13
├── data-model.md        # Phase 1: UI state added or changed
├── quickstart.md        # Phase 1: how to check each change
├── contracts/
│   └── ui-behaviour.md  # Phase 1: test ids, bridge timing, visible states
├── checklists/
│   └── requirements.md  # From /speckit-specify
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
src/
├── components/
│   ├── game/
│   │   ├── HudLayer.tsx           # cooldown circle, Mega queue
│   │   └── PauseOverlay.tsx       # Restart busy, Surrender confirmation
│   ├── meta/
│   │   ├── BlacksmithView.tsx     # phone layout, one currency bar, mode switch clears notices
│   │   ├── UpgradeAnvil.tsx       # "Max level", upgrade notice
│   │   ├── EnhanceAnvil.tsx       # enhancement notice
│   │   ├── HomeView.tsx           # writes the shown stage; spinner style moved out
│   │   ├── MaterialTooltip.tsx    # odds of the shown stage
│   │   ├── PaperDollView.tsx      # jewelry glow in the picker
│   │   ├── ResumeRunModal.tsx     # busy buttons
│   │   └── StageJumpBar.tsx       # Frontier chip active
│   └── shared/
│       └── busySpinner.ts         # NEW: the spinner style shared by busy buttons
├── composables/
│   └── useStageManager.ts         # shared "shown stage" value
├── game/systems/
│   └── LevelUpDirector.ts         # chest Megas emitted on close
└── types/events.ts                # run:skill-mega doc comment (timing)

tests/unit/                        # new and updated specs (R13)
cypress/
├── support/commands.ts            # NEW command surrenderFromPause
└── e2e/
    ├── blacksmith-phone.cy.ts     # NEW: phone layout regression spec
    └── *.cy.ts                    # 9 Surrender steps use the new command

docs/unity-rewrite/inventory/
├── 12-changes-since-inventory.md  # NEW
└── 00-index.md                    # lists it
```

**Structure Decision**: the existing single client layout; no new folders. `server/` is not touched.

## Verification

- Every task: `npm run lint && npm run build && npm test`; the Cypress-touching task also `npm run typecheck:cypress`
  and `npm run typecheck:tests` where tests change.
- E2E: the new `blacksmith-phone.cy.ts` and the Surrender-touching specs run headless against the local server
  (CLAUDE.md, README#e2e-tests).
- Phone-size check in the built-in browser (quickstart.md, section 1) with its measurements recorded in the task.
- `npm run verify:server` only for T005: nothing under `server/` changes, but the comment edit in `src/types/events.ts`
  reaches the server through `server/scripts/sync-shared.mjs`.

## Complexity Tracking

None.
