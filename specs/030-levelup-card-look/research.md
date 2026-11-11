# Research: Level-Up Card Look

Feature 030. The spec (approved 2026-11-08) fixes the look; this file records how it is built.
Every decision below keeps the game rules unchanged (FR-024).

## R1 — Getting the run build to Vue

**Decision**: Add one field, `build: RunBuild`, to the two existing payloads
`run:levelup-offer` and `run:skill-chest-opened` (`src/types/events.ts`). `RunBuild` is
`{ actives: RunBuildSlot[]; passives: RunBuildSlot[] }`, each slot `{ cardKey, level }`, in
first-pick order (see [data-model.md](data-model.md) §1). `LevelUpDirector` fills it from
`pickedSkills` (a `Map`, so insertion order is first-pick order) with a private
`buildSnapshot()` called at the three emit sites:

- `triggerLevelUp()`: the build before the pick (the offer shows what the player owns now).
- `restoreOffer()`: the restored build; `replayUpgrades()` fills `pickedSkills` in the order of
  the saved list, so a resumed run's strip follows the restored order (spec Assumptions).
- `openSkillChest()`: built after the three upgrades are applied (FR-007).

**Rationale**: The snapshot travels with the event that opens the screen, so the screen can never
show a build from a different moment (no ordering race between two events). It allocates only
when a level-up or chest opens (not a hot path, Principle V). No rule code changes: the
snapshot reads the levels the director already keeps. It is declared in `BridgeEventMap`
(Principle I).

**Alternatives considered**:

- A new `run:build-changed` event that Vue caches: two events must arrive in the right order,
  and the cache must be reset on run start/resume; more code for the same data.
- Rebuilding the build in Vue from `run:levelup-applied` and `run:skills-restored` (as
  PauseOverlay does for its list): duplicates the level rules (cap at 5, fallbacks skipped)
  in Vue, and chest upgrades would need special handling.
- Extending `run:weapons-changed`: carries actives only and fires on its own schedule.

## R2 — What a card shows (the card face)

**Decision**: A pure helper `src/components/game/levelUp/cardFace.ts` turns one `SkillCard` plus
the `RunBuild` into a `CardFace` view (data-model §2): kind (`skill` / `mega` / `fallback`),
base name, Mega sub-line, icon key, frame colour key, pip states, New tag, pair socket
(`{ iconKey, name, owned }` or none), the "Mega needs <passive>" line, and the body text. It
reads the static catalog (`getSkillDefinitionByKey` from `src/data/skills.catalog.ts`, a
shared pure module Vue may import, Principle I):

- **Name**: `definition.title` (no "Lv.N" suffix, FR-008); for a Mega, `definition.megaName`
  with the sub-line "`<title>` evolves" (FR-014).
- **Text**: `card.description`; for a Mega the exact prefix `MEGA <megaName>: ` is removed
  when present (FR-015), and the first letter of the remaining text is capitalised (three Mega
  texts start in lower case after the prefix; found in the T017 browser check). The catalog
  texts are not edited.
- **Pair**: an active's `pairKey` (a passive) or a passive's `pairKey` (an active, `null` for
  Focus); fallbacks have none (FR-011). `owned` = the paired key is in the build.
- **Lock line**: active, `card.level === 4`, paired passive not in the build (FR-012).
- **New tag**: a non-fallback card with `card.level === 1` (the player does not own it; FR-010).
- **Pips** (FR-009): for pip `i` (0-based) of 5: `filled` when `i < level - 1`, `offered` when
  `i === level - 1`, else `empty`. On the chest screen the offered pip is `gained` (it pops
  instead of blinking, FR-017).

`SkillCard.pairedActiveTitle` is removed (type and `LevelUpDirector.buildCard`), because the
card face now derives the pair for both kinds from the catalog and nothing else reads it
(Principle VI: unused fields are removed). The two `LevelUpDirector.spec.ts` assertions on that
field are replaced, in the same task, by `cardFace.spec.ts` cases covering every pair (active
and passive) and Focus (Principle III: an outdated test is updated with the reason stated).

