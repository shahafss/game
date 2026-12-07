# Contract: Tutorial UI (feature 044)

## U1. When the guide shows

`useTutorial().shown` is true only when all hold:

1. `phase !== "none"` (data-model section 4).
2. The player state is loaded (`game.isReady`).
3. No active run: `state.activeRunRef === null` and `state.activeRun === null` (covers the resume offer and the
   view-only lobby).
4. `useRunSync().runActive.value === null` (the run-active dialog is closed).
5. The account screen and the admin panel are closed.
6. The fresh-start notice is closed (`setFreshStartOpen`).
7. `useRunSession().activeTab.value === "battle"`.
8. `isDevTutorialOff()` is false.

When `phase` goes from `none` to anything else, the composable selects the Battle tab.

`TutorialOverlay` is the last child of `NavigationShell` and renders nothing while `shown` is false. It therefore
never renders during a run or behind the connection gate.

`useTutorial().active` (`phase !== "none"` and the DEV switch off) is what the guest reminder waits on (FR-029).

## U2. Input

| Input | Line still appearing | Line done, `wait: "tap"` | Line done, `wait: "button"` | `wait: "start"` |
|---|---|---|---|---|
| Click anywhere in the overlay (not on a bubble button) | show the whole line | next line / next phase | nothing | nothing |
| Enter or Space (not let through, see below) | show the whole line | next line / next phase | nothing | nothing |
| The bubble's button (`tutorial-ready`) | not shown yet | not present | next line | not present |
| Click on the lit thing | reaches the lobby only when the line is `interactive` | cover catches it: as a click | reaches the hero carousel | reaches START BATTLE |

- One click or key press does exactly one of: complete the line, or move on. Never both.
- While the skip question is open nothing above applies: only its Yes and No react.
- Enter and Space are cancelled (`preventDefault`) and counted as a click, unless the event's target is inside the
  guide block, inside the skip question, or (on an `interactive` line) inside the lit element; then the browser's
  normal handling applies and the tutorial does nothing with the key.
- The `tutorial-ready` button is rendered only when the line is done, and is disabled while
  `usePlayerActions().isPending("hero")`.
- After the last `tour` line: the local step becomes `tourDone` and `tourDone` is saved. After the last `closing`
  line, or Yes on the skip question: the local step becomes `finished` and `finish` is saved.
- When `state.activeRunRef` goes from null to set while the step (the later of server and local) is `tourDone`, the
  local step becomes `battleStarted`. (`inRun` is set later in the start flow and is not used for this.)

## U3. Skip

`tutorial-skip` is on every bubble. It opens `ConfirmDialog` inside the overlay with the message "Skip the
tutorial?", accept "Yes" (`confirm-accept`), cancel "No" (`confirm-cancel`). No closes it and changes nothing. Yes
finishes the tutorial (U2, last bullet).

## U4. Elements and test ids

Lobby elements get a `data-tutorial-target` attribute and nothing else (the Account button gets
`data-tutorial-block` instead: it floats over the `heroes` rectangle and must stay dimmed and blocked):

| Target | Element |
|---|---|
| `currencies` | the currency bar's wrapper in `NavigationShell` |
| `tabs` | the `<nav>` tab bar in `NavigationShell` |
| `heroes` | the hero carousel's container in `HomeView` |
| `stage` | the stage card's container in `HomeView` (`lobby-stage-card`) |
| `start` | the START BATTLE wrapper in `HomeView` (button and its messages); (Revision 2) its padding is the same thin `spacing.xs` on all four sides, so the lit frame around the button is even (the lobby keeps its outer spacing with margin) |

Overlay:

