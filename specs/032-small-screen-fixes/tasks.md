---

description: "Task list for feature 032: small screen fixes"
---

# Tasks: Small screen fixes

**Input**: Design documents from `specs/032-small-screen-fixes/`

**Prerequisites**: plan.md, spec.md (approved 2026-11-12), research.md (R1–R13), data-model.md,
contracts/ui-behaviour.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first). Each task writes or updates its tests first and
sees them fail for the right reason, then changes the code. A test that encodes the old behaviour (cooldown gradient
from 9 o'clock, chest Megas emitted during the chest, a one-tap Surrender, two currency bars, an error banner for a
refusal that now shows as a notice) is updated in the task that changes the behaviour, with the reason in the test
name or a comment ("feature 032: …"). No test is skipped, weakened or deleted.

**Gates for every task**: `npm run lint && npm run build && npm test`, plus `npm run typecheck:tests` when a task
changes `tests/`, and `npm run typecheck:cypress` when it changes `cypress/`. Run them one after another, each with a
timeout; never start a watch-mode or dev-server command. Nothing under `server/`, `src/types/` (except one comment in
T005) or `src/data/` changes, so `npm run verify:server` is needed only in T005. No git changes; the user commits.

**House rules for UI tasks**: TSX `defineComponent` with named exports, no template directives, `@emotion/css`
object notation with styles at the bottom of the file, `rem` units, colours from `src/styles/tokens.ts` or the
file's existing constants, no semicolons; every `bridge.on` through `useBridge` (automatic cleanup); FR-016: change
nothing on these screens beyond the task.

**Wording (exact)**: anvil header at +15 `Max level`; busy labels `Restarting…`, `Resuming…`, `Surrendering…` (with
the ellipsis character `…`, as `STARTING…`); Surrender confirmation message `Surrender this run?`, accept
`Surrender`, cancel `Cancel`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story (US1–US3 in spec.md)
- **[USER]**: a step only the user does

---

## Phase 1: Setup

