# Data Model: New Player Tutorial, Slice 1

## 1. Tutorial step (server-owned, per account)

Stored in `player_states.tutorial_step` (text, not null, default `'notStarted'`, check constraint on the four values),
sent as `PlayerStateDto.tutorialStep`, kept in the client's `useGameState` state as `tutorialStep`.

| Value | Meaning |
|---|---|
| `notStarted` | The tour has not been seen to its end. |
| `tourDone` | The tour was tapped through; the START BATTLE step shows. |
| `battleStarted` | A run was started from the START BATTLE step. |
| `finished` | Played to the end, skipped, or an account from before the feature. |

Order (used for "the later of two steps"): `notStarted` < `tourDone` < `battleStarted` < `finished`.

### Transitions

| From | Trigger | To | Who |
|---|---|---|---|
| `notStarted` | event `tourDone` | `tourDone` | client action |
| `tourDone` | a run starts | `battleStarted` | server, inside the run start (`RunsService.start`) |
| any | event `finish` (closing tapped through, or Skip confirmed) | `finished` | client action |
| any | event `restart` (Replay, DEV reset) | `notStarted` | client action |
| any other pair | any event | unchanged | |

A run that starts at `notStarted`, `battleStarted` or `finished` changes nothing.

New accounts and a dev reset (`startingValues()`) start at `notStarted`. Accounts with a non-active run at migration
time start at `finished` (research R4).

The step never grants or changes anything else (FR-039); no ledger entry is written for it.

## 2. Shared types (`src/types/tutorial.ts`)

```ts
export type TutorialStep = "notStarted" | "tourDone" | "battleStarted" | "finished"
export type TutorialEvent = "tourDone" | "finish" | "restart"

/** What the guide is doing now. `none`: no guide (finished, or waiting for a run to end). */
export type TutorialPhase = "tour" | "startBattle" | "closing" | "none"

/** The things a line can light; the value of `data-tutorial-target`. */
export type TutorialTarget = "currencies" | "heroes" | "stage" | "tabs" | "start"

/** What moves a line on: a tap, the bubble's button, or nothing in the bubble (START BATTLE). */
export type TutorialLineWait = "tap" | "button" | "start"

export interface TutorialLine {
  /** Stable id, unique in the script (for tests and `data-line-id`). */
  id: string
  text: string
  /** The thing lit while the line shows; null dims the whole lobby. */
  target: TutorialTarget | null
  wait: TutorialLineWait
  /** True when the player may use the lit thing during this line. */
  interactive: boolean
}

export type TutorialScript = Record<Exclude<TutorialPhase, "none">, readonly TutorialLine[]>
```

`src/types/api.ts`: `PlayerStateDto` gains `tutorialStep: TutorialStep`; `PlayerAction` gains
`{ type: "tutorial"; event: TutorialEvent }`.

## 3. Tutorial script (`src/data/tutorial.config.ts`)

The one data file of FR-040: `GUIDE_NAME` ("Pip"), `TUTORIAL_LABELS` (Skip, Ready!, "Skip the tutorial?", Yes, No,
"Replay tutorial", the "tap to continue" label), `TUTORIAL_LETTERS_PER_SECOND` (40), `TUTORIAL_MAX_LINE_LENGTH` (140)
and `TUTORIAL_SCRIPT`.

| Phase | Line ids, in order | target | wait | interactive |
|---|---|---|---|---|
| `tour` | `welcome-1`, `welcome-2`, `welcome-3` | null | tap | false |
| `tour` | `currencies-1` | `currencies` | tap | false |
| `tour` | `heroes-1`, `heroes-2`, `heroes-3` | `heroes` | tap | false |
| `tour` | `heroes-pick` | `heroes` | button | true |
| `tour` | `stage-1`, `stage-2`, `stage-3` | `stage` | tap | false |
| `tour` | `tabs-1` | `tabs` | tap | false |
| `startBattle` | `start-1` | `start` | start | true |
| `closing` | `closing-1`, `closing-2` | null | tap | false |

Texts: the spec's "Draft script" table.

Validity (checked by a unit test over the real script): ids unique; every text non-empty and at most
`TUTORIAL_MAX_LINE_LENGTH`; `wait: "button"` and `wait: "start"` lines are `interactive` with a non-null target;
`wait: "tap"` lines are not `interactive`; no two consecutive lines of a phase have the same text; `startBattle`
has exactly one line, with target `start` and wait `start`;
`tour` and `closing` are not empty and their last line is not `wait: "start"`.

