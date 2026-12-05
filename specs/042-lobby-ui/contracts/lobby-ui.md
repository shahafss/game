# Contract: lobby UI (feature 042)

Test ids below are the contract the unit and Cypress tests use. Existing ids not listed keep their meaning.

## U1. Lobby (`HomeView`)

- Shows `HeroSelectCarousel`, then one lobby stage card for `state.selectedStage`
  (`data-testid="lobby-stage-card"`, wrapping `StageCard` with `openable` and the difficulty choice), then
  `<PlayerActionNotice scope="stage" />`, then START (`start-battle`).
- No `stage-carousel`, `scroll-track`, `stage-dot`, arrow buttons or jump chips on the lobby.
- START starts `{ stageId: state.selectedStage, difficulty: shownDifficulty(...) }`.
- Tapping the lobby card outside its difficulty buttons (or Enter/Space on it) opens the picker.

## U2. Lobby stage card (`StageCard`)

- New props: `hardUnlocked: boolean` (default false), `showDifficulty: boolean` (default true), `openable: boolean`
  (default false); new emit `open`.
- With `openable`: `role="button"`, `tabindex=0`, a hint row "Change stage ›" (`data-testid="stage-change-hint"`),
  emits `open` on click/Enter/Space; difficulty buttons stop propagation.
- Difficulty buttons: `data-testid="difficulty-normal"` / `difficulty-hard`; the active one is the
  `selectedDifficulty` prop (the caller passes `shownDifficulty`).
- Hard on a card with `hardUnlocked === false`: `aria-disabled="true"`, `data-locked="true"`, 🔒 icon, hint
  "Win on Normal first" (`data-testid="hard-locked-hint"`); a click emits nothing.
- A card with Hard locked shows Normal active.
- `showDifficulty === false` (picker): no difficulty row.
- Everything else (name, art thumbnail, time, best time, lock hint, material share, hero XP rows) is unchanged.

## U3. Stage picker (`StagePickerModal`)

- Root `data-testid="stage-picker"`, `role="dialog"`, `aria-modal="true"`, fixed, `zIndex.modal`, covers the lobby
  including START and the tab bar.
- Close button `data-testid="stage-picker-close"`, label "Close", text ✕, top-right, at least 44 × 44 px. Escape
  closes (keydown listener on `document`, removed on unmount, `event.repeat` ignored). Outside taps do nothing.
- Contains `StageCarousel` (U4) started at the selected stage.
- Select button `data-testid="stage-picker-select"`, label "Select", full width, at least 3 rem tall; disabled when
  the stage in view is locked or `game.runElsewhere` is true.
- Emits `select(stageId)` and `close`. It never calls player actions itself.

## U4. Browse carousel (`StageCarousel`)

- Props: `initialStageId: StageId` (required). Emits `viewedStageChange(stageId)` on mount and on every change of
  the centred card.
- Keeps `StageJumpBar` (unchanged ids `stage-jump-frontier`, `stage-jump-<n>`) and the track
  (`data-component="scroll-track"`, `snap-item`) with 50 `StageCard`s (`showDifficulty={false}`).
- No arrows, no dots, no `selectStage` call, no watch on the selected stage (an open picker does not jump when the
  selection changes elsewhere).

## U5. Hero carousel (`HeroSelectCarousel`)

- Slots are `HERO_SLOT_FRACTION` of the container; portrait `HERO_PORTRAIT_REM` tall; card taller than wide.
- Same ids (`hero-select-carousel`, `carousel-strip`, `carousel-item`, `hero-card-<id>`, `hero-portrait-<id>`,
  `hero-level-<id>`, `hero-xp-fill-<id>`, `hero-xp-max-<id>`), same looping, swipe, tap and selection behaviour.

## U6. Tabs (`NavigationShell`)

- Order and labels: Blacksmith, Character, Battle, Skills, Shop; buttons `data-testid="tab-<id>"` with ids
  `blacksmith`, `character`, `battle`, `skills`, `shop`. `battle` shows `HomeView` and is active on launch and after
  a run.

## U7. Currency bar (`CurrencyBar`)

- `data-testid="currency-gold"`: gold icon `<img alt="Gold">` + count; `data-testid="currency-diamonds"`: diamond
  icon `<img alt="Diamonds">` + count. No "G"/"D" text, no background, border, radius or shadow on either.
- Number format unchanged (`12345` → `12.3K`).

## U4 Revision 1 (2026-12-03, research R11) — replaces U4's track and jump bar

- No `StageJumpBar`, no `stage-jump-*` ids, no `scroll-track` / `snap-item`.
- Strip `data-component="stage-track"`; slides `data-component="stage-slide"` with `data-card-index` and
  `data-centered="true"` on the slide in view; each slide holds `stage-card-<id>` (`showDifficulty={false}`).
- Props unchanged (`initialStageId`, `onViewedStageChange`); exposes a `step(delta: number)` method (template ref)
  that the picker calls for ← / →.
- The picker (U3) forwards ArrowLeft / ArrowRight from its `document` keydown listener to `step(-1)` / `step(1)`.
- Amendment (plan review): `data-centered` follows the slide nearest the middle at every moment; the picker types its
  ref with the exported `StageCarouselHandle`; ArrowLeft/ArrowRight allow key repeats (Escape still ignores them).

## U4 Revision 2 (2026-12-04, research R12)

Swipe travel beyond the carousel's left/right edge counts `OUTSIDE_DRAG_GAIN` (3) times for the strip's movement and
the release speed; inside the carousel it stays 1:1. No change to ids, attributes or the ±10 cap.
