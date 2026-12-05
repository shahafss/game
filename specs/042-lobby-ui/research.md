# Research: Lobby UI (feature 042)

All open points were settled from the approved spec and the code; there is no NEEDS CLARIFICATION left.

## R1. Where the Normal-wins list lives and how it is written

- **Decision**: a new `player_states.normal_won_stages` jsonb column (`StageId[]`, NOT NULL, default `'[]'`), sent
  as `PlayerStateDto.normalWonStages`. `RunsService.finish` (the run-end path) adds `run.stageId` (if missing) in the same transaction
  that accepts a **victory** of a run whose `difficulty === "normal"`; dev runs count like any run (they already
  unlock stages). Nothing ever removes an entry. Accounts start with `[]`, no backfill (spec Edge Cases).
- **Rationale**: it mirrors `unlockedStages` (a jsonb list on the same row, written in the same `end` update), so
  the write is atomic with the rest of the run's rewards and needs no new table or lock (constitution VII,
  atomic and retry-safe: `end` is already idempotent through the run's status).
- **Alternatives**: deriving wins from `runs.end_reason = 'victory' AND difficulty = 'normal'` (no new column)
  was rejected: it needs a query per state read and old runs are pruned/expired; a separate table was rejected as
  heavier than a list of at most 50 ids.

## R2. Pure rule for the lock

- **Decision**: `src/data/hardLock.rules.ts` with `isHardUnlocked(normalWonStages, stageId): boolean` and
  `shownDifficulty(selected, stageId, normalWonStages): Difficulty` (Hard only when unlocked, else Normal). The
  client (lobby card, START) and the server (run start, selections, run end) use the same functions.
- **Rationale**: constitution IX (rules as pure logic in `src/data/`, synced to the server by
  `sync-shared.mjs`); one rule, two callers.

## R3. Server keeps the selected difficulty consistent (FR-003, FR-004)

- **Decision**: besides the run-start refusal (FR-004, new error code `HARD_LOCKED`, 409), the server keeps the
  stored `selectedDifficulty` consistent with the lock:
  1. `selectStage`: when the new stage is not Normal-won and the stored difficulty is `hard`, the same update sets
     `selectedDifficulty = "normal"` (FR-003).
  2. `selectDifficulty("hard")`: refused with `HARD_LOCKED` when the selected stage is not Normal-won (FR-001:
     Hard is choosable only on won stages). `normal` is always accepted.
  3. `RunsService.finish` (the run-end path): when a victory moves the selection to a newly unlocked stage (existing behaviour) and the
     stored difficulty is `hard`, the update also sets `normal` (a newly unlocked stage is never Normal-won). With the
     lock in place a Hard victory can no longer newly unlock a stage (Hard on N needs a Normal win on N, which already
     unlocked N+1), so this is a guard for states set up by the dev grant or by a selection made during a run; its
     test sets the state up with the helper.
  4. Migration: the same migration that adds the column sets every `hard` row's `selected_difficulty` to `normal`
     and bumps its `version` (every account's list starts empty, so Hard is nowhere unlocked; the bump lets an open
     client accept the corrected state).
  5. `RunsService.begin` already stores the started stage and difficulty as the selection; the `HARD_LOCKED` check
     runs before that write, so a refused start changes nothing.
- **Rationale**: constitution II (the server validates every action against current state). The spec's Assumptions
  said "nothing else on the server changes"; that sentence predates noticing that a Hard victory auto-selects the
  next (never won) stage while keeping Hard stored, and that a stored Hard on an unwon stage would make the next
  START refused. Doing FR-003 on the server makes the rule hold for every path (picker, run end, another device),
  in one transaction. The spec's Assumptions line is updated to match (planner edit, reported at the gate).
- **Alternatives**: a client-only rule (the client sends `selectDifficulty("normal")` after selecting an unwon
  stage) was rejected: two requests, a window where the server holds Hard on an unwon stage, and no cover for the
  run-end auto-select or another device.