## 4. Client-side tutorial state (`useTutorial`, one per page)

Not persisted; rebuilt from the server's step on every launch.

| State | Type | Meaning |
|---|---|---|
| `localStep` | `TutorialStep \| null` | The furthest step reached on this device in this session that the server has not confirmed yet (research R5). |
| `pendingSave` | `"tourDone" \| "finish" \| null` | The save still to be sent. `finish` replaces a pending `tourDone`. |
| `lineIndex` | number | Index in the current phase's lines. Reset to 0 when the phase changes. |
| `revealAll` | boolean | The player tapped while the line was appearing. |
| `lineDone` | boolean | The whole line is on screen. |
| `skipQuestionOpen` | boolean | "Skip the tutorial?" is showing. |
| `freshStartOpen` | boolean | Reported by the fresh-start notice. |

Derived:

- `step` = the later of `game.state.tutorialStep` and `localStep`.
- `phase` = `tutorialPhase(step, hasActiveRun)`: `finished` gives `none`; an active run gives `none`; then
  `notStarted` gives `tour`, `tourDone` gives `startBattle`, `battleStarted` gives `closing`.
- `shown` = `phase !== "none"`, no blocker (research R9), the Battle tab is active, and the DEV switch is off.
- `line` = the current phase's line at `lineIndex`.

## 5. Device storage

One DEV-only `localStorage` key, `gem-survivor.dev.tutorial-off` (`"1"` hides the tutorial on this device in a
development build). It is not player progress, is never sent to the server and does not exist in a production build
(research R12).

---

# Revision 1 (2026-12-06)

Sections 1 to 5 above still hold except where this part changes them. Reasons: research R15 to R29.

## 1a. Side tours done (server-owned, per account)

Stored in `player_states.tutorial_tours_done` (`jsonb`, not null, default `'[]'`, check: an array whose items are in
`TUTORIAL_TOURS`), sent as `PlayerStateDto.tutorialToursDone`, kept in `useGameState` as `tutorialToursDone`.

| Value | Meaning |
|---|---|
| `[]` | Neither side tour is done (new accounts, existing accounts after migration 0015, after Replay or the dev reset). |
| `["skills"]`, `["blacksmith"]`, `["skills", "blacksmith"]` | Those tours were played to the end or skipped. Always in `TUTORIAL_TOURS` order, no duplicates. |

### Transitions (the step's own transitions in section 1 are unchanged; new events leave the step alone)

| Event | `tutorialStep` | `tutorialToursDone` |
|---|---|---|
| `tourDone` | `notStarted` → `tourDone`, else unchanged | unchanged |
| `finish` | → `finished` | unchanged |
| `restart` | → `notStarted` | → `[]` |
| `skillsTourDone` | unchanged | `skills` added |
| `blacksmithTourDone` | unchanged | `blacksmith` added |
| a run starts | `tourDone` → `battleStarted` | unchanged |

`startingValues()` (new accounts, `POST /dev/player/reset`) writes `[]`. Nothing else changes; no ledger entry.

## 2a. Shared types (`src/types/tutorial.ts`), full Revision 1 shape

```ts
export type TutorialStep = "notStarted" | "tourDone" | "battleStarted" | "finished"
export type TutorialEvent =
  | "tourDone" | "finish" | "restart" | "skillsTourDone" | "blacksmithTourDone"

/** The one-time side tours, in the order they are offered (Skills first). */
export type TutorialTour = "skills" | "blacksmith"

/** What the guide is doing now. `none`: no guide. */
export type TutorialPhase =
  | "tour" | "startBattle" | "closing" | "skillsTour" | "blacksmithTour" | "none"

/** The lobby tabs a line can show on. */
export type TutorialTab = "battle" | "character" | "skills" | "blacksmith"

/** The things a line can light; the value of `data-tutorial-target`. */
export type TutorialTarget =
  | "currencies" | "heroes" | "stage" | "tabs" | "start"
  | "tabCharacter" | "tabSkills" | "tabBlacksmith"
  | "characterSlots" | "characterPower" | "characterStats" | "characterInventory"
  | "skillsPoints" | "skillsTree"
  | "blacksmithModes" | "blacksmithInventory" | "blacksmithAnvil"

/** What moves a line on: a tap, the bubble's button, START BATTLE, or opening a tab. */
export type TutorialLineWait = "tap" | "button" | "start" | "tab"

export interface TutorialLine {
  id: string
  text: string
  target: TutorialTarget | null
  wait: TutorialLineWait
  interactive: boolean
  /** The lobby tab the line shows on; null: any tab (only `wait: "tab"` lines). */
  tab: TutorialTab | null
  /** `wait: "tab"` lines: the tab the player must open. Null on every other line. */
  opensTab: TutorialTab | null
}

export type TutorialScript = Record<Exclude<TutorialPhase, "none">, readonly TutorialLine[]>
```

