# Research: New Player Tutorial, Slice 1

Decisions for the plan, each checked against the code on `dev` (1e532e2) on 2026-12-05.

## R1. Where the tutorial's progress lives

**Decision**: one new column on `player_states`, `tutorial_step`, with four values: `notStarted`, `tourDone`,
`battleStarted`, `finished`. It is part of `PlayerStateDto` (`tutorialStep`) and of the client's copy in
`useGameState`.

**Rationale**: constitution II: the server owns player state, and the spec asks for the same progress on every device
(FR-034). `player_states` already holds the per-account selections; one text column with a check constraint is the
smallest change (the same shape as `selected_difficulty`).

**Alternatives considered**:

- *The device's auth record* (like `guestReminderSeen`): per device, so a second device would show the tutorial again.
  Refused by FR-034.
- *A separate table*: nothing else hangs off it; a column is enough.

## R2. How "first battle over" is known

**Decision**: the server stores `battleStarted`, set inside the run start (`RunsService.start`) when the step is `tourDone`. "First battle
over" is derived: step `battleStarted` and the account has no active run. The client derives it from
`tutorialStep` plus `activeRunRef` and its own resume snapshot (`state.activeRun`).

**Rationale**: a run ends in three places on the server (`endRun`, abandon, the expiry service, which also expires
runs in bulk). A run starts in one place, in a transaction that already locks the row and bumps the version. Marking
the start touches one path and needs no extra query; the "no active run" half is already in every state answer
(`activeRunRef`).

**Alternatives considered**:

- *Set `battleOver` where runs end*: three paths, one of them a bulk update without a per-account version bump.
- *Derive from the `runs` table* (a run started after the tour and no longer active): an extra timestamp column and an
  extra query in `toDto`.
- *The client reports the run's start or end*: lost when the game is closed at the wrong moment.

The spec's FR-035 names the third point "first battle over"; it is reworded to "first battle started (over once that
run is no longer active)" so the spec and the stored values agree.

## R3. How the client changes the progress

**Decision**: a new player action, `{ type: "tutorial", event }`, with three events sent through the existing
`POST /player/actions`:

| Event | Effect on the stored step |
|---|---|
| `tourDone` | `notStarted` becomes `tourDone`; any other step is left alone |
| `finish` | any step becomes `finished` |
| `restart` | any step becomes `notStarted` |

The transition is a pure function in `src/data/tutorial.rules.ts`, shared by the server and the client's tests. The
action always answers `{ kind: "ok" }`, also when nothing changed.

**Rationale**: constitution II (the client sends actions, never state) and VII (atomic, retry-safe, rate-limited): the
action path already gives the idempotent `requestId`, the row lock, the version bump, the per-account throttle and the
state in the answer. The client can never name a step; it can only report "the tour was seen", "done" or "again".

`restart` from any step also serves the DEV reset (FR-044), so no `/dev` route is added. A player resetting their own
tutorial is harmless: the progress grants nothing (FR-039).

**Alternatives considered**: a dedicated `POST /player/tutorial` route (repeats the action plumbing); a `/dev` reset
route (not needed once `restart` exists).

## R4. Existing accounts (FR-037)

**Decision**: the migration adds the column with default `notStarted` and then sets `finished` (and bumps `version`)
for every account that has at least one run that is not active (`status <> 'active'`).

**Rationale**: "has finished a run" is exactly "has a run row that ended or was abandoned". New accounts cannot reach
that state without going through the tutorial, so afterwards the step alone decides who sees the guide (FR-013,
FR-014) and the client needs no second rule.

