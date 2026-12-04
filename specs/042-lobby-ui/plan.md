# Implementation Plan: Lobby UI

**Branch**: `042-lobby-ui` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md) | Plan APPROVED by the user 2026-12-03 after 2 review rounds (Criticals fixed, no round 3)

**Input**: Feature specification from `specs/042-lobby-ui/spec.md`

## Summary

Five lobby changes. (1) Hard opens per stage only after a Normal win: the server keeps a new per-player list of
Normal-won stages (written when it accepts a Normal victory), refuses a Hard start or a Hard selection on any other
stage, and switches a stored Hard back to Normal whenever the selection moves to an unwon stage; the lobby shows a
locked Hard button with "Win on Normal first". (2) The lobby shows only the selected stage as one tappable card; a
full-screen stage picker holds the existing jump chips and a swipe-only carousel, a big Select button and an X. (3)
Hero cards become upright with a portrait about ten times the area (wider slots with the neighbours peeking, a 12 rem
picture, and a new horizontal swipe). (4) HOME becomes BATTLE in the middle of BLACKSMITH | CHARACTER | BATTLE | SKILLS | SHOP. (5) The header
shows the game's gold-pile and diamond pictures with no pills. Details: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; NestJS 11 + Drizzle ORM (server); shared `src/types` and
`src/data` synced to the server by `server/scripts/sync-shared.mjs`

**Storage**: Postgres: one new `player_states.normal_won_stages` jsonb column (default `[]`) and a one-off reset of
`selected_difficulty` to `normal` (research R1, R3)

**Testing**: Vitest + happy-dom (client), Vitest + PGlite (server), Cypress at 390 × 844

**Target Platform**: web, mobile-first (iPhone Safari), desktop browsers

**Project Type**: game client (Vue lobby + Phaser run) with a NestJS server owning player state

**Performance Goals**: picker open/close and swipe without visible stutter on the user's iPhone (SC-006); no change
to the run

**Constraints**: hero carousel, stage card and START fit at 390 × 844 without scrolling (FR-015); touch targets at
least 44 × 44 (FR-020); server-owned state (constitution II); no Phaser, bridge or run change

**Scale/Scope**: about 9 client components/composables, 1 new rule module, 1 new modal, 4 server files + 1 migration,
about 15 unit/server test files and 6 Cypress specs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Bridge-only boundary | No bridge event changes. The new rule module is in `src/data/` (pure, no imports beyond `@/types`). The server imports it only through `@/data`. Components reach player actions only through composables. | Pass |
| II. Server-owned state | The Normal-wins list is written only by the server when it accepts a victory; the server refuses Hard starts and Hard selections on unwon stages and keeps the stored difficulty consistent (research R3). The client only reads it. | Pass |
| III. Test-first | Every task starts with failing tests (rule module, server routes, components, Cypress flows). Tests that encode the old lobby (dots, arrows, swipe-to-select, START-follows-viewed, "Home" tab, "G"/"D") are rewritten in the task that changes the behaviour, with the reason. Server tasks run `npm run verify:server`. | Pass |
| IV. Strict TS & style | TSX `defineComponent`, no directives, Emotion object styles at the bottom, `rem`, no `any`; inline `style` only for the strip's translate. | Pass |
| V. Mobile performance | Overlay animates with `opacity`/`translate3d`; native scroll-snap track; heavy values (`heroXpRows`, `shownDifficulty`) in `computed`; Escape listener removed on unmount. | Pass |
| VI. Simplicity | One new pure module, one new modal, one layout-constants file; `StageCarousel` is reduced, not duplicated; dead code removed (`viewedStage`, arrows, dots, select-on-settle). The dev grant gains one dev-only field. | Pass |
| VII. Security | The new writes happen inside the existing locked, idempotent run-end and action transactions; actions stay rate-limited; no secrets, auth or logging change. | Pass |
| VIII. Fair economy | No currency, ledger or drop change. Hard rewards are reached later per stage, never sooner. | Pass |
| IX. Portable logic | The lock rule is pure in `src/data/hardLock.rules.ts`, shared by client and server. | Pass |

Post-design re-check (after Phase 1): unchanged, all pass. No Complexity Tracking entries.

**Spec note**: the spec's Assumptions said the server changes nothing beyond the list, the victory write and the
start check. Research R3 adds three small consistency writes (selectStage, selectDifficulty, the run-end
auto-select) and the migration's difficulty reset, because a Hard victory auto-selects the next, never-won stage and
would otherwise leave Hard stored on it. The spec's Assumptions line is updated to say so; FR-001 to FR-004 are
unchanged.

## Design

Shapes in [data-model.md](data-model.md); interfaces in [contracts/server-api.md](contracts/server-api.md) and
[contracts/lobby-ui.md](contracts/lobby-ui.md); validation in [quickstart.md](quickstart.md).

1. **Hard-lock rule** (`src/data/hardLock.rules.ts`, R2): `isHardUnlocked`, `shownDifficulty`.
2. **Shared types** (`src/types/api.ts`): `PlayerStateDto.normalWonStages`, `ApiErrorCode` `HARD_LOCKED`,
   `DevGrantRequest.winStagesOnNormal`; `src/api/http.ts` known codes; `src/data/playerMessages.ts` message.
3. **Server** (R1, R3, C1–C7): schema column + migration; `PlayerStateService` (new account `[]`, DTO field);
   `RunsService.begin` (HARD_LOCKED), `RunsService.finish` (the run-end path) (record Normal win, reset Hard on auto-select);
   `ActionsService.selectStage` / `selectDifficulty`; `api-error.filter.ts`; dev grant field.