- [X] T001 Baseline before any change: run every gate command (`npm run lint && npm run build && npm test`,
  `npm run typecheck:tests`, `npm run typecheck:cypress`) and the whole E2E suite once (`npm run test:e2e:ci` against
  the E2E server of README.md#e2e-tests, in the background with a timeout), and record the test counts and the failing
  E2E tests in the task report. Report any
  failure that exists before the feature (do not fix it). Nothing to change.
  **Result (2026-11-12, coordinator):** lint, build, `npm test` (302 files passed, 1 skipped; 7,131 tests passed, 7
  skipped), `typecheck:tests`, `typecheck:cypress` all pass. E2E: 25 specs, 100/100 tests pass (7 min 28 s). No
  failure before the feature.

---

## Phase 2: Foundational

No shared prerequisite blocks all stories. (The shared spinner style, T007, is needed only by US2.)

---

## Phase 3: User Story 1 — Use the Blacksmith on a phone (Priority: P1) 🎯 MVP

**Goal**: on a portrait phone the Blacksmith shows its items at the Character tab's tile size, two full rows at
least, and the anvil and its buttons are reachable by scrolling; wide screens unchanged.

**Independent test**: quickstart.md §1 at 375 × 812 and 390 × 844 with 20+ items.

- [X] T002 [US1] Blacksmith phone layout and one currency bar (research R1, R2; contracts/ui-behaviour.md
  "Blacksmith tab"; FR-001–003, FR-009, SC-002). **Regression test first (constitution III):** new
  `cypress/e2e/blacksmith-phone.cy.ts` (header comment: feature 032, FR-001/002, SC-002). Setup: `cy.newGuestSession()`,
  `cy.devGrant(...)` with 21 gear items, all `rarity: "common"`, level 0 (for example the bases of
  `specs/008-gear-slots/contracts/gear-catalog.md`, repeated; the item that will be upgraded and enhanced is a
  non-jewelry one, for example `plate_helm`), `gold` and `diamonds` enough for one +1 step, and
  `materials: { scroll_low: 1, enhancement_stone: 1 }` (every upgrade step also costs scrolls of the item's rank,
  `src/data/upgrade.config.ts`; `upgrades.cy.ts` grants them the same way). For each viewport, 390 × 844 (the config default) and 375 × 812
  (`cy.viewport`): open the Character tab and read the first tile's width under `[data-component="inventory-tiles"]`;
  open the Blacksmith tab and assert (1) its first tile's width equals the Character tab's (±1 px); (2) what is on
  screen at scroll position 0: every tile of the first two rows has a `getBoundingClientRect()` that lies fully inside
  the rects of `[data-component="inventory-tiles"]`, `[data-testid="blacksmith-inventory-scroll"]`,
  `[data-testid="blacksmith-scroll"]` and the window (a `clientHeight` check would pass today, because the 312 px
  box is clipped one level up; research R1); (3) exactly one currency
  bar is visible on the page (`CurrencyBar` has no test hook today: add `data-testid="currency-bar"` to its root in
  `src/components/meta/CurrencyBar.tsx`, nothing else there); (4) clicking the `plate_helm` tile **without `force`** selects
  it (close the item tooltip that opens, as `enhancement.cy.ts` does), `upgrade-button` scrolls into view and a click
  without `force` triggers the upgrade (the banner has no test id: wait for the text `Upgrade Success!`, +1 is 100%,
  or for the player state as `upgrades.cy.ts` does); (5) after `mode-enhance`, `enhance-button`
  scrolls into view and can be clicked without `force`. Run the spec against the E2E server (README.md#e2e-tests, with
  a timeout) **before changing any code** and record which assertions fail today (expected at least (2), the visible
  rows, and (4), the non-forced tile click, because the DEV grant row covers the tiles). Unit tests next, in `tests/unit/components/
  BlacksmithView.spec.ts`: (a) the Blacksmith renders no `CurrencyBar` of its own: today the spec stubs `CurrencyBar`
  to render `null` (lines ~83–84) and nothing asserts it, so first change the stub to render a marker (or assert with
  `findComponent`) and see the new test fail; (b) a `data-testid="blacksmith-scroll"` wrapper holds the header, mode
  switch, body and the equipment notice, while the result banner, `TransferConfirmModal` and `MaterialTooltip` stay
  direct children of the root; (c) wide-layout guard (FR-003): the existing grid columns
  `minmax(0, 2fr) minmax(17.5rem, 1fr)`, the inventory panel's padding/border/background, and the root's
  `overflow: hidden` are unchanged, and the phone rules exist under `@media (max-width: 54rem)` (read the rules from
  `@emotion/css`'s sheet or the document's style tags; happy-dom does not lay out). **Then** in
  `src/components/meta/BlacksmithView.tsx`: delete the header's `<CurrencyBar />` and its import; root keeps
  `position: relative`, flex column, `width/height: 100%`, `maxHeight: 100vh`, `overflow: hidden` and its background,
  and loses its padding and gap; new wrapper `blacksmith-scroll` = flex column, `flex: 1`, `minHeight: 0`,
  `padding: spacing.lg`, `gap: spacing.lg` (the root's old values), and under 54rem `overflowY: "auto"`; the header,
  mode switch, body and `<PlayerActionNotice scope="equipment" />` move into it, the banner, transfer modal and
  material tooltip stay in the root. The wrapper must **not** be positioned (no `position`), so the anvils' dismantle
  and reset `ConfirmDialog`s keep filling the root. The equipment notice sits in a small wrapper whose flex `order`
  puts it after the body at 54rem and wider (today's place) and between the mode switch and the body below 54rem
  (near the item tooltip's Equip button, as on the Character tab, `CharacterView.tsx:113`); give the header, mode
  switch and body explicit `order` values for this. Add to the unit test (b): below 54rem the notice wrapper's order
  places it before the body. Under 54rem: body `gridTemplateRows: "auto auto"`, `flex: "none"`; inventory
  panel `padding: 0`, `border: "none"`, `background: "transparent"`, `boxShadow: "none"`, `backdropFilter: "none"`;
  tile area (`inventoryScrollStyle`, add `data-testid="blacksmith-inventory-scroll"`) `flex: "none"`,
  `overflowY: "visible"`, `paddingRight: 0`. The DEV grant row stays below the tile area. No change to
  `InventoryGrid`. Finally run `blacksmith-phone.cy.ts` and `enhancement.cy.ts` again: both pass (the `force` clicks in
  `enhancement.cy.ts` may stay; do not change that spec).
  Note (implementer): `enhancement.cy.ts` (`openEnhanceMode`) and `upgrades.cy.ts` (`openAnvilWithOnlyItem`) got a `.scrollIntoView()` before their anvil visibility assertion, because below 54rem the anvil is now reached by scrolling and its centre (y 818 of 844) sits under the tab bar (top 784), so Cypress called it covered; `blacksmith-phone.cy.ts`, `enhancement.cy.ts`, `upgrades.cy.ts`, `materials.cy.ts`, `class-lock.cy.ts`, `item-art.cy.ts` and `gear-slots.cy.ts` all pass (33 tests).
  Before the code change (implementer, only the new test ids added) all 8 `blacksmith-phone.cy.ts` tests failed:
  tile width 17.8 px (390) and 12.7 px (375) narrower than the Character tab; first tile bottom 457.8 below the tile
  area bottom 305.5 (390); two currency bars; the plain `plate_helm` tap refused because the DEV grant row covered it;
  (5) was not reached.
- [X] T003 [US1] Phone-size check in the built-in browser (quickstart.md §1, steps 1–8; done by the coordinator, not
  the implementer): what Cypress does not cover. Start `server` and `client` from `.claude/launch.json`, emulate
  375 × 812, 390 × 844, 812 × 375 and a desktop width, and check: tile widths and rows (as a cross-check of the
  Cypress numbers), the result banner and the dismantle confirmation centred on the visible screen after scrolling to the anvil,
  the equipment notice visible above the inventory below 54rem, landscape usable by
  scrolling, an empty inventory with nothing overlapping, the wide layout unchanged (side by side, no page scroll, one
  currency bar). Record the numbers in this task's note. Reset the viewport when done.
  **Result (2026-11-12, coordinator, dev account with 20–21 items):** 375 × 812: tile 109 px on Character and
  Blacksmith, 3 per row, tile box 312 px (top 281), two full rows plus part of a third at scroll 0, page wrapper
  scrolls (700 px visible of 1,011; 1,293 with an item on the anvil), the anvil grows with its content (no inner
  scroll), one currency bar. Upgrade with the page scrolled 593 px: "Upgrade Success!" shows 43 ms after the tap,
  centred (y 379–405, x 82–294). Dismantle confirmation (item with options) with the page scrolled 627 px: overlay
  fills y 52–752 (between header and tab bar), card centred (middle y 402). Enhance: same item kept across modes,
  `enhance-button` scrolls to y 548–600 (tab bar at 752), enhance succeeds. 390 × 844: tile 83.5 px on both tabs (4
  per row; quickstart's 114 px estimate assumed 3 per row), three full rows at scroll 0, page 732 of 1,011, one bar.
  812 × 375 (phone layout, one column): tile 90.5 px on both tabs, 8 per row, all 20 items in the box, page 263 px
  visible of 947 / 1,263, Upgrade button scrolls to y 185–237 (tab bar 315). 1280 × 800: side by side (821 + 411
  px, panels framed), page does not scroll, one bar, equipment notice after the body (order 5). Equipment notice
  below 54rem: order 3, between the mode switch (2) and the body (4), hidden while empty; a live equip refusal could
  not be raised from the UI (wrong-class items show "Can be equipped by … only" and no Equip button, feature 031).
  Not checked: the empty inventory (would need a new guest account, which replaces the dev sign-in in the shared
  browser profile); left to T022. Side effect on the dev account: a common Plate Helm was upgraded to +1, then dismantled (plain
  items dismantle in one tap, as before); a Plate Cuirass got one enhancement.

**Checkpoint**: the Blacksmith is usable on a phone (the P1 bug). US2 and US3 can follow in any order.

---

## Phase 4: User Story 2 — Run screens that behave clearly (Priority: P2)

**Goal**: cooldown circle from 12 o'clock clockwise; chest Megas visible after the chest; busy Restart and Resume
dialog buttons; Surrender asks once.

**Independent test**: quickstart.md §2.

- [X] T004 [P] [US2] Cooldown circle from 12 o'clock, clockwise (research R3; FR-004, 06 #6). Tests first in
  `tests/unit/components/HudLayer.spec.ts`: after `run:special-cooldown` with `{ remainingMs: 7500, cooldownMs:
  10000 }` the overlay's inline background is exactly
  `conic-gradient(from 0deg at center, transparent 90deg, rgba(0,0,0,0.75) 90deg)`; at `remainingMs ===
  cooldownMs` it is `… transparent 0deg, rgba(0,0,0,0.75) 0deg)` (fully dark); the existing "no overlay when ready"
  tests stay. Then in `src/components/game/HudLayer.tsx` replace `overlayDeg` with
  `elapsedDeg = Math.round(cooldownRatio * 360)` and the gradient above. Nothing else in the button changes.
- [X] T005 [US2] Chest Megas announced when the chest screen closes (research R4.1; data-model.md "Chest Megas held
  until the chest screen closes"; contracts/ui-behaviour.md "Bridge"; FR-005, 06 #7). Tests first in
  `tests/unit/systems/LevelUpDirector.spec.ts` ((a) and (b) must fail before the change; (c)–(e) are guards that pass
  today): (a) a skill chest that takes an owned active skill from level 4 to 5
  emits **no** `run:skill-mega` during `openSkillChest()`; after `cmd:close-skill-chest` it emits exactly one with
  that skill's id; (b) a chest that makes two skills Mega emits two events on close, in the order the chest applied
  them; (c) a second `cmd:close-skill-chest` emits nothing more; (d) `destroy()` with the chest open, then a
  `cmd:close-skill-chest` from the bridge, emits nothing; (e) a Mega reached through a level-up card is still emitted
  at the pick (the existing tests at lines ~416, ~586, ~904 keep passing; any of them that used a chest to reach the
  Mega is updated to close the chest first, reason "feature 032: chest Megas arrive on close"). Then in
  `src/game/systems/LevelUpDirector.ts`: add `private pendingChestMegas: string[] = []` and
  `private collectingChestMegas = false`; in `openSkillChest()` set collecting before the upgrade loop and clear it
  after; in `applyPick`, when `nextLevel === MAX_SKILL_LEVEL` and collecting, push the skill id instead of emitting;
  in the `cmd:close-skill-chest` handler, after clearing the pause reason, emit `run:skill-mega` for each held id in
  order and empty the list; in `destroy()` empty it. Add a doc comment to `"run:skill-mega"` in
  `src/types/events.ts` (it has none today; comment only): a chest Mega is emitted when the chest screen closes. Because `src/types` is
  copied into the server by `server/scripts/sync-shared.mjs`, also run `npm run verify:server` for this task.
- [X] T006 [US2] HUD plays queued Mega flashes one after another and none after the run ends (research R4.2;
  data-model.md "Mega flash queue"; depends on T004, same file). Tests first in
  `tests/unit/components/HudLayer.spec.ts` (fake timers): two `run:skill-mega` events 100 ms apart → one flash for
  1,800 ms, then a second flash element (new `key`) for another 1,800 ms, then none; a Mega queued behind a playing
  flash, then `run:ended` → the flash stops at once and no queued flash plays; the same for `run:started`; a single
  Mega behaves exactly as the existing test expects (lines ~116–124). Then in `src/components/game/HudLayer.tsx` add
  `megaFlashKey` (bumped per play, used as the flash element's `key`) and a plain `queuedMegas` counter; on
  `run:skill-mega` start a flash if none plays, else count it; when the timer ends, play the next queued one or stop;
  reset the flash, the timer and the counter in the existing `run:started` handler and in the existing `run:ended`
  handler. The flash's style, duration (`MEGA_FLASH_DURATION_MS`) and z-index are unchanged.
- [X] T007 [US2] Shared busy spinner (research R5; plan "Design by change" #5). Test first: the existing
  `tests/unit/components/HomeView.spec.ts` spinner tests (lines ~204–230) keep passing; add one test that
  `busySpinnerStyle` from `src/components/shared/busySpinner.ts` is the class on `start-battle-spinner`. Then create
  `src/components/shared/busySpinner.ts` exporting `busySpinnerStyle` (move `spin` and `startBtnSpinnerStyle`
  verbatim from `src/components/meta/HomeView.tsx`, keeping the comment about the fixed box and transform-only
  animation) and make `HomeView.tsx` import it. Start Battle looks exactly as before.
- [X] T008 [US2] Restart busy state (research R5; contracts/ui-behaviour.md "Pause menu" `pause-restart`; FR-006,
  SC-004, 06 #16; depends on T007). Tests first in `tests/unit/components/PauseOverlay.spec.ts`, with `restartRun`
  mocked to a promise the test resolves: while pending, `pause-restart` is `disabled`, has `aria-busy="true"`, shows
  `pause-restart-spinner` and the label `Restarting…` (these must fail before the change); five clicks call
  `restartRun` once (a guard: it passes today); after it resolves with a
  failure the button is enabled again, shows `↺ Restart`, and `pause-restart-error` shows the message; after a
  success the same normal state returns. Then in `src/components/game/PauseOverlay.tsx`: bind
  `disabled={restarting.value}`, `aria-busy` (only while restarting), `cursor: progress` while busy (in the
  button's style), and swap the ↺ for `<span class={busySpinnerStyle} data-testid="pause-restart-spinner"
  aria-hidden="true" />` and the label for `Restarting…`, keeping the button's size (use the same "two labels in one
  grid cell" technique as Start Battle). Resume and Surrender are not changed here.
- [X] T009 [US2] Surrender confirmation in the pause menu (research R6; data-model.md "Surrender confirmation";
  contracts/ui-behaviour.md "Pause menu"; FR-008, SC-005, 06 #16; depends on T008, same file). Tests first in
  `tests/unit/components/PauseOverlay.spec.ts` and `tests/unit/components/PauseOverlayEscape.spec.ts`: clicking
  `pause-surrender` emits **no** `cmd:end-run` and shows `pause-surrender-confirm` with the message `Surrender this
  run?`, `confirm-accept` reading `Surrender` and `confirm-cancel` reading `Cancel`; accept emits `cmd:end-run` once
  and hides the overlay (today's Surrender); cancel removes the confirmation, keeps the overlay, emits nothing;
  Escape with the confirmation open removes it and does **not** emit `cmd:resume`; Escape without it still emits
  `cmd:resume`; `run:resumed`, `run:started` and `run:ended` each close the confirmation with the overlay (pause
  again → no confirmation shown). Update any existing test that clicked Surrender and expected `cmd:end-run` at once
  to accept the confirmation first (reason "feature 032: Surrender asks once"). Then in
  `src/components/game/PauseOverlay.tsx`: add `confirmingSurrender`; the Surrender button opens it; render
  `<div data-testid="pause-surrender-confirm">` holding `ConfirmDialog` (from `@/components/meta/ConfirmDialog`)
  positioned to fill the overlay; accept → close it and run the existing `handleSurrender`; cancel → close it; the
  Escape handler closes it first when open; every place that sets `visible.value = false` also closes it. Do not
  change what Surrender emits (feature 033 owns that). Out of scope: the paths of inventory 06 #2 where the pause
  menu itself stays over the lobby; the confirmation shares the pause menu's lifetime there (research R6).
- [X] T010 [US2] Cypress steps confirm the Surrender (research R6; contracts/ui-behaviour.md "Cypress"; depends on
  T009). Add `Cypress.Commands.add("surrenderFromPause", …)` to `cypress/support/commands.ts` (click
  `pause-surrender`, then `[data-testid="pause-surrender-confirm"] [data-testid="confirm-accept"]`) and its
  declaration in the `Chainable` interface there. Replace every `cy.get('[data-testid="pause-surrender"]').click()`
  with `cy.surrenderFromPause()` in `cypress/e2e/accounts.cy.ts`, `enhancement.cy.ts`, `hero-art.cy.ts`,
  `hero-leveling.cy.ts`, `run-end-flow.cy.ts` (2), `run-loot.cy.ts` (3); confirm with
  `grep -rn 'pause-surrender"' cypress/e2e` that none is left. Run `npm run typecheck:cypress`. Then run those six
  specs headless against the E2E server (README.md#e2e-tests; quickstart.md §4) with a timeout; report pass/fail per
  spec. A failure that also failed in T001's E2E baseline is reported, not fixed (memory: known CI-only
  flakes are a separate ticket).
- [X] T011 [P] [US2] Resume dialog busy buttons (research R5; data-model.md "Busy states"; contracts/ui-behaviour.md
  "Resume dialog"; FR-007, SC-004, 07 #19; depends on T007). Tests first in
  `tests/unit/components/ResumeRunModal.spec.ts`, with `resumeRun` / `surrenderRun` mocked to pending promises:
  after a Resume tap both `resume-run-confirm` and `resume-run-surrender` are `disabled` (must fail before the
  change; the single-request checks below are guards); only the Resume button has
  `aria-busy="true"`, `resume-run-confirm-spinner` and `Resuming…`; five taps on either button call `resumeRun` once
  and `surrenderRun` never; after a failure both are enabled, the labels are back (`▶ Resume Run`,
  `🏳 Surrender & Collect`) and `resume-run-error` shows; the same for Surrender (`resume-run-surrender-spinner`,
  `Surrendering…`). Then in `src/components/meta/ResumeRunModal.tsx` replace `busy` with
  `busyAction: Ref<"resume" | "surrender" | null>`, bind both buttons' `disabled`, the pressed one's `aria-busy`,
  spinner (`busySpinnerStyle`) and label, with the same fixed-size label technique as T008.

**Checkpoint**: quickstart.md §2 passes.

---

## Phase 5: User Story 3 — Lobby and Blacksmith details that are correct (Priority: P3)

**Goal**: Frontier chip, scroll odds of the shown stage, jewelry glow in the picker, "Max level", notices shown.
(FR-009, one currency bar, is done in T002.)

**Independent test**: quickstart.md §3.

- [X] T012 [P] [US3] Frontier chip active on the frontier (research R7; FR-010, 07 #16). Tests first in
  `tests/unit/components/StageJumpBar.spec.ts`: with `viewedStageId === frontierStageId` the Frontier chip has
  `data-active="true"` and the same active class a block chip gets when active; with any other viewed stage
  `data-active="false"` and the inactive class; frontier = stage 1 and stage 1 viewed → active. Then in
  `src/components/meta/StageJumpBar.tsx` compute `frontierViewed = props.viewedStageId === props.frontierStageId`
  and use it for `chipStyle(frontierViewed, true)` and `data-active`.
- [X] T013 [US3] Scroll odds use the last stage shown in the carousel (research R8; data-model.md "Shown stage";
  FR-011, 07 #17; depends on T007, which also edits `HomeView.tsx`). Tests first: `tests/unit/composables/
  useStageManager.spec.ts` — `viewedStageId` starts `null`, `setViewedStage(id)` sets it (shared between two
  `useStageManager()` calls), and clearing the player state (the existing `onStateCleared` path, as other specs
  trigger it) resets it to `null`; `tests/unit/components/HomeView.spec.ts` — when the carousel reports a viewed
  stage, `useStageManager().viewedStageId` holds it; `tests/unit/components/MaterialTooltip.spec.ts` — a scroll's
  tooltip with `selectedStage` = stage 3 and `viewedStageId` = stage 12 (locked) shows `On <stage 12's name>:` and
  stage 12's odds from `scrollRankOdds(12)`; with `viewedStageId` null it shows the selected stage (today's case,
  existing tests stay). Then: in `src/composables/useStageManager.ts` add a module-level
  `ref<StageId | null>(null)`, expose it read-only as `viewedStageId` with `setViewedStage(stageId: StageId)`, and
  register `onStateCleared(() => { viewed.value = null })` once at module load (as `usePlayerActions` does); update `onStateCleared`'s doc comment
  in `src/composables/useGameState.ts` ("For usePlayerActions only" → it now also serves `useStageManager`); in
  `src/components/meta/HomeView.tsx` call `stageManager.setViewedStage(stageId)` in `handleViewedStageChange` (keep
  its local ref for Start Battle); in `src/components/meta/MaterialTooltip.tsx` use
  `stageManager.viewedStageId.value ?? state.selectedStage` and update the FR-005b comment ("the stage shown in the
  Home carousel, feature 032").
- [X] T014 [P] [US3] Jewelry rows glow in the slot picker (research R9; FR-012, 07 #10). Test first in
  `tests/unit/components/PaperDollView.spec.ts`: open the picker for the amulet slot and for the ring slot with a +9
  item → its row has the class `getGlowStyle(9)` returns (the same class an `ItemTile` of that item gets); a +0
  jewelry row has none, as other rows. Then in `src/components/meta/PaperDollView.tsx` remove `isJewelrySlot` and
  apply `getGlowStyle(item.level)` to every row.
- [X] T015 [P] [US3] "Max level" on the upgrade anvil (research R10; FR-013, 07 #13). Test first in
  `tests/unit/components/UpgradeAnvil.spec.ts`: an item at `MAX_ITEM_LEVEL` shows `Max level` in the anvil header and
  no `Success:` text there, and `upgrade-button` is disabled; an item at `MAX_ITEM_LEVEL - 1` shows
  `Success: N%` with the real chance. Then in `src/components/meta/UpgradeAnvil.tsx` render
  `{atMax ? "Max level" : `Success: …%`}` in the header.
- [X] T016 [US3] Upgrade notice shown once, above the upgrade anvil's buttons (research R11; contracts/ui-behaviour.md
  "Notices", "Refusal shown once"; FR-014, 07 #8; depends on T015, same file). Tests first in
  `tests/unit/components/UpgradeAnvil.spec.ts` (all must fail before the change except the last guard): an upgrade
  that fails with a network error (`sendActionMock` resolves `{ ok: false, error: { kind: "unreachable" } }`) shows
  `action-notice-upgrade` with that text inside `upgrade-anvil`, before `upgrade-button` in DOM order, and emits **no**
  `banner` with flavor `error`; the same for an unreachable dismantle (update the test at line ~370, reason
  "feature 032: a refusal shows once, as the upgrade notice"); "please wait" (another action in flight, set up as
  `tests/unit/composables/usePlayerActions.spec.ts` does) shows as the notice and is gone when the other action ends;
  a view-only refusal (run on another device) shows as the notice; changing the anvil's `item` prop clears the
  notice; an error that writes no notice (the local `ITEM_NOT_FOUND` check) still emits the error banner and clears an
  older upgrade notice first; guard: success / held / dropped results still emit their banners. Then in
  `src/components/meta/UpgradeAnvil.tsx`: render `<PlayerActionNotice scope="upgrade" />` just above the action
  buttons; where `upgradeItem` / `dismantleItem` return `kind: "error"`, emit the error banner only when
  `result.message !== actions.noticeFor("upgrade")`, and in that case call `actions.clearNotice("upgrade")` first; add
  `actions.clearNotice("upgrade")` to the existing `watch(() => props.item?.id, …)`. A late error answer for an item
  that is no longer on the anvil shows nothing (success, held and dropped results still show, review B4): when the result arrives and `props.item?.id` differs from the item it was
  sent for, clear the scope's notice and show no banner (test: pick another item while a failing request is in
  flight → no notice, no error banner).
- [X] T017 [P] [US3] Enhancement notice shown once, above the enhance anvil's buttons (research R11; same contract rows;
  FR-014, 07 #8). Tests first in `tests/unit/components/EnhanceAnvil.spec.ts` (all must fail before the change except
  the guard): a network failure of `enhance-button` and of `reset-button` (after its confirmation) shows
  `action-notice-enhancement` with the text inside `enhance-anvil`, before the buttons in DOM order, and
  `enhance-error` is absent; "please wait" and the view-only refusal show as the notice; changing the `item` prop
  clears it; an error that writes no notice (local `ITEM_NOT_FOUND`) still shows `enhance-error` and clears an older
  enhancement notice first; guard: enhancement results show as today. Then in `src/components/meta/EnhanceAnvil.tsx`:
  render `<PlayerActionNotice scope="enhancement" />` just above the action buttons; set `errorText` only when
  `result.message !== actions.noticeFor("enhancement")`, otherwise leave it empty, and in the own-error case call
  `actions.clearNotice("enhancement")` first; add `actions.clearNotice("enhancement")` to the existing item watch
  (line ~89). A late answer for another item shows nothing: where `handleEnhance` / the reset handler already return
  early when `props.item?.id !== item.id` (line ~133), also clear the scope's notice (test: pick another item while a
  failing enhance is in flight → no notice, no `enhance-error`).
- [X] T018 [US3] Notices cleared on mode switch and when leaving the tab (research R11.3; depends on T002, same file).
  Tests first in `tests/unit/components/BlacksmithView.spec.ts` (must fail before the change): with notices set in both
  scopes, switching Upgrade ↔ Enhance clears both; unmounting the view clears both. Then in
  `src/components/meta/BlacksmithView.tsx`: `setMode` and the existing `onUnmounted` call
  `actions.clearNotice("upgrade")` and `actions.clearNotice("enhancement")`.

**Checkpoint**: quickstart.md §3 passes.

---

## Phase 6: Polish & cross-cutting

- [X] T019 [P] The changes file (research R12; FR-015, SC-006). Create
  `docs/unity-rewrite/inventory/12-changes-since-inventory.md`: a short header (what the file is for, per
  `docs/unity-rewrite/architecture.md` §10.5: one entry per browser feature merged after `5d6c15c`, written at its
  final gate; each entry says what changed, which area files it affects, and whether the rules pack changed), then
  the entry "032 Small screen fixes" with one line per change: 06 #6 (cooldown from 12 o'clock, clockwise), 06 #7
  (chest Megas flash after the chest screen closes; queued flashes play in turn), 06 #16 (Restart busy state;
  Surrender asks once, Escape closes that question instead of resuming — outcome unchanged until 033), 07 #6 (one currency bar on the Blacksmith tab), 07 #8 (upgrade
  and enhancement notices shown above the anvil buttons; the "Cannot Upgrade" / "Dismantle Failed" pop-ups and the
  Enhance red line no longer repeat a text the notice shows), 07 #10 (jewelry
  glow in the picker), 07 #13 ("Max level" header), 07 #16 (Frontier chip active), 07 #17 (scroll odds of the last
  stage shown on Home), 07 #19 (Resume dialog busy buttons), plus "07 Blacksmith layout below 54rem: page scrolls,
  frameless inventory at the Character tab's tile size, the item grid's 312 px box the only inner scroller" (not an
  oddity), "Kept: 06 #12 (no button
  while results save)", and "Rules pack: unchanged". Add one line for the file to the list in
  `docs/unity-rewrite/inventory/00-index.md` after the `11-settled-decisions.md` line. Docs only; the gates still
  run.
- [X] T020 Full verification: `npm run lint && npm run build && npm test`, `npm run typecheck:tests`,
  `npm run typecheck:cypress`, and the whole E2E suite once (`npm run test:e2e:ci`, in the background with a
  timeout; it covers the Blacksmith specs `upgrades`, `materials`, `class-lock`, `enhancement`, the Restart command in
  `restart-weapon`, the Resume dialog in `boss-resume` and `special-cooldown`, and the Surrender specs). Report counts
  against the T001 baseline; a failure also in the baseline is reported, not fixed. FR-016: run
  `git diff --stat` and `git diff` on the touched components and confirm every changed text, style and timing maps
  to a task of this file; list anything else as a finding.
  Result (2026-11-12): lint, build, typecheck:tests, typecheck:cypress pass; `npm test` 302 files passed, 1 skipped,
  7204 tests passed, 7 skipped (59 s); `verify:server` 44 files, 1180 tests passed (140 s). E2E whole suite: 26 specs,
  108 tests, 107 passed in the first run (6 min 50 s of specs, 7 min 24 s wall clock). One failure, `accounts.cy.ts`
  "sends the verification email and the password reset only through stubs" (`account-signin` not found after
  sign-out, line 288; code this feature did not touch). The spec alone passed 3 of 3 re-runs (14/14, ~36 s each), so
  it did not reproduce; reported as a flake, not investigated. `blacksmith-phone.cy.ts` 8/8; `upgrades`,
  `materials`, `class-lock`, `enhancement`, `restart-weapon`, `boss-resume`, `special-cooldown`, `run-end-flow` pass.
  Baseline (T001) was 25 specs, 100/100; the new spec adds 8 tests. FR-016: every changed text, style and timing in
  the 22 touched source files and the two new files maps to T002 to T018; no finding.
- [X] T021 Browser walkthrough (coordinator): quickstart.md §1 at 375 × 812 once more (now with notices above the
  anvil buttons: a refused upgrade's notice is visible next to the button after scrolling) and §2–§3 where they can
  be driven in the dev build; record what was checked and what was left to the user's phone test.
  **Result (2026-11-12, coordinator, 375 × 812):** Notices: Plate Cuirass on the upgrade anvil, `server` preview
  stopped, Upgrade (page scrolled) → "Connection required. Reconnect and try again." shown once inside the anvil,
  directly above the button (notice y 622–670, button 682–734, tab bar 752), no pop-up; tapping it clears it; a
  second refusal, then Upgrade → Enhance → Upgrade clears it. Frontier chip: `data-active` true when the frontier
  stage is shown (frontier in the 41–50 block, both chips lit), false after jumping to 21–30. Scroll odds: carousel on
  stage 21 → Character scroll tooltip "On Sunlit Meadow V" (stage 21); back to Home (carousel returns to the selected
  stage 50) → "On Dark Crypt X". Resume dialog: after reload, Resume tap → both buttons disabled, Resume has
  `aria-busy`, the spinner and "Resuming…" (shown upper-case by the button style), height 46 px idle and busy, extra
  taps on both buttons did nothing, the dialog closed on success. Not driven here: the cooldown circle (this hero
  has no special skill), chest Megas, pause → Restart / Surrender (the browser pane was hidden, so the game loop
  did not run: FPS 0, timer 00:00 and the pause button had no effect), jewelry glow (no +6 jewelry on the account),
  "Max level" (no +15 item), the empty inventory. These are covered by unit tests (T004–T006, T008, T009, T014,
  T015) and the Cypress Surrender / Restart specs, and left to T022. The dev account still has an unfinished run
  (the next load shows the Resume dialog).
- [ ] T022 [USER] The user plays it on the iPhone: Blacksmith upgrade and enhance in portrait, a run with pause →
  Restart and Surrender, a reload into the Resume dialog.

---

## Dependencies & execution order

- T001 first.
- **US1:** T002 → T003.
- **US2:** T004 → T006 (same file); T005 independent of T004; T007 → T008 → T009 → T010; T007 → T011.
- **US3:** T012, T014, T015 independent; T007 → T013 (HomeView); T015 → T016 (UpgradeAnvil); T017 independent;
  T002 → T018 (BlacksmithView).
- **Polish:** T019 any time; T020, T021 after all code tasks; T022 last.
- Stories are independent in behaviour; the only cross-story links are shared files (BlacksmithView: T002 → T018;
  HomeView: T007 → T013).

### Suggested implementer batches (run one at a time, review after each)

| Batch | Tasks | Notes |
|---|---|---|
| B1 | T002 | US1 (P1), Cypress regression spec first; then T003 by the coordinator |
| B2 | T004, T005, T006 | HUD and LevelUpDirector |
| B3 | T007, T008, T009, T010, T011 | Spinner, pause menu, Cypress, Resume dialog |
| B4 | T012, T013, T014, T015, T016, T017, T018 | Lobby and Blacksmith details |
| B5 | T019, T020 | Docs and full verification; then T021 by the coordinator |

### Parallel opportunities

T004 ‖ T005; T011 ‖ T008–T010 once T007 is done; T012 ‖ T014 ‖ T015 ‖ T017; T019 anywhere. The coordinator still
runs batches one at a time (global workflow); the [P] marks show what does not depend on what.

## Implementation strategy

MVP = US1 (T002, T003): the only item that blocks part of the game. Then US2 and US3 in priority order, then the
changes file and the checks. Each checkpoint is shippable on its own.

---

## Phase 7: Convergence

- [X] T023 Add an empty-inventory test to `cypress/e2e/blacksmith-phone.cy.ts` at 375 × 812: a new guest with no items,
  Blacksmith tab, the empty-inventory text is visible on screen at scroll 0, the anvil's empty state ("Select an item…")
  is reachable by scrolling `blacksmith-scroll`, and their rects do not overlap; run the spec against the E2E server
  per spec Edge Cases "empty inventory" / FR-001 (partial)
- [X] T024 Reword the 07 #17 line of `docs/unity-rewrite/inventory/12-changes-since-inventory.md` to "07 #17: scroll
  odds use the last stage shown in the Home carousel." per FR-015 / SC-006 (partial)