`SkillCard.maxLevel` stays and gives the pip count. `SkillCard.title` stays: it is the rules
module's display title (`nextCardFor`, unchanged by FR-024), asserted by the director and rules
tests, and the director's offer log; dropping it would change those modules' outputs for no
gain in this feature. `pairedActiveTitle` differs: it was added only for the old card and is
now derived for both kinds by `cardFace`.

**Rationale**: All display rules live in one small pure function that is easy to test for all
21 skills × levels, the components stay thin, and Phaser sends only the facts it owns (cards and
build). Nothing in the offer rules changes.

**Alternatives considered**: Adding `baseTitle`, `pairKey`, `megaName` fields to `SkillCard` in
the director: more payload and more Phaser code for static catalog facts Vue can read itself.
Putting the helper under `src/data/`: that folder is the shared rules layer synced to the
server; a Vue-only display helper does not belong there.

## R3 — The card icon sheet

**Decision**:

- **Build**: a new hand-run script `scripts/card-art/build.ts` (`npm run card-art:build`),
  following the effect-art pattern: raw CraftPix packs stay outside the repo, read from
  `EFFECT_PACKS_DIR` (default `$HOME/Downloads`, same check and messages as
  `scripts/effect-art/config.ts`); only the output is committed. `scripts/card-art/config.ts`
  lists the 21 sources exactly as the spec's "Card icons" table (pack folder + file).
- **Output**: `src/assets/cardIcons/card-icons.webp`, a grid of 128 px cells with a 4 px gutter
  between cells; each icon is resized to 128 × 128 and its edge pixels are extruded into the
  gutter, so scaled sampling never bleeds a neighbour into the frame. WebP quality 80,
  `alphaQuality` 100, effort 6. Budget: ≤ 102,400 bytes (SC-004), checked by the build (exit
  non-zero over budget) and by a unit test.
- **Layout source of truth**: `src/assets/cardIcons/layout.ts`, a module with no imports that
  exports `CARD_ICON_KEYS` (the 21 keys in sheet order), `CARD_ICON_CELL_PX` (128),
  `CARD_ICON_GUTTER_PX` (4) and `CARD_ICON_COLUMNS` (7, so 3 rows hold the 21 icons exactly). The build script imports it by
  relative path (it has no `@/` imports, so no mirrored table is needed); Vue imports it too.
- **Use from Vue**: `src/assets/cardIcons/index.ts` exports only `CARD_ICON_SHEET_URL` (Vite URL
  import of the WebP, like `src/assets/items/index.ts`). The UI helpers live in
  `src/components/game/levelUp/cardIcon.ts`: `cardIconSheetClass` (an Emotion class with the
  sheet as `backgroundImage`, `--icon-size`-sized box) and `cardIconStyle(key)`: the inline background size and position of a
  key's cell, written with `calc(var(--icon-size) * …)` so one style serves every displayed size
  (card frame, Mega frame, socket, strip slot). A component sets `--icon-size` in its Emotion
  class. Inline style is used only for these dynamic position/size values (Principle IV).
- **Loaded only by these screens**: only the level-up components import the module. The image
  is warmed once per page session by `LevelUpModal` on the first `run:started`
  (`warmCardIconSheet()` in `cardIcon.ts`: an `Image` with `decode()` when it exists, errors
  ignored), so the first level-up never shows empty frames; the lobby never
  requests it because the modal does nothing until a run starts.
- **Sources**: `src/assets/cardIcons/SOURCES.md` lists the 6 packs (folder, CraftPix id), the
  file per icon key, and the CraftPix licence link.
- **Icon keys** (data-model §3): the 6 active keys, `<active>_mega` for the 6 Megas, the 7
  passive keys, `fallback_heal`, `fallback_gold`.

**Rationale**: One request of about 75 KB for all 21 icons; the in-battle skills atlas
(`src/assets/skills/`) is not touched, so it cannot grow (FR-023, SC-004). A CSS sprite needs
no new dependency. The gutter avoids the thin seams a tight sprite shows at fractional scales on
3× screens.

**Alternatives considered**: 21 separate WebP files (like the lobby item icons): 21 requests,
and the spec asks for one sheet. Adding the icons to the skills atlas: it is Phaser-only and
must not grow. A JSON frame map: unnecessary when the grid is fixed and the key order lives in
one TS module.