`src/types/api.ts`: `PlayerStateDto` gains `tutorialToursDone: TutorialTour[]` (doc comment: "The side tours (Skills,
Blacksmith) this account has finished or skipped (feature 044 Revision 1); changed only through the `tutorial`
action."). `PlayerAction`'s `tutorial` member is unchanged (its `event` type grows).

## 3a. The script (`src/data/tutorial.config.ts`), Revision 1

Existing `tour` and `startBattle` lines get `tab: "battle"`, `opensTab: null`. `closing-2` is removed (its text was
replaced by Revision 1). New and changed lines (texts: the spec's Revision 1 draft table, as corrected by R27):

| Phase | Line id | target | wait | interactive | tab | opensTab |
|---|---|---|---|---|---|---|
| `closing` | `closing-1` (unchanged text) | null | tap | false | `battle` | null |
| `closing` | `closing-tab` | `tabCharacter` | tab | true | null | `character` |
| `closing` | `character-1` (gear slots) | `characterSlots` | tap | false | `character` | null |
| `closing` | `character-2` (ATK and HP) | `characterPower` | tap | false | `character` | null |
| `closing` | `character-3` (stats) | `characterStats` | tap | false | `character` | null |
| `closing` | `character-4` (equip) | `characterInventory` | tap | false | `character` | null |
| `closing` | `character-5` (unequip) | `characterSlots` | tap | false | `character` | null |
| `closing` | `character-6` (all open) | null | tap | false | `character` | null |
| `skillsTour` | `skills-tab` (a point to spend) | `tabSkills` | tab | true | null | `skills` |
| `skillsTour` | `skills-1` (points) | `skillsPoints` | tap | false | `skills` | null |
| `skillsTour` | `skills-2` (nodes) | `skillsTree` | tap | false | `skills` | null |
| `skillsTour` | `skills-3` (rank up) | `skillsTree` | tap | false | `skills` | null |
| `skillsTour` | `skills-4` (paths) | `skillsTree` | tap | false | `skills` | null |
| `skillsTour` | `skills-5` (own points; end) | null | tap | false | `skills` | null |
| `blacksmithTour` | `blacksmith-tab` | `tabBlacksmith` | tab | true | null | `blacksmith` |
| `blacksmithTour` | `blacksmith-1` (two modes) | `blacksmithModes` | tap | false | `blacksmith` | null |
| `blacksmithTour` | `blacksmith-2` (gear to the anvil, Materials) | `blacksmithInventory` | tap | false | `blacksmith` | null |
| `blacksmithTour` | `blacksmith-3` (cost, +15) | `blacksmithAnvil` | tap | false | `blacksmith` | null |
| `blacksmithTour` | `blacksmith-4` (rank, failure) | `blacksmithAnvil` | tap | false | `blacksmith` | null |
| `blacksmithTour` | `blacksmith-5` (Enhance, Purity) | `blacksmithModes` | tap | false | `blacksmith` | null |
| `blacksmithTour` | `blacksmith-6` (end) | null | tap | false | `blacksmith` | null |

New constants in the same file:

- `GUIDE_SPRITE = { frames: 18, frameWidth: 240, frameHeight: 152, loopMs: 1200 } as const` (R26). `GuideBubble` reads
  all four: `frames` for the strip's width and `steps()`, `frameWidth / frameHeight` for the creature box's
  `aspect-ratio`, `loopMs` for the loop.
- `TUTORIAL_RING_PULSE_MS = 1500` (FR-051). *(Removed by Revision 2: the lit area no longer pulses.)*

**Where each target lives** (used only by the validity test, so it is a constant in
`tests/unit/data/tutorialConfig.spec.ts`, not in the config; constitution VI): `null` (the shell, every tab) for
`currencies`, `tabs`, `tabCharacter`, `tabSkills`, `tabBlacksmith`; `battle` for `heroes`, `stage`, `start`; `character`
for the four `character*`; `skills` for the two `skills*`; `blacksmith` for the three `blacksmith*`.

The file keeps type-only imports: `cypress/e2e/tutorial.cy.ts` imports it and Cypress has no `@/` alias.

**Validity, added to section 3's rules** (checked by a unit test over the real script):

- A `wait: "tab"` line is `interactive`, its target is `tabCharacter`, `tabSkills` or `tabBlacksmith`, its `tab` is
  null, its `opensTab` is the tab of that button (`tabCharacter` → `character`, and so on), it is never a phase's last
  line, and the next line's `tab` equals its `opensTab`.
- Every other line has a non-null `tab` and a null `opensTab`.
- A line's target lives on its tab: by the map above, the target's tab is null or equals the line's `tab`.
- `closing`: the first line has no target and `wait: "tap"`; the second is the tab line for `character`; the rest are
  on `character` in FR-055's order of targets (`characterSlots`, `characterPower`, `characterStats`,
  `characterInventory`, `characterSlots`, null); its only interactive line is the tab line.
