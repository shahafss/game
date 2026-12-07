# Implementation Plan: New Player Tutorial, Slice 1 (Lobby and First Battle)

**Branch**: `044-new-player-tutorial` (from `dev` 1e532e2) | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md) (approved by the user 2026-12-05) | Plan reviewed in 2 rounds (round 1: 2 Critical, fixed; round 2: 0 Critical), approved by the user 2026-12-06 (Phase B gate) | **Revision 1 planned 2026-12-06** (section "Revision 1" below; spec section "Revision 1") | Revision 1 review round 1 (plan review: 2 Critical, 5 Warnings; analyze: 5 High, 6 Medium, 4 Low) fixed 2026-12-06 with the coordinator's decisions D1 to D5 (tall targets light their top part; no-target lines may overlap the counts on a small phone; Skip's third spot in the spec, no SC-014 exception; Skills tour timing kept, open for the user; skills-tab line reworded) | Round 2: 0 Critical; its 6 Warnings and 3 suggestions fixed 2026-12-06, plus coordinator decision D6 (the Skills tour needs a point on the selected hero) | **Revision 1 plan APPROVED by the user 2026-12-06 (Phase B gate), with the defaults: Skills tour on the next lobby visit, tall targets light their top part.**

**Input**: Feature specification from `specs/044-new-player-tutorial/spec.md`

## Summary

A guide (picture, name, speech bubble) walks a new player through the Battle tab and then leaves only START BATTLE
working until one run has been played.

1. **Progress on the server.** `player_states` gets a `tutorial_step` column (`notStarted`, `tourDone`,
   `battleStarted`, `finished`), sent in `PlayerStateDto`. The client changes it only through a new player action
   with three events (`tourDone`, `finish`, `restart`); a run start moves `tourDone` to `battleStarted` on the server itself.
   Accounts that already ended a run are migrated to `finished`.