**Alternatives considered**: `progressed_at IS NOT NULL` (set by the first ledger entry, which a dev grant also
writes; not the spec's rule).

## R5. Failed saves (FR-038)

**Decision**: `useTutorial` keeps a local step (the furthest point reached on this device in this session) next to
the server's step and shows the later of the two. A `tourDone` or `finish` that could not be saved stays pending and
is sent again: on the next tap that moves on, when the lobby next shows, and when the connection comes back. The
local step follows the server's own transition too: when the account's active run appears (`activeRunRef` goes from
null to set) while the step is `tourDone`, the local step becomes `battleStarted`. It is keyed on `activeRunRef`,
not on `inRun`: `useRunSync.startRun` applies the start answer (which sets `activeRunRef`) and awaits a write before
it sets `inRun`, so by then the phase is already `none` (plan review round 1, C2). The local step is dropped when the account changes (`onStateCleared`) and after a
successful `restart`.

**Rationale**: the dialogue itself needs no server, so the player is never held by a failed request. If the game is
closed before the save lands, the server's older step wins next time and the player sees part of the tutorial again,
which the spec accepts.

`restart` (Replay) is different: it runs only when the server accepted it, so a failed replay shows the usual notice
on the Account screen and changes nothing.

## R6. Blocking the lobby and catching taps

**Decision**: everything is done by one overlay; the lobby's own components get no "locked" state.

- **Dimming**: four dark panels around the lit thing's rectangle (one full panel when nothing is lit). The panels are
  ordinary elements, so they catch every tap on the dimmed area.
- **The lit thing**: when the line does not let the player use it, a transparent cover lies over the lit rectangle and
  catches taps. On the hero pick line and the START BATTLE step there is no cover, so taps reach the hero carousel or
  START BATTLE.
- **Things floating over a lit thing**: the Account button is positioned over the top-right corner of the hero
  carousel's rectangle (`AccountButton.tsx`, absolute, `top: 0.75rem`), more so on short screens. It carries
  `data-tutorial-block`; the overlay lays one more dark, tap-catching panel over every such element where it
  intersects the lit rectangle, on every line. So it is dimmed like the rest and cannot be pressed on the hero pick
  line (plan review round 1, C1).
- **Taps**: a `click` anywhere in the overlay is "the tap". The bubble's buttons stop it from counting. The overlay's
  root takes no pointer input itself (`pointer-events: none`); its children do, and their clicks bubble to the root's
  handler. That is what leaves the lit hole open on the two lines where the player may use the lit thing.
- **Keyboard**: one `keydown` listener on `window` (capture phase) while the guide shows. Enter and Space count as the
  tap and are cancelled, so a focused lobby button is not pressed. They are let through only when focus is on one of
  the bubble's buttons, inside the skip question, or inside the thing the current line lets the player use.

**Rationale**: the lobby's controls are spread over five components; a lock flag in each would be five changes that
later slices would have to keep in step. An overlay that physically covers what must not react is one place, and it
is what a Cypress test can prove with real hit-testing (SC-003).

The hero carousel and the stage picker have no `window` or `document` pointer listeners (checked: the only global
listeners in the lobby are for `online`, `visibilitychange`, the stage carousel's blur/resize and the picker's own
`keydown` while it is open), so nothing under the panels can be reached around them.

**Alternatives considered**:

- *The `inert` attribute on the blocked regions*: needs every region to know the tutorial's state, and happy-dom does
  not implement it, so unit tests could only check the attribute.
- *One dark element with a huge `box-shadow` as the hole*: the dim is then not a tap target, so a second mechanism
  would still be needed.

## R7. Finding and following the lit thing

**Decision**: the five things the tour lights carry a `data-tutorial-target` attribute (`currencies`, `heroes`,
`stage`, `tabs`, `start`). The overlay looks the element up, calls `scrollIntoView({ block: "nearest" })` (FR-022)
and measures it with `getBoundingClientRect`. It measures again on window `resize`, on any `scroll` (capture) and
through a `ResizeObserver` on the element and the overlay (FR-023). All listeners are removed on unmount.

The geometry itself (panel rectangles, where the guide block goes) is two pure functions in a leaf module,
`tutorialLayout.ts`, in the style of `heroCardLayout.ts`: unit-tested with numbers, and importable by Cypress.

**Placement rule**: the guide block (picture and bubble) goes in the larger free band, above or below the lit
rectangle, next to it with a small gap, clamped to the overlay's safe area. With nothing lit it sits in the lower
third of the screen.

**Panel geometry is not animated** (it would animate width and height, which FR-043 rules out). A change of step
moves the panels at once; the guide's entrance and bob and the panels' first fade-in use `transform` and `opacity`.

## R8. Where the overlay is mounted

**Decision**: as the last child of `NavigationShell`, with a new `zIndex.tutorial = 35`.

**Rationale**: the shell layer is a stacking context (`zIndex.hud` on an absolutely positioned element in `App`).
Inside it the tab bar is at 30 and the lobby's modals (resume offer, run-active dialog, stage picker) at 40. 35 puts
the overlay above the currency bar and the tab bar and under every modal, with no change to those. The App-level
layers (account screen 42, fresh-start notice 45, gate 46, session-ended 47) are above the whole shell already.
`NavigationShell` is unmounted during a run and behind the gate, which is also when the guide must not show (FR-016).

## R9. Waiting for other screens (FR-015)

**Decision**: the guide shows only when all of these hold: the lobby is mounted; the player state is loaded; the
account has no active run (`activeRunRef === null` and no local resume snapshot), which covers the resume offer and
the view-only lobby; the run-active dialog is closed (`useRunSync().runActive === null`); the account and admin
screens are closed; the fresh-start notice is closed.

The fresh-start notice keeps its open state inside its component, so it reports it: `useTutorial` exposes
`setFreshStartOpen(open)`. The notice's check is asynchronous, so it reports "open" from its setup until the check
resolves, then the real value, and "closed" on dismiss and unmount; the guide never flashes before the notice.

A lost connection does not hide a loaded lobby today (actions are refused with a message instead), so the guide
stays and keeps talking; saves wait (R5) and START BATTLE shows the usual message. The spec's edge case is reworded
to say this.

The guest reminder gets one more condition: it waits while the tutorial's phase is not `none` (FR-029).

## R10. Letter-by-letter text

**Decision**: a small `TypewriterText` component. It keeps the line's start time and, on each animation frame,
computes the number of letters to show with a pure rule (`visibleLetterCount(elapsedMs, lettersPerSecond, length)`),
re-rendering only when the number changes. The whole line is always in the DOM: the shown part is visible and the
rest is rendered with `visibility: hidden`, so the bubble has its final size from the first frame and never reflows.
The animated spans are hidden from assistive technology; the whole line is rendered once in a visually hidden node
inside an `aria-live="polite"` region that is mounted empty and filled a tick later (and on every new line), so a
screen reader announces each line once, as a whole, the first line included (FR-012). An
`aria-label` on the line element would not do: screen readers commonly ignore it on a non-interactive element whose
children are all hidden (plan review round 1, W2).

With `prefers-reduced-motion: reduce` the count is the full length at once (FR-008), read with `matchMedia` when the
line starts.

**Rationale**: one text node changes per step; no layout work, no per-letter elements (FR-043, SC-008).

## R11. The guide's picture (FR-041, FR-042, SC-009)

**Decision**: one file at a fixed path, `src/assets/guide/guide.webp`, imported by the guide component, with a
`src/assets/guide/SOURCES.md` beside it. The stand-in is a simple original drawing (a round creature with eyes),
rendered once to a 256 x 256 WebP with `sharp` (already a dev dependency) from an SVG string; the command is recorded
in `SOURCES.md`. The picture is shown with `object-fit: contain` in a fixed square box, so art of another size drops
in. A unit test checks the file exists and is at most 150 KB.

Swapping in the bought art is then: overwrite `guide.webp`, update `SOURCES.md`.

The picture is not referenced from `src/data` (the server copies that folder and must stay free of assets).

## R12. Keeping the tutorial out of the existing tests (FR-045)

**Decision**: a DEV-only device switch. `usePersistence` gets `isDevTutorialOff()`: under `import.meta.env.DEV` it
reads the `localStorage` key `gem-survivor.dev.tutorial-off` and returns true for `"1"`; in a production build it is
always false and the code is dropped. `cypress/support/server.ts` seeds the key before every test; a new command,
`cy.showTutorial()`, takes the seed back for the tutorial's own spec.

**Rationale**: 28 E2E specs create accounts in three ways (the `newGuestSession` command, the app's own guest on a
bare `cy.visit`, and sign-ins through the UI in `accounts.cy.ts`). A device switch covers all three with one seed and
no server or CI change. Unit tests that mount the lobby use state fixtures without `tutorialStep`; a missing step is
read as `finished` (the same guard as `normalWonStages ?? []`), which also keeps a new client safe against an older
server.

FR-045 is reworded from "an account whose tutorial is already finished" to "the tutorial does not show".

**Alternatives considered**: a server environment variable (like `STARTER_WEAPONS=0`): needs CI, README and local
start commands to change, and the tutorial's own spec would still need a reset; finishing the tutorial through the
API in `newGuestSession`: misses the accounts the app creates itself.

## R13. Replay and the DEV reset

**Decision**: the Account screen shows "Replay tutorial" when the step is `finished` (FR-032), and in a DEV build at
every step (FR-044). Pressing it sends `restart`; on success the account screen closes and the Battle tab is selected
(FR-033). The button is disabled while the lobby is view-only or the request is on its way.

## R14. Facts in the draft script

Checked against the rules: a stage is 15:00 with bosses (feature 015); Hard opens on a stage after a Normal win on it
(`isHardUnlocked`, feature 042); the stage card shows "Best:" once a time exists; tapping the card opens the picker
("Change stage"); the hero card's chip shows the special skill's name after a lightning bolt. No line needs a change.
Every line is under 100 characters (limit 140, FR-009); a unit test enforces the limit.

---

# Revision 1 (2026-12-06)

Decisions for the spec's section "Revision 1", checked against the working tree of `044-new-player-tutorial` on
2026-12-06 (slice 1 built, T001 to T017 and T019 done).

## R15. Where "the side tour is done" lives

**Decision**: one new column, `player_states.tutorial_tours_done`, a JSON list of tour ids (`"skills"`,
`"blacksmith"`), not null, default `'[]'`, with the check `jsonb_typeof(...) = 'array' AND tutorial_tours_done <@
'["skills","blacksmith"]'::jsonb` built from `TUTORIAL_TOURS`. Sent as `PlayerStateDto.tutorialToursDone`. A new
migration `0015`, generated, with no backfill.

**Rationale**: constitution II and FR-064 (the account remembers it, on every device). Lists of ids already live in
`jsonb` columns of this table (`unlocked_stages`, `normal_won_stages`), so this is the house shape; it also takes the
Shop tour and later tips without another column. No backfill: the spec gives existing accounts the tours like new
ones. `0014` is not edited: it is already applied to the dev database, and Drizzle would not apply an edited file
again.

**Alternatives considered**:

- *Two boolean columns*: a migration per future tour, and two more DTO fields.
- *More `tutorial_step` values* (for example `skillsTourDone`): the step is a line, the side tours are independent of
  it and of each other; mixing them breaks "the later of two steps".
- *Editing migration 0014*: already applied locally; see above.

## R16. How the client marks a side tour done

**Decision**: two new events on the existing `tutorial` action, `skillsTourDone` and `blacksmithTourDone`. The
service applies `applyTutorialEvent` to the step and `applyTutorialToursEvent` to the list in the same update.
`restart` (Replay, DEV reset) also empties the list (FR-065); `finish` leaves it alone (Skip of the first tutorial
does not touch the side tours, and the reverse, FR-063). A tour id is added once, in `TUTORIAL_TOURS` order.

`applyTutorialEvent` must name `tourDone` explicitly: today its last line treats every event that is not `finish` or
`restart` as `tourDone`, which would move a `notStarted` account to `tourDone` on `skillsTourDone`.

**Rationale**: the action path already gives idempotency, the row lock, the version bump and the throttle (R3); the
DTO already accepts any event string up to 64 characters and the service rejects unknown ones, so no DTO change.

**Alternatives considered**: a new action type `{ type: "tutorialTour", tour }` (a DTO, a validator and a union
member for the same effect); one generic event with a `tour` field (a DTO change).

## R17. The Character tour belongs to the closing phase

**Decision**: no new step. The `closing` phase's lines become `closing-1`, `closing-tab` and `character-1` to
`character-6`; tapping through the last one (or Skip, Yes) sends `finish` as before.

**Rationale**: US6 scenario 6 wants a reload anywhere in the Character tour to restart at "Welcome back" on the Battle
tab, which is exactly what the `closing` phase already does (a phase starts at its first line, and a phase change from
`none` selects the Battle tab). A separate step would need a migration value, a transition and a resume point the spec
does not want.

## R18. When a side tour is due, and "once per lobby visit"

**Decision**:

- A **lobby visit** is the life of `NavigationShell`: it mounts when the lobby appears (launch, back from a run,
  after an account change or the gate) and unmounts during a run or behind the gate. `src/composables/useTutorial.ts`
  exports `beginLobbyVisit()` and `endLobbyVisit()` at module level (the same form as `flushTutorialSave`), and
  `NavigationShell` calls them from its `onMounted` and `onUnmounted`.
- Once per visit, at the first moment the visit is open, the state is ready and no run is active, the visit's tour is
  picked and the visit is marked checked: `null` when the first tutorial is not finished (the effective step, server
  or local) or the DEV switch is on; otherwise `dueTutorialTour(toursDone, hasUnspentPassivePoint(heroProgression, selectedHeroId),
  hasUpgradeMaterial(materials))`, which returns `skills` when not done and the selected hero's `passivePoints > 0`
  (coordinator D6), else
  `blacksmith` when not done and any of the six materials (four scroll ranks, Enhancement Stone, Purity Stone) is
  above 0, else `null`.
- The picked tour shows under the same blockers as the first tutorial (U1a). It is dropped (not done) when the visit
  ends or the account changes.

**Rationale**: FR-057, FR-059 and FR-061 say "when the lobby appears", "one tour per visit" and "Skills first". The
state the conditions need is already on the client: the server derives `passivePoints` per hero in `toDto`
(`availablePassivePoints(level, skillTree)`, so it equals `level - 1 - spent`), and `materials` holds the six counts.
Only the selected hero counts (D6): the Skills screen shows the selected hero's tree and
points, so a point on another hero would put "You have a skill point to spend!" over a badge reading 0. Waiting for
"no active run" makes a declined resume offer count as the lobby appearing. Picking `null` while the first
tutorial runs means the visit that shows the closing and the Character tour shows nothing else.

**Alternatives considered**:

- *Any hero's point* (the spec's first decision): the badge on the Skills screen could read 0; replaced by D6.
- *Watch the state all the time*: a DEV grant or a mid-visit change would start a tour in the middle of a visit,
  against "only on lobby appearance".