4. **Client state** (`useGameState`): `normalWonStages` in the state, default, `clearState`, `applyServerState`;
   `useStageManager`: `isHardUnlocked(stageId)`, `shownDifficulty` (computed for the selected stage),
   `selectDifficulty` returns `null` for a locked Hard; remove `viewedStage`/`setViewedStage`.
5. **Stage card** (`StageCard.tsx`, R6, U2): `hardUnlocked`, `showDifficulty`, `openable` + `open`, locked Hard.
6. **Picker** (`StageCarousel.tsx` reduced to browse-only U4; new `StagePickerModal.tsx` U3; `HomeView.tsx` U1,
   R5): lobby card, picker open/close/select, START follows the selection, notice under the card.
7. **Hero cards** (`heroCardLayout.ts`, `HeroSelectCarousel.tsx`, R4, U5).
8. **Tabs** (`NavigationShell.tsx`, `useRunSession.ts`, R7, U6).
9. **Header** (`CurrencyBar.tsx`, R8, U7).
10. **Tests moved / added** (R9) and Cypress flows; play check on the iPhone (SC-006).

Order: 1 → 2 → 3 (server) → 4 → 5 → 6 → 7 → 8 → 9 → E2E → play check. Steps 7, 8 and 9 touch separate files and
could run in any order after 6 (6 and 7 share `HomeView` layout and `lobby-layout.cy.ts`, so 7 goes after 6).

## Project Structure

### Documentation (this feature)

```text
specs/042-lobby-ui/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── server-api.md
│   └── lobby-ui.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── data/hardLock.rules.ts            # new
├── data/playerMessages.ts            # HARD_LOCKED message
├── types/api.ts                      # normalWonStages, HARD_LOCKED, winStagesOnNormal
├── api/http.ts                       # known code
├── composables/useGameState.ts       # normalWonStages
├── composables/useStageManager.ts    # isHardUnlocked, shownDifficulty; viewedStage removed
├── composables/useRunSession.ts      # "battle" tab id
└── components/meta/
    ├── HomeView.tsx                  # lobby card + picker
    ├── StagePickerModal.tsx          # new
    ├── StageCarousel.tsx             # browse-only
    ├── StageCard.tsx                 # locked Hard, openable, no-difficulty mode
    ├── StageJumpBar.tsx              # unchanged (used inside the picker)
    ├── HeroSelectCarousel.tsx        # upright cards
    ├── heroCardLayout.ts             # new constants
    ├── NavigationShell.tsx           # tab order, BATTLE
    └── CurrencyBar.tsx               # icons, no pills

server/
├── drizzle/0013_*.sql                # generated + difficulty reset
└── src/
    ├── db/schema.ts
    ├── player-core/player-state.service.ts
    ├── runs/runs.service.ts
    ├── player/actions.service.ts
    ├── common/api-error.filter.ts
    └── dev/dev.dto.ts, dev.service.ts

tests/unit/…, server/test/…, cypress/e2e/…   # see research R9
```

**Structure Decision**: existing layout; the Vue lobby under `src/components/meta/`, shared rules in `src/data/`,
the server under `server/`. No new folder.

## Complexity Tracking

No constitution violations.

## Revision 1 (2026-12-03)

User feedback at the Phase D gate (spec "Revision 1"): the picker carousel becomes a transform-based strip with peeking
neighbours, a gap, one drag path with a speed-based fling of up to 10 stages, wheel/trackpad and ← / → on desktop, and
no jump chips (research R11 and its amendments; contract "U4 Revision 1"; tasks T019–T023). New leaf module
`src/components/meta/stageCarouselMotion.ts`; removed `StageJumpBar.tsx`, `frontierStageId`/`stageBlocks`,
`StageBlock`, `STAGES_PER_BLOCK`. Text above that mentions the jump chips or the native scroll-snap track is
superseded.

**Constitution re-check**: I (boundaries) unchanged — Vue only, no bridge. III (test-first) — T019–T022 write failing
tests first; `StageJumpBar.spec.ts` is deleted with its component (reason: FR-007 Revision 1). IV (styling) — Emotion
object styles; the per-frame `transform` is a dynamic position value written to the element, which IV allows. V
(performance) — only the strip transform changes per frame; reactive updates only per centred-index change; all 50
cards stay mounted as before, with a windowing fallback if the iPhone check stutters. VI (no dead code) — the chip
code and its helpers are removed in T021.

## Revision 2 (2026-12-04)

Spec "Revision 2" (FR-007e), research R12. Touches `src/components/meta/stageCarouselMotion.ts` (new
`OUTSIDE_DRAG_GAIN`, `scaledDragX`), `src/components/meta/StageCarousel.tsx` (edges measured on `pointerdown`; moves,
samples and release use the scaled x), their unit specs, one Cypress check in `cypress/e2e/stage-picker.cy.ts`, and
the docs that give the fling numbers (`docs/unity-rewrite/inventory/07-meta-ui.md` item 36–37, `docs/vision.md`
2026-12-03 decisions row). Constitution re-check: no new state, no server change, nothing reactive per frame
(Principle V), tests first (Principle III) — passes.

## Revision 3 (2026-12-04)

Spec "Revision 3" (FR-013a), research R13. Touches `src/components/meta/heroCanvasDraw.ts` (optional
`HeroDrawBox.shiftXPx`, a skip-weapon option), `src/components/meta/HeroPortrait.tsx` (measure-then-draw), their unit
specs, and the hero-card note in `docs/unity-rewrite/inventory/07-meta-ui.md`. Constitution re-check: no per-frame
work (draws only on look/art/resize changes, Principle V), tests first (Principle III), no state or server change —
passes.