2. **Pure rules and the script.** `src/data/tutorial.rules.ts` (step transitions, phase, letter count) and
   `src/data/tutorial.config.ts` (the guide's name, labels and every line), shared with the server.
3. **One overlay.** `TutorialOverlay`, the last child of `NavigationShell`, dims the lobby with four panels around
   the lit thing, catches every tap, and shows the guide block. The lobby's own components only get
   `data-tutorial-target` attributes (the Account button, which floats over the hero carousel, gets
   `data-tutorial-block`); none of them learns a "locked" state.
4. **State machine.** `useTutorial` derives the phase from the server's step, an unsaved local step and "is a run
   active", keeps the line index, and saves progress in the background with retries.
5. **Skip, replay, DEV.** Skip asks through the existing `ConfirmDialog`. The Account screen gets "Replay tutorial"
   (at every step in a DEV build). A DEV-only device switch keeps the tutorial out of the existing E2E specs.

No Phaser code, bridge event or run rule changes.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3.5 (TSX) + `@emotion/css`, Vite, Vitest + happy-dom + `@vue/test-utils`, Cypress 15;
server: NestJS 11, Drizzle ORM, class-validator. `sharp` (already a dev dependency) once, by hand, for the stand-in
picture. No new dependency.

**Storage**: Postgres `player_states.tutorial_step` (one migration with a backfill); one DEV-only `localStorage` key

**Testing**: Vitest for the pure rules, the script's validity, `useTutorial`, the components and the changed
composables; server Vitest (PGlite) for the action, run start, new-account value, schema check and backfill; one new
Cypress spec for the real geometry and the full flow; the whole existing suite stays green

**Target Platform**: web, mobile-first (phones in portrait), desktop and later Steam

**Project Type**: game client (Vue + Phaser) with a NestJS server sharing `src/types` and `src/data`

**Performance Goals**: no visible stutter in the lobby while a line types (SC-008): one text node changes per
letter, the bubble never reflows (the whole line is laid out from the first frame), and all motion is `transform`
and `opacity`

**Constraints**: constitution II (progress through actions only), V (touch first, GPU-friendly motion, every
listener cleaned up), VI (no new dependency, DEV switch gated by `import.meta.env.DEV`); lines at most 140
characters; guide picture at most 150 KB

**Scale/Scope**: about 10 new files in `src/` (1 type file, 2 data files, 1 composable, 4 component files, 1
picture, 1 source record), about 12 edited; server: 5 files edited, 1 migration; about 14 test files; 1 new Cypress
spec and 2 Cypress support edits; `docs/vision.md`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|---|---|---|
| I. Bridge-only boundary | No Phaser code and no bridge event. New `src/types/tutorial.ts` and `src/data/tutorial.*.ts` import only `@/types`/`@/data` (the server copies them); the picture is imported by a component, never by `src/data`. Components reach the server only through composables. | Pass |
| II. Server-owned state | The step lives in `player_states`; the client sends events (`tourDone`, `finish`, `restart`), never a step; the server applies the transition and returns the state. The device keeps no tutorial progress (the unsaved local step lives in memory only). The DEV switch is a dev setting, not progress. | Pass |
| III. Test-first | Every task starts with failing tests. Existing specs are not weakened: client fixtures without `tutorialStep` read as `finished`, and the E2E suite gets the DEV switch seeded in its support file. Three server specs that state the exact state or action shape (`sharedTypes`, `playerState`, `playerActions`) are updated in T002, with the reason. | Pass |
| IV. Strict TS & style | Typed script and events, no `any`, TSX `defineComponent`, Emotion object styles at the bottom, `rem`; inline styles only for the measured rectangles. | Pass |
| V. Mobile performance | Touch-sized buttons; motion with `translate3d` and `opacity`; panel geometry is not animated; layout maths are pure functions outside render; the `keydown`, `keyup`, `resize`, `scroll` listeners, the `ResizeObserver` and the animation frame are all removed on unmount. | Pass |
| VI. Simplicity | One overlay instead of a lock flag in five components; no new dependency; no new route (the action path is reused, and `restart` doubles as the DEV reset); the DEV switch is behind `import.meta.env.DEV`. | Pass |
| VII. Security | The action goes through the existing guard, idempotency, row lock and per-account throttle; it is atomic and safe to retry; nothing is logged. | Pass |
| VIII. Fair economy | The tutorial grants nothing and changes no currency or item, so no ledger entry. | Pass |
| IX. Portable run logic | No run rule changes. The step transitions are pure and shared (`tutorial.rules.ts`). | Pass |

Post-design re-check (after Phase 1): unchanged, all pass. No Complexity Tracking entries.

## Design

Reasons in [research.md](research.md), shapes in [data-model.md](data-model.md), contracts in
[contracts/server-api.md](contracts/server-api.md) and [contracts/tutorial-ui.md](contracts/tutorial-ui.md),
validation in [quickstart.md](quickstart.md).

**Shared layer**

1. **Types** (data-model 2): `src/types/tutorial.ts`; `PlayerStateDto.tutorialStep` and the `tutorial` action in
   `src/types/api.ts`.
2. **Rules** (contract S5): `src/data/tutorial.rules.ts`.
3. **Script** (data-model 3, FR-040): `src/data/tutorial.config.ts` with the spec's draft lines.

**Server** (contract S1 to S4, research R1 to R4)

4. `server/src/db/schema.ts`: the column and its check; a generated migration plus the hand-written backfill.
5. `player-state.service.ts`: `startingValues()` writes `notStarted`; `toDto` sends the step.
6. `player/dto/player-action.dto.ts` and `actions.service.ts`: the `tutorial` action, applying
   `applyTutorialEvent`.
7. `runs/runs.service.ts`: inside the existing `player_states` update of a run start (the private `begin`, called
   by `start`), `tutorialStepAfterRunStart`.

**Client state** (research R5, R12)

8. `useGameState`: `tutorialStep` in the state (not in the snapshot: nothing reads it there), `applyServerState`
   (missing reads as `finished`) and `clearState` (blank state: `finished`, so nothing shows before the first load).
9. `usePlayerActions`: `sendTutorialEvent(event)` through `runAction`; notice scope `tutorial`.
10. `usePersistence`: `isDevTutorialOff()`.
11. `useTutorial` (data-model 4, contract U1, U2, U6, U7): the state machine. It imports `useGameState`,
    `usePlayerActions`, `useRunSession`, `useRunSync`, `useAuth`, `useAdmin`, `useConnection`; its watchers are
    app-lifetime registrations made once at module load, like those of `usePlayerActions`.

**UI** (research R6 to R11, contract U2 to U5)

12. `src/components/meta/tutorial/tutorialLayout.ts`: `dimPanels`, `placeGuide`.
13. `TypewriterText.tsx`: the letter-by-letter line.
14. `GuideBubble.tsx`: picture, name, line, continue mark, Ready! and Skip.
15. `TutorialOverlay.tsx`: target lookup and measuring, panels, cover, click and key handling, the skip question.
16. `src/assets/guide/guide.webp` and `SOURCES.md` (the stand-in).
17. `zIndex.tutorial` in `src/styles/tokens.ts`; `NavigationShell` mounts the overlay and marks `currencies` and
    `tabs`; `HomeView` marks `heroes`, `stage` and `start`; `AccountButton` is marked `data-tutorial-block`.
18. `AccountView`: "Replay tutorial". `GuestReminder`: waits on `useTutorial().active`. `FreshStartNotice`: reports
    its open state.

**Tests and docs**

19. Cypress: the DEV switch seed and `cy.showTutorial()` in `cypress/support`; `cypress/e2e/tutorial.cy.ts`.
20. `docs/vision.md`: the tutorial entry (FR-046).

## Requirement coverage

| Requirements | Where |
|---|---|
| FR-001, FR-009 to FR-012 | `GuideBubble`, `TypewriterText`, `tutorialLayout` (contract U4, U5); script validity test (140 characters) |
| FR-002 to FR-008 | `TypewriterText`, `visibleLetterCount`, `useTutorial` input rules (contract U2) |
| FR-013 to FR-016 | `tutorialPhase`, `useTutorial().shown` (contract U1), the migration backfill (S4) |
| FR-017 to FR-023 | `tutorial.config.ts`, `TutorialOverlay` (research R6, R7) |
| FR-024 to FR-029 | overlay panels on the `start` target, `startRun` transition (S3), `closing` phase, `GuestReminder` |
| FR-030 to FR-033 | `GuideBubble` Skip + `ConfirmDialog`, `AccountView`, `useTutorial().replay` (contract U3, U7) |
| FR-034 to FR-039 | `tutorial_step`, the `tutorial` action, `useTutorial` local step and retries (S1 to S4, U6) |
| FR-040 to FR-042 | `tutorial.config.ts`, `src/assets/guide/` (research R11) |
| FR-043 | styles in the three components (contract U5) |
| FR-044, FR-045 | DEV replay button (U7), `isDevTutorialOff` and the Cypress seed (U8) |
| FR-046 | `docs/vision.md` |

## Project Structure

### Documentation (this feature)

```text
specs/044-new-player-tutorial/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── server-api.md
│   └── tutorial-ui.md
├── checklists/requirements.md
└── tasks.md                 # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── types/
│   ├── tutorial.ts                      # new
│   └── api.ts                           # tutorialStep, tutorial action
├── data/
│   ├── tutorial.rules.ts                # new
│   └── tutorial.config.ts               # new
├── composables/
│   ├── useTutorial.ts                   # new
│   ├── useGameState.ts                  # tutorialStep
│   ├── usePlayerActions.ts              # sendTutorialEvent, scope "tutorial"
│   └── usePersistence.ts                # isDevTutorialOff
├── components/meta/
│   ├── tutorial/
│   │   ├── TutorialOverlay.tsx          # new
│   │   ├── GuideBubble.tsx              # new
│   │   ├── TypewriterText.tsx           # new
│   │   └── tutorialLayout.ts            # new
│   ├── NavigationShell.tsx              # overlay mount, 2 targets
│   ├── HomeView.tsx                     # 3 targets
│   ├── AccountButton.tsx                # data-tutorial-block
│   ├── AccountView.tsx                  # Replay tutorial
│   ├── GuestReminder.tsx                # waits for the tutorial
│   └── FreshStartNotice.tsx             # reports open state
├── assets/guide/
│   ├── guide.webp                       # new (stand-in)
│   └── SOURCES.md                       # new
└── styles/tokens.ts                     # zIndex.tutorial

server/
├── drizzle/0014_*.sql                   # new (column, check, backfill)
└── src/
    ├── db/schema.ts
    ├── player-core/player-state.service.ts
    ├── player/dto/player-action.dto.ts
    ├── player/actions.service.ts
    └── runs/runs.service.ts

tests/unit/
├── data/tutorialRules.spec.ts, tutorialConfig.spec.ts          # new
├── composables/useTutorial.spec.ts                             # new
├── components/tutorial/*.spec.ts                               # new (layout, typewriter, bubble, overlay,
│                                                               #      guidePicture: file exists, size)
└── existing specs extended: useGameState, usePlayerActions, apiTypes, AccountView, HomeView/NavigationShell,
    GuestReminder, AppFreshStart, persistence

server/test/
├── tutorial.spec.ts                     # new (action, run start, new account, dev reset, backfill)
└── schema.spec.ts                       # tutorial_step check

cypress/
├── support/server.ts, commands typing   # DEV switch seed, cy.showTutorial
└── e2e/tutorial.cy.ts                   # new
```

**Structure Decision**: the existing layout. The tutorial's UI gets its own folder under `src/components/meta/`
because later slices (in-battle tips, other tabs) will add to it; everything else goes where its kind already lives.

## Complexity Tracking

No constitution violations.

## Revision 1

**Input**: spec section "Revision 1" (FR-047 to FR-067, US6 to US8, SC-011 to SC-014, the Revision 1 draft script and
its "Decisions taken"). Slice 1 (T001 to T017, T019) is built; T018 (the user's phone play-test) stays open and is
folded into Revision 1's play-test (T033). Checked against the working tree of `044-new-player-tutorial` on
2026-12-06.

### Summary

1. **Two more remembered facts on the server.** `player_states` gets `tutorial_tours_done` (a JSON list of the side
   tours that are done: `skills`, `blacksmith`), sent as `PlayerStateDto.tutorialToursDone`. The existing `tutorial`
   action gets two events, `skillsTourDone` and `blacksmithTourDone`; `restart` also empties the list (Replay and the
   DEV reset, FR-065). One new migration, `0015` (0014 is already applied to the dev database). The four-value step
   machine does not change: the Character tour lives inside the `closing` phase, so `battleStarted` still means "the
   closing is due" and an interrupted Character tour restarts at "Welcome back" (US6 scenario 6).
2. **The script grows.** `closing` becomes "Welcome back", a line that asks for the Character tab, and six Character
   lines; two new phases, `skillsTour` and `blacksmithTour`, each start with a tab line. Every line now names the tab
   it shows on (`tab`) and a tab line names the tab it asks for (`opensTab`). Seven draft lines are corrected (six to
   match the game's rules, one so it holds for a point from anywhere; research R27; the spec's Revision 1 table is
   updated).
3. **Tab lines.** A `wait: "tab"` line lights one tab button and leaves only that button usable (an interactive hole,
   like START BATTLE). `useTutorial` watches the active tab: when it equals the line's `opensTab` the line moves on.
   That one rule covers both "tapping the tab moves on" (FR-054) and "already on the tab: the tab line is left out"
   (FR-062).
4. **Side tours, once per lobby visit.** `NavigationShell` opens a "lobby visit" when it mounts and closes it when it
   unmounts (the lobby appearing on launch, after a run, or after an account change). Once per visit, as soon as the
   state is loaded and no run is active, `useTutorial` picks at most one side tour: none while the first tutorial is
   not finished; otherwise the Skills tour if it is not done and the selected hero has an unspent passive point (D6); otherwise the
   Blacksmith tour if it is not done and any upgrade material is owned. A DEV grant or a material picked up later in
   the same visit starts nothing until the next visit (FR-057, FR-059, FR-061). Conditions come from the account state
   the client already holds (`heroProgression[selectedHeroId].passivePoints`, `materials`); the server does not need
   to know what is due.
5. **Placement (FR-047, FR-048).** One pure function, `layoutTutorial`, replaces `placeGuide`: it places Skip first
   (bottom right just above the tab bar; bottom left when the lit thing is there; just above the lit thing at the
   right, inside the safe area, when both corners are taken: FR-047 as amended), then the guide, always at the left
   margin: beside a lit thing on a wide screen when the space to its left fits the guide, else directly under it, else
   directly above it, else (a lit thing too tall for the screen) under the lit thing's top part, which is all that
   stays lit (FR-048's tall-target bullet). Skip is never covered: when nothing fits, Skip stays in the bottom band and
   the guide gives way. Lines that light nothing put the guide under the gold and diamond counts and keep it off the
   stage card and START BATTLE (marked `data-tutorial-avoid`); on a small phone the guide may move up over the counts
   (nothing is lit on those lines).
6. **Look (FR-049 to FR-052).** Skip leaves the bubble and becomes an overlay button. The bubble turns opaque
   parchment with dark text, a gold edge and a left tail pointing at the creature. The lit area's outline gets
   rounded corners and a gold glow that pulses every 1.5 s (opacity only). The creature is the CraftPix "Flying
   Monster - 01": its 18 "Idle Blinking" frames, packed once into one WebP strip (measured 82 KB), played with a CSS
   `steps(18)` `translate3d` loop, frame 0 under reduced motion.
7. **Targets.** Twelve new `data-tutorial-target` values on the three screens and the three tab buttons, one
   `data-tutorial-viewport` marker (to clip lit boxes to the visible view) and two `data-tutorial-avoid` markers. The
   START wrapper hugs its content so START's lit area is the button, not a full-width band.

No Phaser code, bridge event or run rule changes: every condition is read from account state when the lobby appears.

### Design decisions

Reasons and alternatives are in [research.md](research.md) R15 to R29; shapes in [data-model.md](data-model.md)
(sections 1a, 2a, 3a, 4a and 6); contracts in [contracts/server-api.md](contracts/server-api.md) (S1a, S2a, S5a, S6)
and [contracts/tutorial-ui.md](contracts/tutorial-ui.md) (U1a to U8a, U9, U10).

**Server storage for the two side tours** (R15, R16)

- Column `tutorial_tours_done jsonb NOT NULL DEFAULT '[]'` with the check
  `jsonb_typeof(...) = 'array' AND tutorial_tours_done <@ '["skills","blacksmith"]'`, built from `TUTORIAL_TOURS` the
  way the step check is built from `TUTORIAL_STEPS`. Migration `0015` is generated (no backfill: existing accounts
  get the tours like new ones, spec decision). `startingValues()` writes `[]` (the dev reset uses it).
- Events on the existing action, applied by two pure functions in `src/data/tutorial.rules.ts`:

  | Event | `tutorialStep` | `tutorialToursDone` |
  |---|---|---|
  | `tourDone` | `notStarted` becomes `tourDone` | unchanged |
  | `finish` | `finished` | unchanged |
  | `restart` | `notStarted` | `[]` |
  | `skillsTourDone` | unchanged | `skills` added |
  | `blacksmithTourDone` | unchanged | `blacksmith` added |

  `applyTutorialEvent` must name `tourDone` explicitly: today any event that is not `finish` or `restart` falls
  through to the `tourDone` rule. The DTO needs no change (`event` is already a string of at most 64 characters, and
  the service checks it with `isTutorialEvent`).

**The Character tour inside the first tutorial** (R17)

- `closing` = `closing-1` ("Welcome back"), `closing-tab` (asks for the Character tab), `character-1` to
  `character-6`. Tapping through `character-6`, or Skip then Yes on any of these lines, sends `finish` as before
  (FR-053). No new step: a reload anywhere in the closing restarts it at `closing-1`, and the phase change from `none`
  selects the Battle tab (U1a).

**Tours due, ordered, once per visit** (R18)

- `beginLobbyVisit()` / `endLobbyVisit()`: module-level exports of `src/composables/useTutorial.ts` (the same form as
  `flushTutorialSave`), imported by `NavigationShell` and called from its `onMounted` (after `flushTutorialSave`) and
  `onUnmounted`. The pick runs once per visit, when the visit is open, the state is
  ready and no run is active (so a declined resume offer still counts as the lobby appearing). If the first tutorial
  is not finished at that moment, this visit has no side tour, also after the tutorial finishes in it (the closing
  and the Character tour used the visit).
- `dueTutorialTour(toursDone, hasUnspentPassivePoint(heroProgression, selectedHeroId), hasUpgradeMaterial(materials))`
  takes Skills before Blacksmith; the point must be on the selected hero, whose points the Skills screen shows (D6); `toursDone` is the
  union of the server's list and the tours finished on this device in this session. The phase is
  `tutorialPhaseWithTour(step, hasActiveRun, visitTour)`: the first tutorial's phase when it has one, otherwise the
  picked side tour's phase while no run is active, otherwise `none`.
- Finishing a side tour (last line, or Skip then Yes, FR-063) marks it done locally at once, ends it for this visit and
  saves `<tour>TourDone` in the background with retries (FR-066). Closing the game or changing the account before the
  save lands leaves it not done (FR-064).

**Tab-request lines** (R19)

- `wait: "tab"`, `interactive: true`, target `tabCharacter` / `tabSkills` / `tabBlacksmith`, `tab: null` (it shows on
  any tab: the tab bar is on every tab), `opensTab` set. No continue mark; a tap elsewhere only completes the line.
- An app-lifetime watcher on (current line, active tab) calls `next()` when the line waits for a tab and that tab is
  active. Tapping the lit tab switches tabs through `NavigationShell`'s own handler; the tutorial never switches tabs
  itself except Battle for the first tutorial (U1a). When a side tour starts on its own tab the watcher moves past the
  tab line at once (FR-062). The tour then opens on its first explaining line, which is written to stand
  alone: `skills-1` ("Every level-up gives your hero one point. Your unspent points show here.", lighting the points)
  and `blacksmith-1` ("The Blacksmith works in two modes: Upgrade and Enhance."). The tab lines themselves say only what
  is true for a point or material from anywhere (`skills-tab`: "You have a skill point to spend! Tap the Skills tab.",
  coordinator D5; R27).
- `shown` rule 7 becomes "the line's `tab` is null or is the active tab" (FR-056). The guide still never shows during
  a run (the overlay lives in `NavigationShell`).

**New targets and markers** (R20)

| Attribute | Element | File |
|---|---|---|
| `data-tutorial-target="tabCharacter"`, `"tabSkills"`, `"tabBlacksmith"` | the three tab buttons | `NavigationShell.tsx` |
| `data-tutorial-viewport` | the view area (`viewportStyle` div) | `NavigationShell.tsx` |
| `data-tutorial-avoid` | the stage card container, the START wrapper | `HomeView.tsx` |
| `characterSlots` | the three-column slot area (`stageAreaStyle`) | `PaperDollView.tsx` |
| `characterPower` | the ATK / HP summary bar | `CharacterView.tsx` |
| `characterInventory` | the "My Equipment" section | `CharacterView.tsx` |
| `characterStats` | the panel root | `CharacterStatsPanel.tsx` |
| `skillsPoints` | the points badge | `SkillTreeView.tsx` |
| `skillsTree` | the tree canvas (`skill-tree-canvas`, 300 px wide, so a wide screen has room to its left) | `SkillTreeView.tsx` |
| `blacksmithModes` | the Upgrade / Enhance switch | `BlacksmithView.tsx` |
| `blacksmithInventory` | the inventory column | `BlacksmithView.tsx` |
| `blacksmithAnvil` | the `<aside>` of each anvil (`data-testid` `upgrade-anvil` / `enhance-anvil`; the components return fragments, so the `<aside>` is the element to mark; one anvil renders at a time) | `UpgradeAnvil.tsx`, `EnhanceAnvil.tsx` |

The START wrapper in `HomeView` drops `width: 100%` for `alignSelf: center` and `maxWidth: 100%`: nothing visible
changes outside the tutorial, and the lit START area (and its ring) becomes the button, with its message when one
shows, instead of a full-width band. On a wide screen Skip then keeps its bottom-right corner on the START BATTLE
line; on a phone the button is too wide for either corner and Skip sits just above it (step 1 below, R20, R21).

**Placement algorithm** (R21, R22; contract U5a)

`layoutTutorial(input)` in `tutorialLayout.ts` (pure, numbers in and out). Inputs: the overlay area, the safe box,
the tab bar's top, the lit box (clipped to the area, and to the view for targets inside `data-tutorial-viewport`), the
counts' box (anchor), the avoid boxes (no-target lines only), the measured guide and Skip sizes, the gap (12 px).

1. **Skip**: the bottom band's top = tab bar top − gap − Skip height. Bottom right; bottom left when bottom right
   meets the lit box; else *above the lit box* at the right (bottom one gap above the lit box's top), clamped so its top
   is not above the safe box's top (FR-047 as amended: START BATTLE on a phone, or the Blacksmith anvil scrolled to the
   bottom of a phone). If the clamped spot still meets the lit box (a lit thing that reaches the top of the screen),
   Skip goes back to the bottom right and the line goes straight to the cap (step 3).
2. **Room for the guide**: the safe box from its top down to one gap above Skip's top. The guide's left edge is always
   the safe box's left edge (FR-048, SC-011).
3. **Lit lines**, first that fits inside the room: *left* (the space left of the lit box minus the gap fits the guide's
   width: top level with the lit box, clamped); *below* (directly under it); *above* (directly over it, its bottom at
   most the room's bottom); *cap* (none fits: Skip moves to the bottom band (bottom right; the cut lit box is above
   it), the room is rebuilt from that Skip, and the lit box keeps its top part, down to one gap above where the guide
   fits at the room's bottom; the dropped part is dimmed; FR-048's tall-target bullet). If the cap would leave under
   48 px lit, nothing fits: Skip stays in the bottom band, the lit box is cut to end one gap above Skip, and the guide
   gives way (clamped into the room, `fits: false`, the only case where it may cover part of the lit box). Skip is
   therefore never covered by the guide or the lit box (SC-014, no exception).
4. **Unlit lines**: under the counts (anchor bottom + gap, `anchor`). If that box meets an avoid box (the stage card or
   START), the guide moves up (`free`): top = max(room top, highest avoid box's top − gap − guide height). It may then
   overlap the gold and diamond counts (nothing is lit on these lines; coordinator decision D2). `fits: false` only if
   the guide still meets an avoid box. On 1280 x 800 the guide (24rem) stays left of the 26rem stage card column, so it
   never covers it (SC-011).
5. **Tall targets** (R22): before measuring, a target is tall when its height + gap + guide height is more than the
   view's height minus the Skip band (Skip height + 2 gaps), the same room the cap uses. A tall target is scrolled so
   its top meets the top of its nearest scrollable ancestor (the first ancestor whose computed `overflow-y` is `auto` or
   `scroll` and whose `scrollHeight > clientHeight`), by setting that ancestor's `scrollTop`; a tall target with no such
   ancestor (the Blacksmith at 1280 x 800 has no vertical scroller) is not scrolled and is measured as it is; every
   other target keeps `scrollIntoView({ block: "nearest" })`. `scrollIntoView({ block: "start" })` is not used: browsers also scroll
   `overflow: hidden` ancestors (the shell, the view area) to satisfy it. When the lit box is only the target's top
   part (cut by the cap or by the view's edge), the highlight is marked `data-capped="true"` and that part counts as the
   lit thing (FR-010, SC-012 as amended).

**Detached Skip** (R23): `tutorial-skip` becomes a child of the overlay root (`pointer-events: auto`, at least 2.75rem
high), placed with `translate3d` from the layout, with `data-spot` (`bottomRight`, `bottomLeft`, `aboveLit`). Its click stops
propagation (not a tap) and opens the question. The key rule lets Enter and Space through on it; when the question
closes, focus returns to it. It is hidden (`visibility: hidden`) together with the guide until the first measure of a
shown overlay, so neither flashes at 0,0.

**Bubble, tail, colours** (R24): `guideBubblePalette` in `src/styles/tokens.ts`: background `colors.parchment`
(#e8d9b1, opaque), text `colors.inkDeep` (contrast about 14:1), name `colors.bronze` (about 7:1), edge `colors.gold`,
continue mark `colors.bronzeRim`. The tail is two static CSS triangles (`::before` gold edge, `::after` parchment fill)
centred on the bubble's left side; the creature sits left of the bubble, vertically centred, so it is level with the
tail. The guide block is at most min(24rem, the safe box's width) wide (24rem is 16 px less than slice 1, so it fits
beside a 26rem stage card column at 1280 px; on a 390 px phone the safe box's 374 px wins). The actions row has a fixed height per kind of line (continue mark, Ready!, none) so a line never changes
height when it finishes typing (no re-placement mid-line).

**Brightened lit area** (R25, changed by Revision 2): no ring and no glow. A highlight box equal to the lit box,
`border-radius: radius.lg`, `pointer-events: none`, brightens what is under it with a static
`backdrop-filter: brightness(1.25)` (and the `-webkit-` form for older iOS Safari); nothing animates, so reduced motion
needs no case. `TUTORIAL_RING_PULSE_MS` is removed. Four corner fillers (`holeCorners(lit, radius)`, dim colour as a
radial gradient, `pointer-events: none`) round the hole itself, so no square lit corner shows outside the highlight. The
hole is never grown: on a tab line a grown hole would let a tap reach the neighbouring tab.

**Animated creature** (R26): `src/assets/guide/guide-sprite.webp`, 18 frames of 240 x 152 (0.4 of 600 x 380) side by
side, 4320 x 152, WebP quality 80, alpha quality 90, effort 6 (measured 82,274 bytes during planning; budget
150 KB for every image in `src/assets/guide/`). `GUIDE_SPRITE` (`frames`, `frameWidth`, `frameHeight`, `loopMs: 1200`)
lives in `src/data/tutorial.config.ts`. `GuideBubble` shows a 5.5rem wide box (aspect `GUIDE_SPRITE.frameWidth / GUIDE_SPRITE.frameHeight`, `overflow: hidden`)
holding the strip as an `<img>` 1800% wide, animated `translate3d(0,0,0)` to `translate3d(-100%,0,0)` with
`steps(18)`, infinite; reduced motion: `animation: none` (frame 0). The art faces right, so no mirroring. The slice 1
idle bob is removed (FR-052 replaces it); the entrance (fly in) stays. The strip is made once by a `node` command run
from the repository root that reads the pack from `GUIDE_PACK_DIR` (outside the repository; nothing from the pack is
executed or committed); the command, the pack (`craftpix-781198-flying-monster-2d-character-sprites`, CraftPix id
781198), the frames used, the scale and the CraftPix licence terms go in `src/assets/guide/SOURCES.md` in the style of
`src/assets/heroes/SOURCES.md` and `src/assets/effects/SOURCES.md`. The stand-in `guide.webp` is deleted.

**Keeping tours out of existing tests** (R28): the client reads a missing `tutorialToursDone` as "all done" (the
blank state too), the shared fixture `buildPlayerStateDto` defaults to both tours done, and the DEV device switch hides
the side tours like the rest (FR-067).

### Touched files

```text
src/types/tutorial.ts            # TutorialTour, TutorialTab, events, phases, targets, wait "tab", line tab/opensTab
src/types/api.ts                 # PlayerStateDto.tutorialToursDone
src/data/tutorial.rules.ts       # tours, events, due tour, phase with tour, tours-done helpers
src/data/tutorial.config.ts      # closing + Character lines, skillsTour, blacksmithTour, GUIDE_SPRITE,
                                 # (Revision 2: TUTORIAL_RING_PULSE_MS removed; the target-to-tab map lives in the config test)
src/composables/useGameState.ts  # tutorialToursDone
src/composables/useTutorial.ts   # line tab, tab lines, lobby visits, side tours, tour saves
src/components/meta/NavigationShell.tsx   # tab targets, viewport marker, visit calls
src/components/meta/HomeView.tsx          # avoid markers, START wrapper hugs its content
src/components/meta/{PaperDollView,CharacterView,CharacterStatsPanel,SkillTreeView,BlacksmithView,
                     UpgradeAnvil,EnhanceAnvil}.tsx   # data-tutorial-target only
src/components/meta/tutorial/tutorialLayout.ts   # layoutTutorial, holeCorners, isTallTarget (placeGuide removed)
src/components/meta/tutorial/TutorialOverlay.tsx # Skip, measuring, layout, tall targets, ring, corners
src/components/meta/tutorial/GuideBubble.tsx     # sprite, tail, palette, no Skip
src/styles/tokens.ts             # guideBubblePalette
src/assets/guide/guide-sprite.webp (new), guide.webp (deleted), SOURCES.md (rewritten)
server/src/db/schema.ts, server/drizzle/0015_*.sql (+ meta snapshot and journal)
server/src/player-core/player-state.service.ts, server/src/player/actions.service.ts
tests: tutorialRules, tutorialConfig, useGameState, usePlayerActions, useTutorial, tutorialLayout, GuideBubble,
       TutorialOverlay, guidePicture, NavigationShell, HomeView, CharacterView, PaperDollView, CharacterStatsPanel,
       SkillTreeView, BlacksmithView, UpgradeAnvil, EnhanceAnvil, AccountView, apiTypes, tokens specs;
       tests/helpers/playerStateFixture.ts; server/test/{tutorial,schema,sharedTypes,playerState,playerActions}.spec.ts
cypress/e2e/tutorial.cy.ts (+ typed PlayerStateDto fixtures under cypress/ if typecheck flags them)
docs/vision.md
```

Not touched: `server/src/player/dto/player-action.dto.ts`, `server/src/runs/runs.service.ts`, `usePlayerActions.ts`
(its `sendTutorialEvent` takes `TutorialEvent`, which grows by itself), `usePersistence.ts`, `src/game/`.

### Requirement coverage (Revision 1)

| Requirements | Where |
|---|---|
| FR-047, SC-014 | overlay Skip + `layoutTutorial` step 1 (U3a, U5a) |
| FR-048, FR-010, SC-011 | `layoutTutorial` steps 2 to 4, avoid markers, viewport clip (U5a) |
| FR-049, FR-050 | `GuideBubble` tail, `guideBubblePalette` (U10) |
| FR-051 | ring, glow layer, corner fillers (U5a, U10) |
| FR-052 | `guide-sprite.webp`, `GUIDE_SPRITE`, `SOURCES.md` (U10, research R26) |
| FR-053 to FR-056, US6 | closing script, tab lines, line `tab` (U1a, U2a) |
| FR-057 to FR-062, US7, US8, SC-013 | lobby visits, `dueTutorialTour`, side tour scripts (U9) |
| FR-063 | `confirmSkip` by phase (U3a) |
| FR-064 | `tutorial_tours_done`, tour events, `localToursDone`, `pendingTourSaves` (S1a, S2a, U6a) |
| FR-065 | `restart` empties the list; `replay()` clears local tour state (S2a, U7a) |
| FR-066 | same blockers, typewriter, keys and saves as the first tutorial (U1a, U2a, U6a) |
| FR-067 | DEV switch, fixtures default, missing field = all done (U8a) |
| SC-012 | targets + tall-target rule; E2E at 390 x 844 (T031) |

### Constitution check (Revision 1)

| Principle | Check | Result |
|---|---|---|
| I. Bridge-only boundary | No Phaser code or bridge event; side-tour conditions are read from `useGameState`. New shared code in `src/types/tutorial.ts` and `src/data/tutorial.*.ts` imports only `@/types` / `@/data`; the sprite is imported by `GuideBubble`, never by `src/data`. | Pass |
| II. Server-owned state | Done tours live in `player_states`; the client sends events, never the list; "due" is derived from server-owned state. Local tour state is in memory only. | Pass |
| III. Test-first | Every task starts with failing tests. Tests that encode replaced slice 1 behaviour are updated in the task that changes it, with the reason: `placeGuide` tests (T029, FR-048), Skip-in-the-bubble tests (T029, FR-047), the closing's 2-line and finish-after-`closing-2` tests (T027, FR-053), the server whole-state shapes (T022). | Pass |
| IV. Strict TS & style | Typed events, tours, targets; no `any`; Emotion object styles at the bottom; inline styles only for measured positions and sizes. | Pass |
| V. Mobile performance | All motion is `transform`/`opacity` (sprite `translate3d` steps, ring glow opacity, entrance); the panel geometry is not animated; layout maths are pure; every listener, observer and frame is removed on hide and unmount; one 82 KB image. | Pass |
| VI. Simplicity | No new dependency, route, action type or script; one column; `placeGuide` and `guide.webp` are deleted, not left; no config value exists only for a test (the target-to-tab map lives in the config test), and every `GUIDE_SPRITE` field is read at runtime (the creature box's aspect ratio comes from `frameWidth / frameHeight`). | Pass |
| VII. Security | Same action path (guard, idempotency, row lock, throttle); the column has a check constraint; nothing logged. | Pass |
| VIII. Fair economy | Tours grant nothing; no ledger entry. | Pass |
| IX. Portable run logic | No run rule changes; transitions stay pure and shared. | Pass |

### Risks

- **Tall lit things.** The Skills tree canvas (788 px) is taller than a phone's view (and than the view at
  1280 x 800), and a long inventory can be too: only their top part is lit (R22; spec FR-048, SC-012 and US6 scenario 3
  as amended by the coordinator, D1). The parts the lines talk about (the root and the first paths; the Gear and
  Materials switch and the first rows) are at the top.
- **`tutorial.config.ts` is bundled by Cypress** (`cypress/e2e/tutorial.cy.ts` imports it and Cypress has no `@/`
  alias): it must keep type-only imports. A config test checks it (T021).
- **The dev database already has 0014.** 0014 is not edited; 0015 is new.
- **Random XP and loot in the E2E first battle.** The closing test marks both side tours done before its reload, so a
  level or a scroll from that short battle cannot bring a side tour in (T031).
- **The first battle usually gives a level.** By the spec's decisions the Skills tour then comes on the next lobby
  appearance, not right after the Character tour. Kept as specified (coordinator D4); **open question for the user at
  the gate**: should it come right after the Character tour instead (about 20 guide lines in a row)?
- **The no-wave guard** (`tests/unit/ci/noWaves.spec.ts`) scans `src/` and `server/src/`: no new identifier, comment
  or line may contain the word.