- *The server decides what is due*: adds rules and a field to the server for something the client can derive from
  server-owned state.
- *Pick on every `isReady` change*: the state can reload in a visit (account screen, refresh), which would be a
  second pick.

## R19. Lines that ask for a tab

**Decision**: a new wait, `"tab"`. The line lights one tab button (`tabCharacter`, `tabSkills`, `tabBlacksmith`), is
`interactive` (no cover: only that button is reachable, like START BATTLE), has `tab: null` (it may show on any tab)
and `opensTab` (the tab it asks for). An app-lifetime watcher in `useTutorial` on the current line and
`useRunSession().activeTab` calls `next()` when the line waits for a tab and that tab is active. A tap elsewhere only
completes a line that is still typing; no continue mark shows.

**Rationale**: the tab button's own click handler switches the tab (no duplicated logic), and the same watcher covers
FR-062: a side tour that starts while its tab is already active passes its tab line at once. Lines get a `tab` field
because the guide may now show on four tabs (FR-056); `shown` checks it.

**Alternatives considered**: the overlay catches the tap on the tab and switches tabs itself (a second path to the
same state); a tutorial-only "locked" flag in `NavigationShell` (rejected in R6).

## R20. Targets and markers on the three screens

**Decision**: the twelve targets of plan "New targets and markers", each on an element that already exists, plus
`data-tutorial-viewport` on `NavigationShell`'s view area and `data-tutorial-avoid` on the stage card container and
the START wrapper. The Skills tree's target is the 300 px canvas, not the full-width scroll row, so a wide screen
has room to its left (FR-048). The Character tour's "gear slots" target is the three-column slot area of
`PaperDollView` (all seven slots and the hero between them). The anvil target is on the `<aside>` of each anvil
(`data-testid` `upgrade-anvil` / `enhance-anvil`; `UpgradeAnvil` and `EnhanceAnvil` return fragments, so the `<aside>`
is the element that has a box): the Blacksmith opens in Upgrade mode, and the target exists in Enhance mode too. The START wrapper drops `width: 100%` and hugs its
content.