## R4 — Component structure

**Decision**: Keep `src/components/game/LevelUpModal.tsx` (App mounts it; HudLayer imports
`LEVEL_UP_FLASH_MS`) as the owner of state and bridge handlers, and split the visuals into
`src/components/game/levelUp/`:

- `BuildStrip.tsx` — 6 active slots, a divider, 6 passive slots (FR-004–FR-007).
- `OfferCard.tsx` — one card in any of its looks (skill, Mega, fallback; tappable or chest).
- `cardFace.ts` — the pure view helper (R2).
- `cardIcon.ts` — the sprite class, `cardIconStyle()` and the sheet warm-up (R3).
- `levelUpMotion.ts` — the timing constants and keyframes shared by the modal and the card.

The level-up screen and the chest screen share one layout (FR-002): title plate, strip, card
row, then the hint or the Continue button.

**Rationale**: Today's file is 505 lines with duplicated chest/level-up markup; one card
component removes the duplication and keeps each file small (Principle VI).

## R5 — Motion and the pick sequence

**Decision** (constants in `levelUpMotion.ts`):

| Constant | Value | Use |
|---|---|---|
| `LEVEL_UP_FLASH_MS` | 250 (unchanged, stays exported from `LevelUpModal.tsx`) | XP flash before the screen shows |
| `CARD_RISE_MS` | 420 | one card's rise with a small overshoot (`cubic-bezier(0.34, 1.56, 0.64, 1)`) |
| `CARD_STAGGER_MS` | 90 | delay between cards (FR-019); 3 cards finish at 2 × 90 + 420 = 600 ms ≤ 700 |
| `HEADER_FADE_MS` | 200 | title plate and strip fade in |
| `PICK_ANIM_MS` | 450 | from the tap to the cmd emit (FR-020 ≤ 700) |
| `PIP_POP_MS` / `PIP_POP_STAGGER_MS` | 260 / 160 | chest pip pop, starting when the last card has risen (FR-017) |
| `CHEST_EXIT_MS` | 250 | chest exit fade before `cmd:close-skill-chest` (FR-018) |
| `MEGA_SWEEP_MS` | 3200 | one light-band cycle on a Mega card (FR-014) |

Pick sequence: the first tap stores `pickedCardId` (later taps on any card are ignored,
FR-020 / US1-5), the picked card gets the lift class (translate3d up, scale 1.06, gold ring) and
the others the drop class (translate3d down, opacity 0); the screen fades over the last 200 ms.
After `PICK_ANIM_MS` one timer sets `visible = false` and then emits
`cmd:select-levelup-card` (same order as today), so the run stays paused until the animation
ends and the modal is gone in the same step as `run:levelup-applied` (the Cypress helpers wait
for that event, then for the modal to be gone). A newer `run:levelup-offer` during the pick
clears the pick timer and replays the entry (spec edge case "New offer while visible"); the
director still waits for a pick, so nothing is lost. All timers are cleared on unmount.

The chest Continue works the same way: first tap starts the exit fade, after `CHEST_EXIT_MS`
the modal hides and emits `cmd:close-skill-chest`.

Entry stagger and pip-pop delays (pure `entryDelayMs(index)` / `pipPopDelayMs(index)` in
`levelUpMotion.ts`) are applied by Emotion style functions at the bottom of the file
(`entryDelayStyle(index)`, `pipPopDelayStyle(index)`, cached per index), not inline `style`:
Principle IV allows inline style only for dynamic positional or size values.
Every animation uses `transform` and `opacity` only, with `translate3d` (Principle V, FR-021);
no script runs per frame. Hover lift exists only under `@media (hover: hover)` (FR-013).

**Rationale**: CSS keyframes are composited and need no JS frame loop; one JS timer per
sequence keeps the cmd emit deterministic and testable with fake timers.

## R6 — Fitting a 360 × 640 phone

**Decision**: The overlay is a column (`min-height: 100%`, centred, 16 px side padding plus
`env(safe-area-inset-top/bottom)` as in `NavigationShell.tsx`, `max-width: 32rem`). Budget at 360 × 640 (FR-003): title plate ~40 px, strip ~44 px, cards
~300 px, hint/Continue ~48 px, gaps ~48 px → ~480 px, so nothing scrolls.