| Test id | Element |
|---|---|
| `tutorial-overlay` | the overlay root; `data-phase`, `data-target` (the lit target or `none`) |
| `tutorial-dim` | each dark panel (1 when nothing is lit, 4 around a lit thing) |
| `tutorial-target-cover` | the transparent cover over the lit thing (absent on `interactive` lines) |
| `tutorial-block` | a dark, tap-catching panel over a `data-tutorial-block` element where it intersects the lit rectangle (every line with a target) |
| `tutorial-guide` | the guide block (picture and bubble) |
| `tutorial-guide-picture` | the `<img>` (`alt` = the guide's name) |
| `tutorial-guide-name` | the name on the bubble |
| `tutorial-line` | the line; `data-line-id`, `data-done` ("true"/"false"); its animated spans are `aria-hidden` |
| `tutorial-line-spoken` | visually hidden node inside an `aria-live="polite"` region holding the whole text of the current line |
| `tutorial-continue` | the "tap to continue" mark (only when done and `wait: "tap"`) |
| `tutorial-ready` | the hero pick button |
| `tutorial-skip` | the Skip button |
| `account-replay-tutorial` | "Replay tutorial" on the Account screen |

## U5. Layout (`src/components/meta/tutorial/tutorialLayout.ts`, a leaf module without imports)

```ts
export interface Box { left: number; top: number; width: number; height: number }

/**
 * The dark panels for a lit rectangle inside `area` (both in the overlay's coordinates): top, bottom, left and
 * right of `lit`, clipped to `area`, zero-area panels left out. `lit === null` gives one panel = `area`.
 */
export const dimPanels: (area: Box, lit: Box | null) => Box[]

/**
 * Where the guide block's top edge goes. With `lit`: the larger free band (above or below it), next to `lit` with
 * `gap`, clamped so the block stays inside `safe`. Without: the block's centre at two thirds of `safe`'s height.
 * `fits` is false when neither band is as tall as the block; the block is then put in the larger band and clamped.
 */
export const placeGuide: (
  safe: Box, lit: Box | null, blockHeight: number, gap: number
) => { top: number; side: "above" | "below" | "free"; fits: boolean }
```

- The panels never overlap the lit rectangle; together with it they cover `area` exactly.
- The overlay root is `pointer-events: none`; the panels, the cover, the guide block and the skip question are
  `pointer-events: auto`. So the only place where input reaches the lobby is the lit rectangle of an `interactive`
  line, minus the `tutorial-block` panels inside it.
- The guide block spans the overlay's width minus the side gutters, at most 26rem, centred.
- At 390 x 844, for every line of the script, the guide block does not intersect the lit element (SC-005, checked in
  Cypress with real rectangles).
- Panel rectangles and the guide's position are inline styles (dynamic position and size, constitution IV). They
  change at once on a new line; the overlay fades in once (opacity), the guide flies in and bobs with
  `translate3d` only, and all of it is off under `prefers-reduced-motion: reduce`.

## U6. Saving (research R5)

- `sendTutorialEvent(event)` in `usePlayerActions` goes through `runAction` (scope `tutorial`), so it follows every
  existing rule (view-only, offline, one request at a time) and applies the state in the answer.
- `tourDone` and `finish` are background saves: a failure shows nothing in the tutorial and leaves `pendingSave`
  set. `pendingSave` is sent when it is set, on every tap that moves on, when the overlay's host mounts, and when
  the connection status returns to `online`. A success clears it if it is still the same event.
- `localStep` is cleared when the server's step is at or past it, on account change, and after a successful
  `restart`.

## U7. Replay (Account screen)

- `account-replay-tutorial` shows when `state.tutorialStep === "finished"`, and in a DEV build at every step.
- Disabled while the request is on its way or the lobby is view-only (`runElsewhere`).
- Press: `useTutorial().replay()` sends `restart`. On success it clears the local tutorial state, closes the account
  screen and selects the Battle tab; the tutorial then shows from `welcome-1` by U1. On failure the account screen
  stays and shows the action's message (`noticeFor("tutorial")`).

## U8. DEV switch and Cypress

- `isDevTutorialOff()` (`usePersistence`): `import.meta.env.DEV && localStorage["gem-survivor.dev.tutorial-off"] ===
  "1"`, false on any storage error. Read once when `useTutorial` is first used.
- `cypress/support/server.ts` seeds the key in its `beforeEach` (through `pendingStorage`), so every existing spec
  runs without the tutorial.
- `cy.showTutorial()` removes the seed for the next page load; it is called before a test's first `cy.visit`. Only
  `cypress/e2e/tutorial.cy.ts` calls it.

---

# Revision 1 (2026-12-06)

U1 to U8 still hold except where this part changes them. Reasons: research R17 to R29; shapes: data-model sections
1a, 2a, 3a, 4a and 6.

## U1a. When the guide shows (changes U1)

- Rule 1 reads `phase` from `tutorialPhaseWithTour(step, hasActiveRun, visitTour)` (data-model 4a), so the side tours
  pass it too.
- Rule 7 becomes: the current line's `tab` is null or equals `useRunSession().activeTab.value` (FR-056). A tab line
  (`tab: null`) shows on any tab, Shop included (FR-056 as amended).
- The Battle tab is selected only when `phase` changes from `none` to `tour`, `startBattle` or `closing`. A side tour
  never selects a tab: it starts on the tab the player is on, and its tab line asks for its own tab.
- `active` (the guest reminder's wait, FR-029, FR-066) is true during a side tour too.

## U2a. Input on tab lines, and phase ends (extends U2)

| Input | Tab line (`wait: "tab"`), still appearing | Tab line, done |
|---|---|---|
| Click anywhere in the overlay but the lit tab | show the whole line | nothing (no continue mark, FR-054) |
| Enter or Space (not let through) | show the whole line | nothing |
| Click on the lit tab button | reaches the button (the line is `interactive`): the tab opens through `NavigationShell`'s own handler | same |

- A watcher on (current line, active tab) calls `next()` when the line has `wait: "tab"` and the active tab equals its
  `opensTab`. It also runs when a line becomes current, so a side tour that starts on its own tab moves past its tab
  line before it is painted (FR-062).
- While a tab line is current only the lit tab button reaches the lobby; the rest of the tab bar is dimmed and blocked
  (no hole growth, R25).
- Phase ends: after the last `closing` line (`character-6`) the local step becomes `finished` and `finish` is saved
  (U2's rule, now after the Character tour, FR-053). After the last `skillsTour` / `blacksmithTour` line the tour ends
  (data-model 4a): it is marked done locally, `skillsTourDone` / `blacksmithTourDone` is saved in the background, and
  the guide leaves.

## U3a. Skip (replaces U3's "on every bubble")

- `tutorial-skip` is a child of the overlay root, not of the bubble. It shows whenever the guide shows, with
  `data-spot`:

  | `data-spot` | Where |
  |---|---|
  | `bottomRight` | right edge of the safe box, bottom one gap above the tab bar (the default) |
  | `bottomLeft` | left edge of the safe box, same height; when `bottomRight` meets the lit box |
  | `aboveLit` | right edge of the safe box, bottom one gap above the lit box, top clamped to the safe box's top; when both bottom spots meet the lit box (FR-047 as amended) |

- At least 2.75rem high (touch size; checked in unit tests and in Cypress). Its click stops propagation (never counts as a tap on the overlay) and opens the
  question. Enter and Space on it get the browser's normal handling. When the question closes, focus returns to it.
- The question is unchanged ("Skip the tutorial?", Yes `confirm-accept`, No `confirm-cancel`). Yes during `tour`,
  `startBattle` or `closing` finishes the first tutorial (`finish`); during `skillsTour` / `blacksmithTour` it ends only
  that tour, for good (FR-063).
- Skip never intersects the guide block or the lit box (SC-014), in every case, `fits: false` included: when nothing
  fits, Skip stays in the bottom band and the guide gives way (U5a rule 3).

## U4a. Elements and test ids, Revision 1

New lobby attributes (each on an element that exists; nothing else changes on those screens, except the START
wrapper's width):

| Attribute | Element |
|---|---|
| `data-tutorial-target="tabCharacter"` / `"tabSkills"` / `"tabBlacksmith"` | the Character, Skills, Blacksmith tab buttons in `NavigationShell` |
| `data-tutorial-target="characterSlots"` | `PaperDollView`'s three-column slot area |
| `data-tutorial-target="characterPower"` | the ATK / HP summary bar in `CharacterView` |
| `data-tutorial-target="characterStats"` | `CharacterStatsPanel`'s root |
| `data-tutorial-target="characterInventory"` | the "My Equipment" section in `CharacterView` |
| `data-tutorial-target="skillsPoints"` | the points badge in `SkillTreeView` |
| `data-tutorial-target="skillsTree"` | the tree canvas (`skill-tree-canvas`) in `SkillTreeView` |
| `data-tutorial-target="blacksmithModes"` | the Upgrade / Enhance switch in `BlacksmithView` |
| `data-tutorial-target="blacksmithInventory"` | the inventory column in `BlacksmithView` |
| `data-tutorial-target="blacksmithAnvil"` | the `<aside>` of `UpgradeAnvil` (`data-testid="upgrade-anvil"`) and of `EnhanceAnvil` (`data-testid="enhance-anvil"`); both components return fragments, so the `<aside>` carries the attribute |
| `data-tutorial-viewport` | `NavigationShell`'s view area (the element between the currency bar and the tab bar) |
| `data-tutorial-avoid` | `HomeView`'s stage card container and START wrapper |

The START wrapper hugs its content (`alignSelf: "center"`, `maxWidth: "100%"` instead of `width: "100%"`).

Overlay test ids, changed or new:

| Test id | Element |
|---|---|
| `tutorial-overlay` | unchanged; `data-phase` can now also be `skillsTour` / `blacksmithTour` |
| `tutorial-skip` | the overlay's Skip button (no longer inside `tutorial-guide`); `data-spot` (U3a) |
| `tutorial-highlight` | (Revision 2; was `tutorial-ring`) the brightened lit box, no outline; `data-capped` (`"true"` when the lit box is only the target's top part, cut by the layout's cap, by the layout's nothing-fits cut or by the view's edge; U5a) |
| `tutorial-fade-layer` | (Revision 2) the wrapper that fades in once (opacity, 250 ms, off under reduced motion) and holds everything except `tutorial-highlight`; `pointer-events: none`. The highlight is never inside it: an opacity-animated ancestor would stop the backdrop brightening |
| `tutorial-safe-area` | a hidden, non-interactive probe that measures the safe box (safe-area insets, side gutters and a small top/bottom inset) |
| `tutorial-corner` | each of the 4 corner fillers (only when something is lit) |
| `tutorial-guide-slot` | the positioned wrapper of `tutorial-guide`; `data-side` (`left`, `below`, `above`, `cap`, `anchor`, `free`), `data-fits` |
| `tutorial-guide-picture` | the sprite strip `<img>` (`alt` = the guide's name) inside its frame box |
| `tutorial-continue` | unchanged; absent on tab lines |

## U5a. Layout, Revision 1 (replaces `placeGuide`)

```ts
export type SkipSpot = "bottomRight" | "bottomLeft" | "aboveLit"
export type GuideSide = "left" | "below" | "above" | "cap" | "anchor" | "free"

export interface TutorialLayoutInput {
  area: Box            // the overlay's box
  safe: Box            // area minus the safe-area insets and side gutters
  barTop: number       // the tab bar's top edge
  lit: Box | null      // the lit box, already clipped (see below)
  anchor: Box | null   // the gold and diamond counts (lines without a target)
  avoid: readonly Box[] // data-tutorial-avoid boxes (lines without a target)
  guide: { width: number; height: number }
  skip: { width: number; height: number }
  gap: number          // 12
}

export interface TutorialLayout {
  guide: Box
  side: GuideSide
  skip: Box
  skipSpot: SkipSpot
  lit: Box | null      // the box to light: the input's, or its top part when capped
  capped: boolean
  fits: boolean
}

export const layoutTutorial: (input: TutorialLayoutInput) => TutorialLayout
/** The four radius x radius corner boxes of a lit box (top left, top right, bottom left, bottom right). */
export const holeCorners: (lit: Box, radius: number) => Box[]
/** height + gap + guideHeight > viewHeight − (skipHeight + 2 x gap): the target and the guide under it do not fit
 *  above the Skip band (the same room the cap uses). */
export const isTallTarget: (
  height: number, viewHeight: number, guideHeight: number, skipHeight: number, gap: number
) => boolean
```

`dimPanels` is unchanged and is called with the layout's `lit`. `placeGuide` and its tests are deleted.

Rules, in order (R21, R22):

1. **Skip**: `bottomRight` at `(safe right − skip width, barTop − gap − skip height)`; `bottomLeft` at the safe box's
   left edge, same top, when `bottomRight` intersects `lit`; `aboveLit` (right edge, bottom one gap above `lit`'s top,
   top clamped to `safe.top`) when both intersect it. If the clamped `aboveLit` still intersects `lit`, Skip is
   `bottomRight` and the line goes straight to `cap` (rule 3).
2. **Room**: the safe box from its top down to one gap above Skip's top, for every spot (so the guide and Skip never
   meet).
3. **Lit line** (`lit` not null), first that fits inside the room: `left` when `lit.left − gap − safe.left ≥ guide
   width` (top = lit top, clamped into the room); `below` (top = lit bottom + gap); `above` (bottom = min(lit top − gap,
   room bottom)); else `cap`: Skip moves to `bottomRight` (bottom band), the room is rebuilt from that Skip, the guide's
   bottom is the room's bottom, and the lit box keeps the part from its top to `room bottom − guide height − gap`, when
   that part is at least 48 px (`capped: true`). Else nothing fits: Skip stays `bottomRight`, the lit box is cut to end
   one gap above Skip's top (if it reaches further; when that leaves no height, `lit` is `null`: no highlight, no corners,
   one full dim panel), and the guide gives way: top = clamp(lit bottom + gap, room top,
   room bottom − guide height), `fits: false` (the only case where the guide may overlap the lit box).
4. **Unlit line**: with `anchor`: top = anchor bottom + gap (`anchor`). If that box intersects an avoid box: top =
   max(room top, highest avoid box's top − gap − guide height) (`free`; the guide may overlap the anchor: nothing is
   lit); `fits: false` only if the guide still intersects an avoid box. Without `anchor`: the guide's centre at two
   thirds of the room (`free`).
5. The guide's left edge is always `safe.left`. Intersections are strict (touching edges do not count). Skip never
   intersects the guide or the returned `lit`, in every case.

Measuring (`TutorialOverlay`):

- The lit element's box is intersected with the overlay's box and, when the element is inside
  `[data-tutorial-viewport]`, with that element's box.
- `data-capped` on the highlight is `"true"` when the layout's `capped` is true, or the final highlight box (after the view's
  edge and the layout's nothing-fits cut, U5a rule 3) ends above the element's bottom edge; that top part counts as the lit thing (FR-048, SC-012).
- Before measuring a new line's target: if `isTallTarget(target height, viewport height, guide height, Skip height,
  gap)`, the nearest ancestor whose computed `overflow-y` is `auto` or `scroll` **and** whose `scrollHeight −
  clientHeight > 1` gets `scrollTop` so the target's top meets its top (an ancestor that only scrolls sideways, such as the
  Skills tree's row with `overflow-x: auto`, computes `overflow-y: auto` but fails the size check and is skipped);
  a tall target with no such ancestor (for example the Blacksmith at 1280 x 800, which has no vertical scroller) is not
  scrolled and is measured as it is; other targets get `scrollIntoView({ block: "nearest" })` as in slice 1, then, if the target's bottom is still
  below its nearest vertical scroller's visible area (same scroller rule), that scroller's `scrollTop` grows by the
  hidden amount rounded up, capped so the target's top never goes above the scroller's top (browsers can stop a few
  pixels short; seen with the Blacksmith anvil at 390 x 844).
  `scrollIntoView({ block: "start" })` is never used.
- The guide slot and Skip are `visibility: hidden` until the first measure after the overlay shows; afterwards both
  move with `translate3d` only. The guide's own size is measured from the slot (ResizeObserver, as in slice 1).
- The guide slot is at most min(24rem, the safe box's width) wide (a `max-width` of `min(24rem, <safe width>px)`; 24rem
  alone overflows a 390 px phone).
- Numbers checked in Cypress: at 390 x 844 on every line, and at 1280 x 800 on the Battle tab tour, the Skills tour and
  the Blacksmith tour, the guide does not intersect the lit box (the highlight's box), Skip intersects neither and is at least 44 px high,
  the highlight's box is inside `[data-tutorial-viewport]` for targets on the tab screens, and the guide's left edge is
  within 2rem of the safe left edge (SC-011, SC-012, SC-014); at 1280 x 800 the guide on the welcome lines does not
  intersect the stage card or START.

## U6a. Saving the side tours (extends U6)

- `pendingTourSaves` holds the tours whose `<tour>TourDone` save has not landed, in the order they were finished, no
  duplicates. It is sent through the same `sendTutorialEvent` as the first tutorial's saves.
- `flush()` sends one request at a time: `pendingSave` first, then each tour save in order; a success removes what it
  sent and continues; a failure stops and keeps the rest. It runs at the same moments as in U6 (a tap that moves on,
  the lobby mounting, the connection coming back) and right after a side tour ends.
- `localToursDone` keeps a finished tour done on this device until the server's `tutorialToursDone` holds it, so the
  same tour never shows twice in a session even when its save is still pending.
- Closing the game or changing the account drops both lists; a tour whose save never landed is due again (FR-064).

## U7a. Replay (extends U7)

A successful `restart` also clears `localToursDone`, `pendingTourSaves` and `visitTour` (the server answer already
holds `tutorialToursDone: []`). The current visit stays checked, so no side tour starts in the same visit; the first
tutorial starts at `welcome-1` as before. `POST /dev/player/reset` gives the same server state (S1a).

## U8a. DEV switch and Cypress (extends U8)

- The DEV switch hides the side tours too (`active` is false in every phase), so existing specs never see them.
- Seeded or fixture states without `tutorialToursDone` read as "every tour done"; `buildPlayerStateDto` defaults to
  both tours done.
- `cypress/e2e/tutorial.cy.ts` brings a tour in with `cy.devGrant` (hero XP for a point, a material for the
  Blacksmith) and a reload, and marks tours done with `cy.playerAction` where a test must not see them.

## U9. Lobby visits (FR-057, FR-059, FR-061)

- `beginLobbyVisit()` and `endLobbyVisit()` are module-level exports of `src/composables/useTutorial.ts`, the same
  form as `flushTutorialSave` (not members of `useTutorial()`). `NavigationShell` imports them and calls
  `beginLobbyVisit()` from its `onMounted` (after `flushTutorialSave()`) and `endLobbyVisit()` from its `onUnmounted`. The shell mounts when the lobby appears: on launch after the connection
  gate, after a run ends, and after an account change.
- The visit's tour is picked once, at the first moment the visit is open, `game.isReady` is true and no run is active
  (a declined resume offer leaves the lobby open, so the pick happens then). The pick is null when the first tutorial
  is not `finished` at that moment or the DEV switch is on; otherwise `dueTutorialTour(toursDone,
  hasUnspentPassivePoint(state.heroProgression, state.selectedHeroId), hasUpgradeMaterial(state.materials))`: only the
  selected hero's points count (coordinator D6), because the Skills screen shows that hero's points and tree.
  Changing the selected hero later in the visit starts nothing.
- Things that change later in the same visit (a DEV grant, the first tutorial finishing, a material bought) start
  nothing until the next visit.
- The tour's lines are shown under U1a's rules: a notice, dialog, the account screen or the admin panel hides the
  guide without ending the tour; it comes back on the line it was on.
- `endLobbyVisit()` drops an unfinished tour (`visitTour = null`) without marking it done: it is due again on the next
  visit and starts from its first line (FR-064).

## U10. The guide's look (FR-049 to FR-052)

- **Block**: a row with the creature on the left and the bubble on the right, vertically centred, at most min(24rem,
  the safe box's width) wide (U5a).
- **Creature**: a frame box 5.5rem wide with `aspect-ratio: GUIDE_SPRITE.frameWidth / GUIDE_SPRITE.frameHeight` (240 / 152)
  and `overflow: hidden`, holding
  `guide-sprite.webp` as an `<img>` 1800% of the box's width (`GUIDE_SPRITE.frames` x 100%), animated
  `translate3d(0, 0, 0)` to `translate3d(-100%, 0, 0)` with `steps(18)` over `GUIDE_SPRITE.loopMs` (1200 ms),
  infinite. Under `prefers-reduced-motion: reduce` the animation is off (frame 0). The slice 1 bob is removed; the
  entrance stays (translate and opacity, off under reduced motion).
- **Bubble**: `guideBubblePalette` (background `colors.parchment`, text `colors.inkDeep`, name `colors.bronze`, edge
  `colors.gold`, continue mark `colors.bronzeRim`); text and name at least 4.5:1 on the background (FR-050).
- **Tail**: two static triangles on the bubble's left edge at 50% of its height (gold behind, parchment in front),
  pointing at the creature (FR-049).
- **Actions row**: a fixed height per wait kind (`tap`: the continue mark's height; `button`: 2.75rem; `start`,
  `tab`: none), so the block never changes height when a line finishes typing.
- **Highlight** (Revision 2): the lit box, `border-radius: radius.lg`, no border, no glow, no animation; a static
  `backdrop-filter: brightness(1.25)` (plus `-webkit-backdrop-filter`) brightens it; 4 corner fillers from
  `holeCorners(lit, radius)` with a radial gradient in the dim colour, `pointer-events: none` (FR-051).