- `skillsTour` and `blacksmithTour`: the first line is a tab line (for `skills` / `blacksmith`), the only interactive
  line; the second line has a target (a tour opens on it when FR-062 drops the tab line); the last line has no target; their targets follow FR-058 (`skillsPoints`, `skillsTree` three times, null) and
  FR-060 (`blacksmithModes`, `blacksmithInventory`, `blacksmithAnvil` twice, `blacksmithModes`, null).
- Section 3's rule "closing at most 2 lines" (FR-027) is replaced by the `closing` rule above (FR-053).

## 4a. Client-side tutorial state (`useTutorial`), Revision 1 additions

| State | Type | Meaning |
|---|---|---|
| `visitOpen` | boolean | `NavigationShell` is mounted (a lobby visit is going on). |
| `visitChecked` | boolean | This visit's side tour has been picked (possibly none). |
| `visitTour` | `TutorialTour \| null` | The side tour of this visit, until it ends. |
| `localToursDone` | `TutorialTour[]` | Side tours finished on this device in this session that the server has not confirmed. |
| `pendingTourSaves` | `TutorialTour[]` | Side tours whose `<tour>TourDone` save has not landed, in order (R29). |

Derived (changed or new):

- `toursDone` = `mergeToursDone(game.state.tutorialToursDone, localToursDone)`.
- `phase` = `tutorialPhaseWithTour(step, hasActiveRun, visitTour)`.
- `active` = `phase !== "none"` and the DEV switch off (unchanged formula; now covers the side tours).
- `shown`: section 4's conditions, with "the Battle tab is active" replaced by "`line.tab` is null or is the active
  tab".
- `lines` = `TUTORIAL_SCRIPT[phase]` for every phase but `none`.

Rules:

- **Visit pick**: when `visitOpen && !visitChecked && game.isReady && !hasActiveRun`: `visitChecked = true`;
  `visitTour = step === "finished" && !devOff ? dueTutorialTour(toursDone,
  hasUnspentPassivePoint(state.heroProgression, state.selectedHeroId), hasUpgradeMaterial(state.materials)) : null`
  (only the selected hero's points count, coordinator D6). `beginLobbyVisit()` and `endLobbyVisit()` are module-level
  exports of `useTutorial.ts` (like `flushTutorialSave`). `beginLobbyVisit()` sets `visitOpen = true`,
  `visitChecked = false`, `visitTour = null` and tries the pick; a watcher tries again when `isReady` or
  `hasActiveRun` changes. `endLobbyVisit()` sets `visitOpen = false` and `visitTour = null`.
- **End of a side tour** (its last line tapped through, or Yes on the skip question during it): the tour is added to
  `localToursDone` and to `pendingTourSaves`, `visitTour = null`, `skipQuestionOpen = false`, then `flush()`.
- **Tab lines**: when the current line has `wait: "tab"` and the active tab equals its `opensTab`, `next()`.
- **Battle tab**: selected only when the phase changes from `none` to `tour`, `startBattle` or `closing`.
- **Clearing**: `localToursDone` entries the server's list already holds are dropped; an account change
  (`onStateCleared`) and a successful `restart` clear `localToursDone`, `pendingTourSaves` and `visitTour` (the visit
  stays checked, so a replay does not open a side tour in the same visit).

## 6. The guide's art

| File | What | Size |
|---|---|---|
| `src/assets/guide/guide-sprite.webp` | 18 frames, 240 x 152 each, side by side (4320 x 152), transparent | about 82 KB (budget: all images in `src/assets/guide/` together at most 150 KB) |
| `src/assets/guide/SOURCES.md` | pack, CraftPix id 781198, source files, scale, command, licence | text |

`guide.webp` (the stand-in) is deleted.