- **Cards**: a CSS grid row `grid-template-columns: repeat(N, min(8.5rem, calc((100% - 2 * 0.5rem) / 3)))`,
  `justify-content: center`, `align-items: stretch` (one height per row), gap 0.5 rem; N is the
  card count and every column is a third of the row (capped at 8.5 rem), so 1–2 cards keep the
  3-card size and are centred (US4-2). At 360 px each card is 104 px wide (≥ 96, FR-013),
  `min-height: 13rem` (208 px, ≥ 200). Updated after the T017 browser check: the first template,
  `repeat(N, minmax(6rem, 8.5rem))`, let 1–2 cards grow to their 8.5 rem maximum in the free
  space (131 px vs 100 px for 3 cards), and `min-height: 12.5rem` gave fallback-only cards 197 px. Name plate allows 2 lines;
  body text 0.6875 rem (11 px) minimum. On wide screens the max column width keeps the portrait
  shape. The row never wraps (no stacked rows at any size, FR-001).
- **Strip**: 12 slots of 1.5 rem (24 px) with a 0.125 rem gap and a 0.5 rem divider:
  ≈ 318 px, fits 328 px of content width; level numbers at 11 px in a corner badge.
- **Text**: no letter-spaced all-caps labels; weights and colours carry the hierarchy (FR-022).

## R7 — Reduced motion

**Decision**: Under `@media (prefers-reduced-motion: reduce)` the rise, bounce, lift/drop,
pop, blink and sweep keyframes are replaced by plain opacity fades of 150 ms (the sweep and
blink are off). The JS timers keep their values, so the pick still resolves within 700 ms and
tests do not depend on the media query.

## R8 — Palette