**Rationale**: attributes keep the screens unaware of the tutorial (R6). The viewport marker lets the overlay clip a
target to what the player sees (a tall target's box otherwise reaches under the currency bar and the tab bar, which
would be lit). A full-width START wrapper made the lit area a band across the screen and blocked both of Skip's bottom
corners on every screen size.

**Alternatives considered**: lighting `[data-testid=...]` selectors (couples the tutorial to test ids); a narrower
inner wrapper for START (changes HomeView's DOM).

## R21. Placement of the guide and Skip (FR-047, FR-048, FR-010, SC-011, SC-014)

**Decision**: one pure function `layoutTutorial` (contract U5a) that places Skip first and then the guide inside the
room Skip leaves, the guide always at the safe box's left edge:

1. Skip: bottom right, one gap above the tab bar; bottom left when bottom right meets the lit box; at the right, one
   gap above the lit box, when both bottom corners meet it, clamped so it stays inside the safe box (FR-047 as amended
   by the coordinator, D3). If the clamped spot still meets the lit box, Skip returns to the bottom right and the line
   goes to the cap.
2. The guide's room: the safe box, ending one gap above Skip.
3. A lit line takes the first that fits: left of the lit box (wide screens), directly under it, directly over it, or
   the cap of R22. In the cap case Skip moves to the bottom band and the room is rebuilt from it. If even the cap
   leaves under 48 px lit, Skip stays in the bottom band, the lit box is cut to end one gap above it, and the guide
   gives way (`fits: false`): Skip is never covered (SC-014 holds with no exception).
4. An unlit line goes under the counts (`anchor`); if that meets an avoid box, the guide moves up (`free`):
   top = max(room top, highest avoid box's top − gap − guide height), overlapping the counts if it must (nothing is lit
   on these lines; coordinator D2). `fits: false` only when the guide still meets an avoid box.

The gap is 12 px (slice 1's `GUIDE_GAP_PX`). Intersection is strict (touching edges do not count).

**Rationale**: FR-048's order is "under, else above, else (wide) the space to the left", with the left space taking
priority when it fits; "under the counts" is both "the upper part of a phone" and, on 1280 x 800, inside the free
column left of the 26rem stage card (the 24rem guide ends at 392 px, the stage card starts at 432 px). Placing Skip
first and excluding its band from the guide's room makes SC-014 hold by construction; the third Skip spot covers wide
lit things in the bottom band (START on a phone, a phone's anvil scrolled to the bottom), which the two corners cannot,
and FR-047 now names it. On a small phone (375 x 667) the welcome's guide under the counts can reach the stage card;
moving it up over the counts is better than covering the stage card, which FR-048 forbids, while the counts are not
lit on those lines.

**Alternatives considered**: slice 1's "larger band" rule (centred, puts welcome lines over the stage card on wide
screens: the user's complaint); placing the guide to the right of a lit thing (breaks "left edge on the left margin");
Skip in a fixed CSS corner (would sit on START or a bottom anvil).

## R22. Lit things taller than the screen

**Decision**: three parts.

- **Clip** every lit box to the overlay area and, for targets inside `[data-tutorial-viewport]`, to that element's
  box, so a scrolled-away part is not lit over the currency bar or the tab bar.
- **Scroll** a tall target (`isTallTarget(height, viewHeight, guideHeight, skipHeight, gap)`: height + gap + guide >
  view − (Skip + 2 gaps), the same room the cap leaves under the Skip band, so the two thresholds match) so its top
  meets the top of its nearest scrollable ancestor (the first ancestor whose computed `overflow-y` is `auto` or
  `scroll` and whose `scrollHeight > clientHeight`), by setting that ancestor's `scrollTop`. The size check matters:
  `SkillTreeView`'s canvas sits in a row with `overflow-x: auto`, which makes its computed `overflow-y` `auto` too,
  although it never scrolls vertically; it is skipped and the view's own scroller is used. A tall target with no such
  ancestor (the Blacksmith at 1280 x 800, whose page has no vertical scroller) is not scrolled and is measured as it
  is; the cap or the view's clip then decides what is lit. Other targets keep
  `scrollIntoView({ block: "nearest" })`.
- **Cap**: when no side fits, the lit box keeps its top part, down to where the guide fits under it with one gap; the
  rest is dimmed. The ring (Revision 2: the highlight) gets `data-capped="true"` whenever the lit box is only the target's top part, whether the
  cap or the view's edge cut it (the tree at 1280 x 800 is clipped by the view but placed on the left, uncut by the
  cap). That top part counts as the lit thing for FR-010 and SC-012 (spec FR-048, SC-012 and US6 scenario 3 as amended
  by the coordinator, D1).

**Rationale**: the Skills tree canvas is 788 px tall (`TREE_CANVAS` 300 x 760 plus 28), more than a phone's view
(about 736 px between the bars at 390 x 844); a long inventory can be too. The lines about them talk about the top
(the first node and paths; the Gear and Materials switch and the first rows). `scrollIntoView({ block: "start" })` is
not used because browsers also scroll `overflow: hidden` ancestors to honour it, which would shift the whole lobby
under the currency bar.

**Alternatives considered**: lighting a smaller element (no single element holds "the first rows"); letting the guide
cover the lower part of a lit thing (breaks FR-010); one line per scroll position (longer tours).

## R23. Skip outside the bubble

**Decision**: `tutorial-skip` is an overlay child, sized for touch (at least 2.75rem high), opaque dark style with a
gold edge, positioned by `layoutTutorial` (`translate3d`), with `data-spot`. Its click stops propagation and opens the
question; the key rule treats it like the guide block; focus returns to it when the question closes. The guide and
Skip stay `visibility: hidden` until the first measure after the overlay shows. `confirmSkip()` ends the side tour
during `skillsTour` / `blacksmithTour` (FR-063) and finishes the first tutorial otherwise.

**Rationale**: FR-047. Keeping Skip in the overlay (not the bubble) lets the layout move it to the other corner
without moving the guide, and keeps one button for every phase.

## R24. The bubble's look

**Decision**: `guideBubblePalette` in `src/styles/tokens.ts`:

| Role | Token | Value | Contrast on the background |
|---|---|---|---|
| background | `colors.parchment` | #e8d9b1, opaque | |
| text | `colors.inkDeep` | #0e0b07 | about 14:1 |
| name | `colors.bronze` | #5a3d1c | about 7:1 |
| edge (0.125rem) | `colors.gold` | #f2c24b | |
| continue mark | `colors.bronzeRim` | #8a6a2e | about 3.5:1 (a non-text mark; 3:1 needed) |

A unit test computes the WCAG ratio from the token values (text and name at least 4.5:1, background a 6-digit hex).
The tail is two static CSS triangles on the bubble's left edge at 50% of its height (gold edge behind, parchment fill
in front, the fill shifted by the edge width), so it reads as part of the bordered bubble. The guide block is a row:
creature, then bubble, vertically centred, so the creature is level with the tail (FR-049). Width at most min(24rem,
the safe box's width): 24rem alone would overflow a 390 px phone's 374 px safe box.
The actions row has a fixed height per wait kind (`tap`: the mark's height; `button`: 2.75rem; `start`, `tab`: none),
so a line's height is final from its first frame (the typewriter already keeps the text's size, R10).

**Alternatives considered**: a new colour (the palette already has a bright parchment); an SVG bubble (harder to
size to the text).

## R25. The rounded, pulsing outline

**Decision** (superseded by Revision 2: no ring, a brightened lit area, see plan R25): the ring is the lit box with `border-radius: radius.lg` and a 0.125rem gold border. Inside it, a glow
layer (`box-shadow` in gold, never animated) pulses its `opacity` 0.35 → 1 → 0.35 over `TUTORIAL_RING_PULSE_MS` =
1500 ms, infinite; under reduced motion it stays at 0.7 with no animation. The four dim panels stay as they are; four
corner fillers (`holeCorners(lit, radiusPx)`: one `radius x radius` box at each corner of the lit box, background a
radial gradient that is transparent inside the quarter circle and the dim colour outside, `pointer-events: none`)
round the hole to the ring's curve.

**Rationale**: FR-051 with constitution V (opacity only). The panels stay tap-catching rectangles (R6); fillers do not
catch taps, so a tap in a hole corner behaves as in slice 1.

**Alternatives considered**: animating `box-shadow` (paint every frame); one dim element with a `clip-path: path()`
hole (rewrites R6's tap catching and the `tutorial-dim` tests); growing the hole by a margin (on a tab line it would
expose the neighbouring tabs).

## R26. The animated creature

**Decision**: the 18 PNG frames of `PNG/Flying Monster - 01/PNG Sequences/Idle Blinking` (600 x 380 each,
transparent, facing right) are resized to 240 x 152 (scale 0.4) and placed side by side in one WebP strip,
`src/assets/guide/guide-sprite.webp` (4320 x 152; quality 80, alpha quality 90, effort 6). Measured during planning
with the project's `sharp`: 82,274 bytes (200 px frames: 67,532; 160 px: 55,680; lossless 240 px: 196,588, over
budget). `GUIDE_SPRITE = { frames: 18, frameWidth: 240, frameHeight: 152, loopMs: 1200 }` in
`src/data/tutorial.config.ts`.

`GuideBubble` shows a 5.5rem wide box with `aspect-ratio` taken from `GUIDE_SPRITE` (`frameWidth / frameHeight`,
240 / 152, the source's 600 / 380) and `overflow: hidden`, holding the strip as an
`<img>` (`tutorial-guide-picture`, `alt` = the guide's name) 1800% wide, animated from `translate3d(0, 0, 0)` to
`translate3d(-100%, 0, 0)` with `steps(18)` over `loopMs`, infinite. Under reduced motion the animation is off and
frame 0 (wings up, eyes open) shows. The box is 88 CSS px wide, so the 240 px frames are sharp up to about 2.7x
screens. Slice 1's idle bob is removed (FR-052 replaces it); the entrance stays (FR-008).

The strip is made once by a `node -e` command (recorded in `SOURCES.md`) run from the repository root with the
project's `sharp`, reading the pack from `GUIDE_PACK_DIR` (default `$HOME/Downloads/craftpix-781198-flying-monster-2d-character-sprites`).
The pack stays outside the repository and nothing in it is executed. `SOURCES.md` records the pack name and CraftPix
id 781198, the 18 source files, the scale, the frame and strip size, the command, what is committed and the CraftPix
licence terms (the pack's `TXT/license.txt` links to https://craftpix.net/file-licenses/), in the style of
`src/assets/heroes/SOURCES.md` and `src/assets/effects/SOURCES.md`. The stand-in `guide.webp` is deleted.

**Alternatives considered**:

- *`background-position` steps*: repaints the box every frame (constitution V asks for transforms).
- *An animated WebP*: cannot be stopped on one frame for reduced motion without a second file.
- *18 separate files*: 18 requests and a preload problem for the same bytes.
- *A committed build script* (as hero and effect art have): one strip made once does not need one; the recorded
  command is enough to remake it.

## R27. Facts in the Revision 1 script

Checked against the rules; six draft lines were wrong or incomplete and a seventh (`skills-tab`) was reworded in plan
review round 1 (coordinator D5); all are corrected in the spec's Revision 1 table:

| Line | Draft | Fact | Corrected |
|---|---|---|---|
| `skills-tab` | "Your hero leveled up and earned a skill point! Tap the Skills tab." | The tour is due for an unspent point on the selected hero (D6) from anywhere (a DEV grant, a point left from earlier), not only a fresh level-up. | "You have a skill point to spend! Tap the Skills tab." |
| `skills-1` | "Every level gives your hero one point." | Level 1 gives none: points = level − 1 − ranks bought (`availablePassivePoints`). | "Every level-up gives your hero one point. Your unspent points show here." |
| `skills-4` | "Further down the tree splits. Picking one path closes the other" | The first split is right under the first node (Vitality) into three paths (Might, Guard, Swiftness); each path later forks in two. A rank on one side locks every sibling (`isForkLocked`), with no reset. | "The tree splits into paths. Picking one closes the others for good, so choose with care." |
| `blacksmith-1` | "The Blacksmith does two jobs: Upgrade and Enhance." | The switch has two modes; Upgrade mode also dismantles. | "The Blacksmith works in two modes: Upgrade and Enhance." |
| `blacksmith-3` | "Upgrading costs gold and scrolls ..." | From +6 an attempt also costs diamonds (`UPGRADE_STEPS`: 2 at +6 up to 35 at +15); the cap is +15. | "Upgrading costs gold and scrolls (and diamonds from +6) and raises the item's level, all the way to +15." |
| `blacksmith-4` | "Higher levels are harder and can fail." | Attempts up to +3 always succeed; +4 is 90%, falling to 20% at +15; from +8 a failed attempt can also drop the item one level (`levelDropChance`). The cost is spent either way. Scroll ranks: Low for common and uncommon, Medium rare, High epic, Highest legendary. | "The scroll's rank must match the item's rarity. From +4 an upgrade can fail, and from +8 a fail can cost a level." |
| `blacksmith-5` | "Enhance uses stones to add random bonus options. A Purity Stone clears them again." | One Enhancement Stone gives 1 to 3 random options; an enhanced item must be reset with a Purity Stone before it can be enhanced again (jewelry cannot be enhanced; drop options stay). | "Enhance uses a stone to add 1 to 3 random bonus options. A Purity Stone wipes them so you can try again." |

Unchanged and correct: the seven gear slots and "tap it in its slot and choose Unequip" (a filled slot opens the
picker with an Unequip button); "Tap an item, then Equip" (the item tooltip's Equip button); the stats panel's sources
(gear, level, passive tree, options); "Each hero has their own points and tree" (`skillTree[heroId]`, per-hero
`passivePoints`); "Tap a piece of gear to put it on the anvil. Your scrolls and stones are under Materials" (the
inventory's Gear / Materials switch); the tab labels Character, Skills and Blacksmith. Every Revision 1 line is at most
113 characters (limit 140). When FR-062 drops a tab line, the tour opens on `skills-1` (lighting the points) or
`blacksmith-1` (the two modes); both read as a first line.

## R28. Keeping the new tours out of the existing tests (FR-067)

**Decision**: the client reads a missing or malformed `tutorialToursDone` as "every tour done"
(`toursDoneFromDto`), and its blank state is "every tour done", so nothing shows before the first load or against an
older server; `buildPlayerStateDto` defaults to both tours done; the DEV device switch already makes `active` false for
every phase. The E2E closing test marks both tours done (through `cy.playerAction`) before its final reload.

**Rationale**: the same guard as `tutorialStep` (R12). Unit tests that mount `NavigationShell` with heroes holding
points or materials would otherwise open a side tour.

## R29. Order of the side tours' saves

**Decision**: `pendingSave` (the first tutorial's `tourDone` / `finish`, unchanged) keeps its slot; a second list,
`pendingTourSaves` (tour ids, unique, in the order they were finished), holds the side tours' saves. `flush()` sends
one request at a time: the first tutorial's save first, then the tour saves in order; a success removes what it sent
and goes on; a failure stops and keeps everything for the next flush (on a tap that moves on, the lobby mounting, the
connection coming back). A `restart` that succeeds clears both.

**Rationale**: a `finish` that failed offline can still be pending when the next visit's tour ends; both must land.
Keeping slice 1's slot leaves its tests and its `finish`-over-`tourDone` rule untouched.