- **Client belt-and-braces**: the client shows and starts `shownDifficulty(...)`, so even an old or in-flight
  `hard` on an unwon stage shows Normal and never sends a Hard start.

## R4. Hero card size (FR-012, FR-013, SC-004)

- **Today** (390 × 844): the Home content is 366 px wide (12 px side padding), each of the three visible slots is
  122 px, the card 114 px, the portrait 4.5 rem (72 px) tall; the hero canvas is about 111 × 72 px and the rig is
  fitted into it (`fitBounds`, height-bound for the hero rigs, which are about 0.8 wide per 1 tall).
- **Decision**: the carousel shows one centre card with half of each neighbour peeking: each slot is
  `HERO_SLOT_FRACTION = 0.5` of the container (starting value), the side cards keep `scale(0.8)` and 0.55 opacity,
  and the portrait is `HERO_PORTRAIT_REM = 12` rem tall (starting value) with name, level, XP bar and skill chip
  under it. The constants live in `src/components/meta/heroCardLayout.ts` with the legacy box
  (`LEGACY_PORTRAIT_BOX_390 = { width: 111, height: 72 }`) so a unit test can check the area ratio with
  `heroFitBounds` + `fitBounds` for every hero, with and without its weapon: 8× to 12× (SC-004). The implementer
  tunes the two constants (slot 0.5–0.55, portrait 11–12.5 rem) until the test and the 390 × 844 fit (FR-015) both
  pass. Computed with `heroFitBounds` + `fitBounds` and the 9.6 px glow margin (plan review round 1): slot 0.5 and
  12 rem give 10.7× for the bare rigs and 9.9–10.7× with the sword, bow or staff (all inside 8–12); 13 rem gives
  12.4–12.8× (too big). `WeaponArtId` is `sword | bow | staff`, one per class, so the test has six fixed cases.
- **Rationale**: tripling the picture needs a ~170 px wide canvas, which a one-third slot (114 px) cannot give. A
  half slot keeps the looping, swipe and tap-a-side-card behaviour (FR-014) with the same strip logic (the strip
  becomes `9 × 50% = 450%` wide; `translatePct` uses the slot fraction instead of 1/3: with slot fraction f and centre
  index i, `translateX = (0.5 − (i + 0.5) × f) / (9 × f) × 100%` of the strip, which is today's `(1 − i) / 9` at
  f = 1/3).
- **Swipe** (analyze finding I1): the spec names swipe as a way to pick a hero "as today", but the carousel only
  has taps on the side cards. A horizontal pointer swipe of at least 40 px calls the existing `goToIndex(i ± 1)`, so
  every selection path (view-only browse, refusal, looping) is unchanged. With the side cards half hidden, the swipe
  is the main way to move.
- **Alternatives**: three full cards at 1/3 width with a taller portrait (width-bound, ~4× at best); one card only
  with arrows (breaks FR-014 tap-a-side-card).