**Decision**: Use `src/styles/tokens.ts` colours: `colors.ironDark` (#2a313b), `colors.bg`
(#14100a, ink), `colors.parchment` (#e8d9b1), `colors.gold` (#f2c24b), `colors.accent`
(#d4a548), `colors.stone` (#6b5e4b), `colors.danger` (#a01b1b, New tag). Add two missing
tokens: `colors.ironDeep` = `#1c2129` and `colors.inkDeep` = `#0e0b07`. Icon frames use
`rarityPalette[rarity].fg` (actives epic, Megas legendary/gold, passives common–rare). No
gradient pills, no glow on every element (one gold ring on the picked card, one sweep on a
Mega), no emoji (the lock mark is a small CSS/SVG shape).

## R9 — Performance on the iPhone (SC-003)

**Decision**: Drop today's `backdropFilter: blur(...)` on the overlay and use an opaque-enough
ink scrim (`rgba(14, 11, 7, 0.88)`): a backdrop blur over the WebGL canvas is the most expensive
thing on this screen in WebKit. No `will-change`: WebKit already composites `transform`/`opacity`
keyframes, and a permanent `will-change` would keep extra layers alive. The Mega sweep is a
pseudo-element moved with `translate3d` inside a card with `overflow: hidden`.

## R10 — Tests

**Decision**:

- **Unit (Vitest)**: `cardFace.spec.ts` (every skill × level: name without suffix, Mega name and
  sub-line, prefix stripped, pip states, New tag, pair and owned for all 12 paired skills, none for
  Focus/fallbacks, lock line only on an active at level 4 without its passive); `cardIcons`
  asset test (21 keys, folder contents, WebP ≤ 102,400 B) and `cardIcon.spec.ts` (`cardIconStyle`
  cell maths, warm-up); `OfferCard.spec.ts`, `BuildStrip.spec.ts`, `levelUpMotion.spec.ts`,
  `lookRules.spec.ts`; the
  build-config test (21 sources, keys equal `CARD_ICON_KEYS`, env check); `LevelUpDirector.spec`
  additions for `build` on all three emit sites (order, levels, chest after upgrades, resumed
  order); `LevelUpModal.spec` updates and additions (strip slots and gold outlines, socket on
  active cards, Mega look hooks, fallback footer, chest not tappable, pick lock, delayed emit,
  Continue exit delay, newer offer during pick).
- **Changed tests (spec-driven only)**: the "Pairs with" tests now read the socket's
  `aria-label` and expect a socket on active cards (FR-011, FR-025); tests that clicked and
  expected the cmd at once now advance `PICK_ANIM_MS` / `CHEST_EXIT_MS` (FR-020, FR-018);
  payload literals in `GroundTooltip.spec.ts`, `HudLayer.spec.ts` and `LevelUpModal.spec.ts` add
  `build` (type change only); the modal's old texts change where the spec removes them (subtitle →
  "Choose Your Power" (the old title text, kept as the hint), the "MEGA EVOLUTION" banner → the Mega look, "Skill Chest" → "Skill chest");
  the listener test adds `run:started` (sheet warm-up); the `pairedActiveTitle` director assertions are replaced (R2). The
  existing skills-atlas budget test stays as is and proves the atlas did not grow.
- **E2E (Cypress)**: one new spec `cypress/e2e/levelup-cards.cy.ts` for the Vue↔Phaser seam:
  pick a card, force the next level-up, and see the picked skill's slot in the strip with level 1.
  The existing helpers and test ids keep working (FR-025).

---

# Revision 1 (2026-11-09, from the user's T019 play-test)

## R11 — Acquired skills: why Megas are missing, and the view model

**Finding**: `PauseOverlay` keeps one chip per unique key (`addSkillChip` skips a key it already
has) and `ResumeRunModal` takes `[...new Set(activeRun.activeUpgrades)]`; both print the catalog
`title` and `description`. Neither derives a level, so an active at level 5 shows as its base
skill (Twin Fang, not Blade Fury). Chest upgrades are not the cause: `LevelUpDirector.openSkillChest()`
emits `run:levelup-applied` for each upgrade, and `getActiveUpgradesSnapshot()` repeats each key
per level, chest levels included.

**Decision**: a pure helper `acquiredSkillsOf(keys: ReadonlyArray<string>): AcquiredSkill[]` in
`src/components/game/acquiredSkills/acquiredSkills.ts` (data-model §7). It counts each key in
first-seen order, skips keys that are no active or passive (unknown, fallback), caps the level at
`MAX_SKILL_LEVEL`, and returns actives first, then passives (each in first-seen order; the same
order as the build strip, FR-004). An active at level 5 is a Mega: Mega icon key `<id>_mega`, Mega
name, label "Mega", gold frame, and the Mega text from `megaText(definition)`, a helper exported
from `cardFace.ts` that `cardFace()` also uses (level 5 text without "MEGA <name>: ", first letter
capitalised; today's inline rule moved, not copied). Others: label "Level N", catalog
`description`, frame `rarityPalette[rarity].fg`.

`PauseOverlay` keeps `takenKeys: string[]` (a `ref`): `run:levelup-applied` appends the key,
`run:skills-restored` replaces the list with a copy of `cardKeys`, a non-resume `run:started`,
Restart and Surrender clear it, as today. The view models are a `computed()` over it. A run holds
at most ~60 keys, so no counter map is needed. `ResumeRunModal` moves its list into a `computed()`
over `activeRun.activeUpgrades` (today it is built in the render function, Principle V).

**Alternatives rejected**: send the build (`RunBuild`) to the Pause screen with a new event — a
bridge change for data the screen already receives; keep the chips and add a level suffix — the
user asked for icons.

## R12 — The icon row and its tooltip

**Decision**: `AcquiredSkillIcons` (props `skills: ReadonlyArray<AcquiredSkill>`), used by both
screens inside their existing "Skills Acquired" section.

- Icons: a wrapping flex row, gap 0.375 rem. Each icon is a `<button type="button">` of 2.75 rem
  (44 px, the touch-target minimum of FR-028) holding a 2.25 rem sprite (`cardIconSheetClass` +
  `cardIconStyle(iconKey)`, `--icon-size: 2.25rem`) in a 0.125 rem frame of `frameColor` on
  `colors.inkDeep`, and a corner badge with the level number (≥ 0.6875 rem) or the word "Mega" for a Mega (user's pick,
  2026-11-09; the badge may overhang the icon's corner and must stay within the 44 px button's
  row gap, never clipped). The open icon gets a gold
  outline.
- Tooltip: one bubble rendered in the flow directly below the icon row, as wide as the row, so it
  can never leave the panel or the screen at any icon position (spec edge case) and never needs
  measuring. It holds the name (bold), the level label and the description, on `colors.ironDeep`
  with a `colors.accent` border, text ≥ 0.75 rem. It appears with a short opacity/translate fade
  (≤ 150 ms; plain under reduced motion).
- State: `openKey: string | null`. Clicking an icon sets it to that key, or to `null` when it is
  already that key. Touch and mouse both produce `click`, so tap and click behave the same and
  nothing depends on hover (FR-030).
- Closing from outside: while a tooltip is open the component adds a document `click` listener
  (capture) and a `keydown` listener (Escape). The click closes the tooltip unless its target is
  inside one of the icon buttons (`closest("[data-acquired-icon]")`), whose own click handler
  toggles or moves it. It is `click`, not `pointerdown`, on purpose (plan review round 2): the
  bubble is in the page flow, so closing it moves the buttons below it; on `pointerdown` they would
  move under the finger before it lifts, and iOS would send the tap to whatever is now there (for
  example Surrender instead of Resume Run). On `click` the browser has already chosen the target.
  Both listeners are removed when the tooltip closes and on unmount. A tap on the tooltip bubble
  itself counts as "elsewhere" and closes it.
- Accessibility: `aria-label` = "<name>, level N" or "<Mega name>, Mega", `aria-expanded`, and
  `aria-controls` = the bubble's id only while it is open (the bubble does not exist when closed);
  the bubble has `role="tooltip"`.
- iOS Safari may not fire `click` for a tap on a non-interactive element unless the element or an
  ancestor below `body` has a click listener (or `cursor: pointer`); a listener on `document` does
  not count. So the Pause and Run in Progress overlay roots get a no-op `onClick` (no visual
  change; T024, T025), and taps anywhere on those screens reach the tooltip's document click
  listener. A unit test guards that the root registers a click listener; the device behaviour is
  checked in the user's re-test (T029).
- Both panels scroll (`overflowY: auto`), so a bubble opened near the bottom could sit below the visible part; on open the component calls `scrollIntoView({ block: "nearest" })` on the bubble (after the next tick, when it exists in the DOM; skipped where the method is missing).
- The Pause overlay renders nothing while hidden, so the open tooltip resets each time it hides.

**Alternatives rejected**: a floating popover above the tapped icon — needs measuring and edge
clamping inside a scrolling panel; hover tooltips (feature 025's item tooltips are mouse-only) —
the user asked for tap.

## R12b — Revision 2: floating tooltip and auto-close (user, 2026-11-09)

**Decision**: the bubble no longer sits in the page flow. The icon row's wrapper is
`position: relative`; the bubble is `position: absolute`, `left: 0`, `right: 0` (the row's width,
so it never leaves the panel sideways), `zIndex` above the section content, and its `top` is the
bottom of the whole icon grid plus a small gap (review 2026-11-09: anchoring it under the tapped
icon's own row covered the rows below, so a tap on a covered icon closed the tooltip instead of
moving it, against FR-030), read once on the click (no per-frame work; inline style for this
dynamic position is allowed by Principle IV). A small arrow points up at the tapped icon's column
(its `left` = the icon's horizontal centre, also an inline dynamic position). It overlays
the content below (Items Collected, buttons) and never changes the panel's height. The tooltip
closes by itself `TOOLTIP_AUTO_CLOSE_MS` (1000 ms) after it opened; moving it to another icon
restarts the timer; the timer is cleared on every close and on unmount. Closing by a click
elsewhere, Escape, or a second tap on the icon stays. Because closing no longer moves anything,
the iOS ghost-tap risk of R12 is gone; the close stays on `click` anyway (it also delivers the tap
to its target). `scrollIntoView({ block: "nearest" })` on open stays.

## R12c — Revision 3: under the tapped row, fade-out, no selected border (user, 2026-11-09)

**Decision**: (1) the bubble's `top` goes back to the tapped icon's `offsetTop + offsetHeight` plus
the gap (the user prefers it next to the icon even when it covers later rows; this reverses the
T034 grid anchoring); the arrow stays at the icon's centre. (2) Closing (second tap, a click
elsewhere, Escape, the 1 s auto-close, or the skill leaving the list) fades the bubble out over
`TOOLTIP_EXIT_MS` (150 ms, opacity plus a small upward `translate3d`) before it leaves the DOM,
through Vue's `<Transition>` leave classes (no extra timer of ours; Vue's own leave timer may still fire after an unmount, harmlessly, on a detached element). While it fades the bubble takes no pointer events, so a quick tap on an icon it covered still reaches that icon.
Moving the tooltip to another icon swaps its content in place without an exit fade. Under reduced
motion the exit is a plain short fade. The open/close state, listeners and the 1 s timer behave as
in R12b; `aria-expanded` and `aria-controls` follow the open state, not the fade. (3) The tapped
icon gets no gold outline or other selected look; the keyboard `:focus-visible` ring stays for
accessibility (it does not show on touch or mouse taps).

## R13 — Plate colour

**Decision (approved by the user at the Phase B gate, 2026-11-09)**: "dark bronze" plates. New tokens
`colors.bronze = "#5a3d1c"` (plate face) and `colors.bronzeRim = "#8a6a2e"` (the title plate's dim
frame under the glint). Normal skill name plates: `colors.bronze` face, `colors.gold` text (contrast
5.9:1), `colors.inkDeep` outline. Title plate: the same face with gold text inside the animated
frame (R14). Mega plate (gold, ink text) and fallback plate (stone, parchment text) unchanged; the
Mega now stands out more. Alternatives shown to the user: iron plate (`colors.ironDeep`, gold text,
9.7:1) and weathered stone (`colors.stoneDark`, parchment text, 9.3:1).

## R14 — Animated title border

**Decision (approved by the user at the Phase B gate, 2026-11-09)**: a gold glint circling the frame. The title `h2`
keeps its `0.1875rem` `colors.inkDeep` border as the dark outline (FR-027) and
gets `position: relative`, `overflow: hidden`, `isolation: isolate`, padding 0.1875 rem (the frame
width) and `colors.bronzeRim` as its background; its text sits in an inner span with the bronze
face (`position: relative`, `zIndex: 1`). A `::before` layer, a square of 150 % of the plate's
width (`width: 150%`, `aspectRatio: 1`, centred with `left/top: 50%` and negative margins of 75 %,
since vertical percentage margins follow the width too) with a `conic-gradient` wedge of
`colors.gold`, rotates with `transform: rotate()` once per `TITLE_GLINT_MS` (4000 ms, linear,
infinite). Only the frame ring shows it, so a bright glint travels around the plate. Under reduced
motion the layer is hidden and the frame is `colors.accent` (a still gold frame). No layout
change; one composited layer per screen. Alternatives shown: an edge sweep (a band passing left to
right, like the Mega sweep) and a slow breathing gold frame (opacity pulse).

## R16 — Revision 2: full-width name banner (user, 2026-11-09)

**Decision**: the card's name plate becomes a banner: it spans the card's full inner width and
sits flush on the card's top edge (no top padding above it, no side gap; the card's own border and
rounded corners frame it; its bottom edge keeps the dark `colors.inkDeep` line). The 1.125 rem
band reserved for the "New" tag (`TAG_BAND`) is removed, which frees that height for the text.
The "New" tag moves onto the icon frame's top-left corner (mirroring the pair socket on the right
corner), because over the banner it would cover 2-line names such as "Golden Ward". Looks keep
their colours: bronze (skill), gold (Mega, with the sub-line), stone (fallback). Card width and the
13 rem minimum height stay (FR-013).

## R15 — Hover lift transition

**Decision**: inside the existing `@media (hover: hover)` block of a tappable card, add
`transition: transform ${HOVER_LIFT_MS}ms ease-out` (150 ms), so the lift and its return ease; under
`prefers-reduced-motion: reduce` the transition is `none`. CSS animations override transitions,
so the rise and pick animations are unaffected; the card keeps its `translate3d(0, 0, 0)` rest
transform.