- **Fit budget at 390 × 844** (FR-015): viewport 844 − currency bar ~50 − tab bar 60 = ~734; Home padding 36;
  START area ~66 → about 626 px for content (plan review round 1). Hero carousel at 12 rem ≈ 329 px with today's
  1.5 rem padding; lobby stage card ≈ 265–280 px (two-line description, three hero XP rows, the 2.75 rem difficulty
  buttons, the "Win on Normal first" and "Change stage ›" rows, and on a stage far below the frontier the "Material
  drops N%" line); gap 8. That fits with under 10 px spare, so the fallbacks, in this order, are: (1) hero carousel
  viewport padding 1.5 → 1 rem; (2) the lobby card's description clamped to one line; (3) the three hero XP rows on
  one row. Shrinking the portrait below 11 rem is not a fallback (SC-004). Shorter screens scroll as today (spec
  Edge Cases).

## R5. Stage picker structure

- **Decision**:
  - `StageCarousel.tsx` becomes a browse-only track used by the picker: it keeps the jump bar, the scroll-snap
    track and the 50 `StageCard`s; it drops the arrows, the dots, select-on-settle and the selection watch. Props:
    `initialStageId` (scrolled to instantly on mount); emits `viewedStageChange(stageId)` on mount and whenever the
    centred card changes. It never calls `selectStage`.
  - New `StagePickerModal.tsx`: a fixed full-screen overlay (`zIndex.modal`) with an X button (top right, 44 × 44),
    the `StageCarousel`, and a large Select button under it. Select is disabled when the stage in view is locked or
    the lobby is view-only (`game.runElsewhere`). Tapping Select emits `select(stageId)`; X and Escape emit
    `close`. No outside-tap close; no Cancel button.
  - `HomeView` shows one lobby `StageCard` for `state.selectedStage` (with the difficulty choice and a "tap to
    change" affordance) and mounts the picker only while open (`pickerOpen` ref). On `select`: close the picker,
    then `stageManager.selectStage(stageId)`; a refusal uses the existing selection chain (restore + notice in the
    `stage` scope), so `<PlayerActionNotice scope="stage" />` moves from the carousel to under the lobby card.
  - START follows `state.selectedStage` (the viewed-stage path and `viewedStage` in `useStageManager` are removed;
    `MaterialTooltip` already falls back to `state.selectedStage`).
- **One stage per swipe and desktop drag**: snap items get `scroll-snap-stop: always` (spec US2 AC3); a mouse-only
  pointer drag scrolls the track and snaps on release (spec Edge Cases, desktop), since the arrows are gone; snap and
  smooth scrolling are off while the drag is active, so the browser does not fight it.
- **Rationale**: smallest change that reuses the existing scroll-snap track, jump bar and card; the selection-chain
  semantics (one in flight, newest wins, restore on refusal) stay untouched.
- **Performance (SC-006)**: the picker mounts 50 `StageCard`s on open (today they are mounted all the time on the
  lobby, so open cost is what the lobby pays today at load). The overlay fades with `opacity` and
  `translate3d`; the track keeps `scroll-snap` native scrolling. If the iPhone check stutters on open, the fallback
  is to keep the picker mounted and hidden (`visibility`) after first open; that is a tuning step in the play check,
  not a design change.
- **Alternatives**: a second, separate picker carousel (duplicate scroll logic) rejected; keeping the picker always
  mounted rejected by default (50 hidden cards on every lobby render).

## R6. Lobby stage card and difficulty buttons

- **Decision**: `StageCard` gains props `hardUnlocked` (Boolean), `showDifficulty` (Boolean, default true; false in
  the picker) and `openable` (Boolean; lobby only) and an `open` emit. With `openable`, the card is a
  `role="button"` region with a "Change stage ›" hint row and `data-testid="lobby-stage-card"`; difficulty buttons
  call `stopPropagation`. Hard when not unlocked: `aria-disabled="true"`, a 🔒 icon and the hint "Win on Normal
  first" (`data-testid="hard-locked-hint"`), and the click does nothing (no emit). The active button is
  `shownDifficulty(...)`. `useStageManager.selectDifficulty("hard")` also returns `null` (sends nothing) on a
  locked stage.
- **Rationale**: FR-002, FR-005, FR-011 with one card component.

## R7. Tabs (FR-016, FR-017)

- **Decision**: `TabId` `"home"` becomes `"battle"` (label "Battle", icon ⚔), and `TABS` is ordered blacksmith,
  character, battle, skills, shop; `useRunSession` defaults and resets to `"battle"`. Tab buttons get
  `data-testid="tab-<id>"`. `HomeView` keeps its component name and `home-root` test id (the screen did not change).
- **Rationale**: the id matches what the player sees; keeping the view name avoids churn in ~30 tests.

## R8. Currency icons (FR-018, FR-019)

- **Decision**: `CurrencyBar` draws `<img src={itemIconUrl(currencyArtKey("gold"))}>` and the diamond the same way
  (currency kinds `"gold"` / `"diamonds"`; `src/assets/items`, `src/itemArt/art.ts`, the same pictures as the ground and loot), 1.375 rem square,
  `alt="Gold"`/`alt="Diamonds"`, with `swapToFallbackOnce`. The pill style (background, border, radius, shadow,
  blur) goes; each count is a plain inline-flex row. Test ids `currency-gold` / `currency-diamonds`.
- **Rationale**: reuses the item-art URL helper; no new asset.

## R9. Tests to move

- Cypress: `stage-lock.cy.ts` (scroll-track and START-follows-viewed → picker + Select), `materials.cy.ts` (its stage-2
  material share was read from a non-selected card on the lobby → read it in the picker), `cypress/support/commands.ts`
  `selectHero` (side cards are half hidden → click their visible part), `lobby-layout.cy.ts`
  (add the no-scroll check at 390 × 844 and the hero picture size), `class-lock.cy.ts`, `hero-leveling.cy.ts`,
  `gear-slots.cy.ts` (`"Home"` tab → `"Battle"`), `multi-device.cy.ts` (selects Hard on stage 1: grant a Normal win
  first through the dev grant, R10).
- Unit: `StageCarousel.spec.ts`, `StageCard.spec.ts`, `StageJumpBar.spec.ts` (if it relies on the carousel),
  `HomeView.spec.ts`, `HeroSelectCarousel.spec.ts`, `NavigationShell.spec.ts`, `CurrencyBar.spec.ts`,
  `useStageManager.spec.ts`, `useGameState.spec.ts` / `apiTypes.spec.ts` / `playerStateFixture` (new DTO field).
- Server: `playerActions.spec.ts`, `runs.spec.ts`, `runEnd.spec.ts`, plus whatever builds a player state row.
  Each changed expectation names feature 042 and the reason (constitution III).

## R10. Dev grant for tests

- **Decision**: `DevGrantRequest.winStagesOnNormal?: StageId[]` (dev routes only, `DEV_TOOLS=1`), which adds the
  stages to `normal_won_stages` (and to `unlocked_stages` if missing). Used by Cypress and server tests to reach a
  won stage without a 15-minute run.
- **Rationale**: mirrors `unlockStages`; dev-only (constitution VI).

## R11. Revision 1: transform-based stage carousel (2026-12-03)

- **Decision**: replace the native scroll-snap track of `StageCarousel` with a transform-based strip, the way
  `HeroSelectCarousel` moves (`translate3d`), driven by our own pointer, wheel and key handling:
  - **Layout**: each slide is `STAGE_SLIDE_FRACTION` (0.8) of the carousel width, with a `STAGE_SLIDE_GAP_REM`
    (0.75 rem) gap; the centred slide is full size and opacity 1, the others `scale(0.85)` and opacity 0.55 with a
    short transition, so the neighbours peek on both sides. Constants live in a leaf module
    `src/components/meta/stageCarouselMotion.ts` together with the pure motion helpers below.
  - **Drag**: one path for every pointer type (touch, pen, mouse; left button only, primary pointer only):
    `pointerdown` captures the pointer (`setPointerCapture`) and records samples; `pointermove` moves the strip 1:1
    (rubber-band resistance 0.35 past the first and last stage); `pointerup`, `pointercancel` and
    `lostpointercapture` all end the drag (FR-007c: with capture, a release outside the carousel or the window still
    arrives; `lostpointercapture` and a `window` `blur` cover the cases where it does not). Movement under 8 px is a
    tap and moves nothing. The viewport has `touchAction: "pan-y"` and `userSelect: "none"`.
  - **Fling (FR-007b)**: release velocity from the samples of the last 100 ms; projected travel = velocity ×
    `FLING_PROJECTION_MS` (start 700 ms); target = nearest slide to (offset + projection), clamped to ±`MAX_FLING_SLIDES`
    (10) from the stage in view at drag start and to the first/last stage. A pure helper
    `flingTargetIndex({ startIndex, offsetPx, velocityPxPerMs, slideStepPx, count })` returns it, so the unit tests
    pin the numbers. Settle animation: rAF-driven `translate3d` with an ease-out cubic, duration
    `min(700, 220 + 45 × slidesMoved)` ms; a new drag stops a running settle where it is.
  - **Wheel and keys (FR-007d)**: `wheel` with |deltaX| > |deltaY| (trackpad) moves the strip with the delta and
    settles on the nearest slide 120 ms after the last event; a vertical wheel notch steps one stage (at most one step
    per 150 ms). The picker's `document` keydown handler (next to Escape) sends ← / → to the carousel as one step each
    (ignoring `event.repeat` is not needed: holding the key steps repeatedly).
  - **Viewed stage**: `onViewedStageChange` fires on mount and whenever the target slide changes (on release, wheel
    settle and key step), so Select always names the stage the strip is moving to.
  - **Ids**: the strip is `data-component="stage-track"`, each slide `data-component="stage-slide"` with
    `data-card-index` and `data-centered="true"` on the target slide; `scroll-track`/`snap-item` go away.
  - **Removed**: `StageJumpBar.tsx` and its spec, and `frontierStageId`/`stageBlocks` in `useStageManager` if nothing
    else uses them.
- **Rationale**: native scroll-snap cannot fling a set number of slides, behaves differently per browser and input,
  and a mouse drag needed a separate path (the "glued to the cursor" bug came from that path). One pointer path with
  capture fixes desktop and mobile together and matches the hero carousel's look.
- **Performance (SC-006)**: only the strip's transform changes per frame; slide scale/opacity change by class with a
  CSS transition when the target changes. All 50 cards stay mounted, as before.
- **Alternatives**: tuning native scroll-snap (no control over fling distance; desktop drag still separate),
  a carousel library (new dependency, not wanted).

### R11 amendments (plan review rounds 1–2, 2026-12-03) — these win over the R11 text above

- **Glued-to-cursor cause (FR-007c)**: today's code already captures and ends on `pointerup`/`pointercancel`, so the
  bug comes from cases where no release reaches the track at all (macOS ctrl+click context menu, a second button,
  focus loss). The drag also ends on `contextmenu`, `window` `blur`, `lostpointercapture` and on a mouse
  `pointermove` with `buttons === 0`; `setPointerCapture` is wrapped in try/catch (synthetic or stale pointer ids
  throw `NotFoundError`).
- **Centred slide follows the middle**: the centred (full size, bright) slide and `onViewedStageChange` follow the slide
  nearest to the middle at every moment (drag, settle, wheel), changing only when a midpoint is crossed; on release
  the target is reported at once. (Reviewer question 1, decided by the coordinator: as it goes by.)
- **Fling tuning (reviewer question 2, decided: a strong flick reaches 10)**: extra slides scale with release speed up
  to `FULL_FLING_SPEED_PX_PER_MS = 2.5` → 10 stages; below `MIN_FLING_SPEED_PX_PER_MS = 0.3` the strip settles on
  the nearest slide. Tunable in the play check. This replaces `FLING_PROJECTION_MS`.
- **Clock**: handlers read `performance.now()`; unit tests fake it.
- **Wheel**: `ctrlKey` (pinch) ignored; horizontal-dominant deltas `preventDefault` (no history swipe) and pan with
  the rubber band, settling 120 ms after the last event; vertical deltas accumulate, one step per 100 px, reset
  after 120 ms idle, `preventDefault` only when they stepped.
- **Per-frame path**: the drag/settle offset is written to the strip's `style.transform` directly; reactive state
  changes only with the centred index; per-card values come from a `computed`.
- **Resize**: a `ResizeObserver` re-centres the strip.
- **Typed handle**: `StageCarouselHandle { step(delta) }` exported; `step` is a no-op at the ends; arrow keys allow
  repeats (Escape still ignores them).
- **Removals are unconditional**: `StageJumpBar`, `frontierStageId`, `stageBlocks`, `StageBlock`, `STAGES_PER_BLOCK`.
- **Round 2**: Select names the settle target from release / wheel settle / `step()` until the settle ends, while
  `data-centered` follows the middle; a normal flick (0.3–0.8 px/ms) moves exactly one stage, faster flicks scale to
  10 at 2.5 px/ms; `nearestIndex` takes an absolute strip position (0 = stage 1 centred).
- **T020 review (2026-12-03)**: (a) a flick against the drag direction counts only the slides fully dragged past:
  if the drag went the other way, target = `startIndex` + direction × (`floor(d)` + fling slides), `d` = the drag in
  slides measured in the flick direction (negative) — so a 0.6-slide drag flicked back at 0.5 px/ms lands on the start stage, and a 1.5-slide drag
  flicked back lands one stage back from where the strip is; same-direction flicks are unchanged. (b) the side-slide
  peek uses `translate3d(±7.5 %, 0, 0) scale(0.85)` with no `transform-origin` change, so a slide becoming centred
  does not jump. (c) the picker body centres the carousel vertically.

## R12 — Revision 2: swipe travel outside the carousel counts 3× (2026-12-04)

**Finding**: on a 1280 × 800 window the picker's carousel is 416 px wide. A real-input mouse drag from its middle to
370 px past its left edge delivered every `pointermove` and the `pointerup` through the pointer capture, so outside
travel was already counted, but only 1:1; an arm swipe on desktop therefore throws weakly.

**Decision**: a pure helper `scaledDragX(clientX, leftPx, rightPx)` in `stageCarouselMotion.ts` maps the pointer's x
to a scaled x: unchanged between the carousel's left and right edges (measured on `pointerdown` with
`getBoundingClientRect()`), and `left − OUTSIDE_DRAG_GAIN × (left − x)` / `right + OUTSIDE_DRAG_GAIN × (x − right)`
beyond them, with `OUTSIDE_DRAG_GAIN = 3`. Drag travel, the velocity samples and the release sample all use the
scaled x (the tap slop stays on raw travel). The fling rules, thresholds and the ±10 cap are unchanged. Example: from
the middle of a 416 px carousel, a 400 px swipe ending 192 px outside moves the strip 208 + 576 = 784 px (≈ 2.3
stages), and a release at 0.8 px/ms of mouse speed outside counts as 2.4 px/ms (≈ 9 stages).

**Alternatives**: adding a distance bonus at release (rejected: the strip would jump on release instead of moving
with the mouse); scaling the whole drag on desktop only (rejected: changes the inside feel the user called good and
splits touch from mouse, against FR-007b); a larger gain (3 is tunable at the play check).

## R13 — Revision 3: hero pictures centred on the drawn body (2026-12-04)

**Finding** (measured in the browser at 390 px, canvas 330 × 380 device px, weapons on): drawn body centre vs canvas
centre 165 — Warrior 158, Archer 184, Mage 190 (device px). `fitInto` centres `heroFitBounds(rig, weapon)` (idle
bounds over all idle frames plus the weapon's reach), which is wider than what frame 0 draws, unevenly per hero.

**Decision**: centre on pixels, since the parts' atlas rectangles carry transparent padding. `drawHeroFrame` gains an
optional `HeroDrawBox.shiftXPx` (added to the fitted origin) and an option to skip the weapon parts. `HeroPortrait`
draws: (1) the hero without the weapon parts at the normal fit, reads the canvas with `getImageData` and finds the
opaque (alpha > 40) column range; (2) clears and draws the full hero with `shiftXPx = canvasCentre − bodyCentre`,
clamped so the full figure's opaque range (measured on the same pass or a third quick scan) stays inside the canvas.
Portraits redraw only on a look change, art load or resize, so the extra draw and scan (≈ 125 k pixels) are cheap
and never per frame. If the canvas cannot be read, draw unshifted (today's look).

**Alternatives**: a per-hero offset table (rejected: gear looks change the outline); centring the full drawn figure
including the weapon (rejected: the Warrior's sword would push his body left, the one hero that looks right today);
re-deriving the fit from part rectangles (rejected: the rectangles' transparent padding is the error being fixed).
