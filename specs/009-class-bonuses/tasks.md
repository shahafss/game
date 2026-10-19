---

description: "Task list for feature 009: class set bonuses for own-class gear"
---

# Tasks: Class Set Bonuses for Own-Class Gear

**Input**: Design documents from `specs/009-class-bonuses/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/class-sets.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first). Each task writes or updates its tests first and sees them fail for the right reason, except tests marked *guarding* (they pin behaviour that is expected to hold at once; say so in the task report).

**Gates for every task**: `npm run lint && npm run build && npm test`. Tasks that touch `src/types`, `src/data` or `server/` also run `npm run verify:server` (the server gets the shared folders through `sync-shared`). Tasks that change a type used by tests also run `npm run typecheck:tests && npm run typecheck:cypress`. Run gates one after the other, never in parallel.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1, US2 in spec.md)

---

## Phase 1: Setup

- [X] T001 Run the baseline gates on branch `009-class-bonuses` before any change (`npm run lint && npm run build && npm test`, then `npm run verify:server`, then `npm run typecheck:tests && npm run typecheck:cypress`) and record the test counts in the task report; nothing to edit.

---

## Phase 2: Foundational (blocks all stories)

**Purpose**: the class of every item, the set rule, and the set bonus inside the one stat function, with every caller passing the hero.

- [X] T002 Item class in the catalog (research R2, contracts/class-sets.md "Item class"). Tests first in `tests/unit/data/itemsCatalog.spec.ts`: `WEAPON_TYPE_HERO` maps `sword → "warrior"`, `bow → "archer"`, `staff → "mage"` and has no entry for `none`; `HERO_GEAR_THEME` maps `warrior → "plate"`, `archer → "leather"`, `mage → "cloth"` and is the exact inverse of `GEAR_THEME_HERO`; `getItemClassHero(baseId)` for all 21 catalog entries returns the hero of the entry's theme or weapon type, and `undefined` for the six amulets/rings and for an unknown base id. Then add the three exports to `src/data/items.catalog.ts` (typed `Readonly<Partial<Record<WeaponType, string>>>`, `Readonly<Record<string, GearTheme>>`, `(baseId: string) => string | undefined`; frozen like `GEAR_THEME_HERO`). Also add a test in `tests/unit/systems/HeroWeaponSynergy.spec.ts` (*guarding*, research R4) that for each hero/weapon pair that `applyHeroWeaponSynergy` accepts (try all heroes × `sword`/`bow`/`staff`), `WEAPON_TYPE_HERO[weaponType] === heroId`. `src/game/systems/HeroWeaponSynergy.ts` MUST NOT change (FR-005).
- [X] T003 New pure module `src/data/classSet.rules.ts` (research R3, data-model.md "Class set"), tests first in `tests/unit/data/classSetRules.spec.ts`. Exports: `CLASS_SET_SLOTS = ["weapon","armor","helmet","gloves","boots"]`; `CLASS_SET_TIERS` = `[{ pieces: 5, bonus: 0.3 }, { pieces: 4, bonus: 0.2 }, { pieces: 2, bonus: 0.1 }]` (highest first); `countClassSetPieces(heroId, inventory, equipped): number` ("number of slots among weapon, armor, helmet, gloves, boots whose worn item's class is the hero (0–5)"; amulet and ring never count; equipped ids missing from the inventory are skipped); `classSetBonusFor(count): number` ("0–1 → 0; 2–3 → 0.1; 4 → 0.2; 5 → 0.3"); `nextClassSetTier(count)` ("the lowest tier with more pieces than the count, or none at 5"). Tests: every count 0–5 for each of the three heroes; the same five plate pieces count 5 for the Warrior and 0 for the Archer and the Mage; a worn amulet and ring never change the count; tier and next-tier tables for 0–5. The module imports only from `@/types` and `@/data` (Principle I).
**Checkpoint**: item classes and the set rule exist as pure shared logic; nothing uses them yet.

---

## Phase 3: User Story 1 - An own-class set makes a hero stronger (Priority: P1) 🎯 MVP

**Goal**: own-class sets raise stats everywhere stats count, identically on client and server (FR-002–FR-005, FR-007, SC-001–SC-003).

**Independent Test**: spec US1 "Independent Test".

- [X] T004 [US1] Apply the set bonus in the one stat function and wire every caller (research R1, R3; contracts/class-sets.md "Set count and tiers"). **Tests first, all failing before any source change** (Principle III):
  - `tests/unit/data/characterStatsRules.spec.ts`: `scaleItemStats(item)` without a bonus gives exactly today's numbers; `scaleItemStats(item, 0.1)` gives `round2(value × (1 + 0.1 × level) × 1.1)`; `computeCharacterStats` for the Warrior with a common +0 `dex_sword` and `plate_helm` gives hp and atk raised by 10% on those two pieces only (helm hp 30 → 33), with a worn cloth or leather item and an amulet unchanged; the five-piece plate set gives the contract's Warrior row (+30%, per-piece rounding); the same five pieces on the Mage give exactly the items' normal stats; one piece gives today's numbers.
  - `tests/unit/composables/useGameState.spec.ts`: the snapshot's `stats` (the run loadout sent on `cmd:sync-loadout`) include the set bonus for the **selected** hero.
  - `tests/unit/composables/useCharacterStats.spec.ts`: `stats` and the gear row of `breakdown` include it for the **shown** hero; switching the shown hero to one of another class drops it.
  - `server/test/runs.spec.ts`: starting a run with the Warrior wearing a common +0 `dex_sword` and `plate_helm` stores a loadout whose `stats` include the +10% (hp gets 33 from the helm, not 30); the same two items on the Mage give the unraised stats.

  Then the source: `StatsContext` gains a required `heroId: string`; `scaleItemStats(item: Item, bonus = 0)`; `computeCharacterStats` computes `classSetBonusFor(countClassSetPieces(...))` once and passes it to `scaleItemStats` only for worn items in `CLASS_SET_SLOTS` whose `getItemClassHero(baseId) === heroId`. Callers pass the hero: `src/composables/useCharacterStats.ts` (`game.shownHeroId.value` in `_combined`), `src/composables/useGameState.ts` `toSnapshot` (`state.selectedHeroId`), `server/src/runs/runs.service.ts` `snapshotLoadout` (`heroId`); existing test callers in the four spec files above pass the hero they already use, with no assertion changes. No other server source change is expected (research R6); if one is needed, stop and report. Gates: client gates, `npm run verify:server`, `npm run typecheck:tests && npm run typecheck:cypress`.
- [X] T005 [US1] Keep the 008 E2E valid (plan review C1): `cypress/e2e/gear-slots.cy.ts` equips Plate Helm, Sword of Dexterity and Plate Cuirass on the Warrior and expects each equip to move the panel by exactly the item's catalog stats, which the +10%/+20% set bonus now breaks. Replace Plate Helm with Leather Cap (`leather_cap`, hp 10, moveSpeed 10, attackSpeed 0.1) and Plate Cuirass with Cloth Robe (`cloth_robe`, hp 20, atk 4, critChance 0.08) (stats from specs/008-gear-slots/contracts/gear-catalog.md), so the Warrior wears only one own-class piece (the sword) and the test keeps its purpose; update the header comment and constant names, and state the reason in a comment (feature 009 adds own-class set bonuses; Constitution III). Filter counts (3 armor-like, 1 jewelry pair, 1 weapon) stay the same. Gate: `npm run typecheck:cypress`; the spec itself runs in T013.

**Checkpoint**: US1 complete; in-run stats equal the panel with sets, client and server.

---

## Phase 4: User Story 2 - The player can see the set and its progress (Priority: P2)

**Goal**: set line under the paper doll and match markers on the Character screen (FR-006, SC-004).

**Independent Test**: spec US2 "Independent Test".

- [X] T006 [P] [US2] Pure formatter `src/components/meta/classSetLine.ts` (research R5), tests first in `tests/unit/components/classSetLine.spec.ts`: `formatClassSetLine(heroId, count)` returns exactly the contract's texts ("<Theme> set N/5 · no bonus (2 pieces: +10%)" for 0–1, "<Theme> set N/5 · +10% (4 pieces: +20%)" for 2–3, "<Theme> set 4/5 · +20% (5 pieces: +30%)", "<Theme> set 5/5 · +30%"), with Theme "Plate"/"Leather"/"Cloth" from `HERO_GEAR_THEME`, and `undefined` for an unknown hero. Uses `classSetBonusFor` and `nextClassSetTier` for the numbers (no repeated constants).
- [X] T007 [US2] Add `useClassSetCount()` to `src/composables/useCharacterStats.ts`: a small composable returning a `computed` of `countClassSetPieces` for `game.shownHeroId` and that hero's equipped map. It MUST NOT call `useCharacterStats()` or `buildBreakdown` (plan review W2: no second copy of the three-call stats computation). Test first in `tests/unit/composables/useCharacterStats.spec.ts`. Principle V: counted once per state change, never in a render function.
- [X] T008 [P] [US2] `src/components/meta/ItemTile.tsx` gets a `classMatch` boolean prop (default `false`) that draws a small corner badge with `data-testid="class-match"` and `aria-label`/`title` "Matches <Hero name>", with the hero name derived inside the tile from `getItemClassHero(item.baseId)` and `getHeroConfig(...).name` (in a `computed`, no new prop). Tests first in `tests/unit/components/ItemTile.spec.ts`: badge present only when `classMatch` is true; existing tile tests unchanged. Emotion object styles, `rem` units, no animation.
- [X] T009 [US2] Character screen set line and markers (depends on T006–T008). New `src/components/meta/ClassSetLineRow.tsx` (`defineComponent`, named export `ClassSetLine`; not `ClassSetLine.tsx`, which would collide with `classSetLine.ts` on case-insensitive file systems) takes `heroId` and `count` as props and renders `formatClassSetLine(heroId, count)` with `data-testid="class-set-line"`; `src/components/meta/PaperDollView.tsx` calls `useClassSetCount()` once, passes `game.shownHeroId` and the count as props, and renders it directly under the slot/hero stage and passes `classMatch` to the `ItemTile` in `EquipSlotCard` and marks own-class rows in `SlotPickerModal` the same way (badge `data-testid="class-match"`), all for `game.shownHeroId`. Tests first in `tests/unit/components/PaperDollView.spec.ts`: the line text for the Warrior with 0, 2 and 5 own-class pieces; switching the shown hero changes the line; slot cards and picker rows of own-class items carry the marker, cloth/leather items and amulets/rings don't. Layout fits 390×844 without horizontal scrolling (text wraps).
- [X] T010 [US2] `src/components/meta/InventoryGrid.tsx` gets a `showClassMatch` boolean prop (default `false`); when true, tiles of items whose `getItemClassHero(baseId) === game.shownHeroId` get `classMatch`. `src/components/meta/CharacterView.tsx` passes `showClassMatch={true}`; `EnhancementView` doesn't (no marker there, contract "UI rules"). The per-item match is computed in a `computed` map, not in render. Tests first in `tests/unit/components/InventoryGrid.spec.ts` (marker only with the prop and only on own-class items) and `tests/unit/components/EnhancementView.spec.ts` (*guarding*: no `class-match` element).

**Checkpoint**: US2 complete.

---

## Phase 5: Polish & Cross-Cutting

- [X] T011 E2E `cypress/e2e/class-sets.cy.ts` (research R8), modelled on `cypress/e2e/gear-slots.cy.ts` (dev-tool grants, panel reading with `PANEL_HALF_STEP`): grant a common `dex_sword` and `plate_helm`; equip both on the Warrior; the set line reads "Plate set 2/5 · +10% (4 pieces: +20%)"; the panel's HP rose by 33 for the helm (within half a step) and both tiles show `class-match`; start a run and check the first `run:stats-changed` stats equal the panel (as gear-slots does); back in the lobby, show the Mage: the line reads "Cloth set 0/5 · no bonus (2 pieces: +10%)". Run locally under `perl -e 'alarm 120; exec @ARGV'`, at most 5 runs; `npm run typecheck:cypress`.
- [X] T012 [P] Update `docs/vision.md` §4.1: replace "Whether the extra benefit is a percentage bonus, an extra effect or a set bonus is decided in that feature's design" and "Class bonuses for a hero's own theme are the next feature" with the decided rule (set bonus over weapon + armor + helmet + gloves + boots: 2 pieces +10%, 4 pieces +20%, 5 pieces +30% on those pieces' stats; amulets and rings classless; hero–weapon synergies unchanged), and add a dated line to the §11 decision log.
- [X] T013 Final gates and quickstart: `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests && npm run typecheck:cypress`; run `cypress/e2e/gear-slots.cy.ts` and `cypress/e2e/class-sets.cy.ts` locally, one at a time under `perl -e 'alarm 120; exec @ARGV'` (at most 5 runs each); walk through quickstart.md's automated part and report test counts against T001.

---

## Dependencies & Execution Order

- T001 → T002 → T003 → T004 (T004 uses both; it changes a type every caller needs) → T005 (the E2E breaks once T004 lands).
- US2: T006 and T008 after T002/T003; T007 after T004; T009 after T006–T008; T010 after T008.
- Polish: T011 after T009–T010; T012 any time; T013 last.

## Batches for the implementer (run one at a time)

1. T001–T003 (foundation)
2. T004–T005 (US1)
3. T006–T010 (US2)
4. T011–T013 (polish)

## Parallel examples

- After T003: T006 (formatter) can be written alongside US1.
- In US2: T006 (formatter) and T008 (tile badge) are independent.

## Implementation Strategy

MVP = Phases 1–3: the bonus works and is consistent everywhere; the display (US2) follows. Nothing is stored, so each batch ships safely on its own.

---

## Phase 6: Phase D feedback (2026-10-19)

**Purpose**: the user's manual test: the set line's "+10% (4 pieces: +20%)" was unclear and too long. The line now shows only "<Theme> Set N/5 ⓘ" and a tap opens a "Gear stats bonus" tier chart (spec Clarifications "Phase D feedback", FR-006, contracts/class-sets.md "UI rules"). The ★ match marker stays.

**Batches**: T014–T015 together (one batch: they share `PaperDollView.spec.ts`), then T016–T017.

- [X] T014 [US2] Formatters in `src/components/meta/classSetLine.ts`, tests first in `tests/unit/components/classSetLine.spec.ts`: `formatClassSetLine(heroId, count)` returns "<Theme> Set N/5" (no bonus text; the ⓘ is drawn by the component) for every count 0–5 and `undefined` for an unknown hero; new `formatClassSetTiers(count)` returns the rows lowest first `[{ text: "2 pieces: +10%", current }, { text: "4 pieces: +20%", current }, { text: "5 pieces: +30%", current }]` built from `CLASS_SET_TIERS`, with `current` true only on the highest reached tier (none for 0–1). Also update the existing line-text assertions in `tests/unit/components/PaperDollView.spec.ts` (around lines 302–332) to the new texts, reading only the line label (not the ⓘ or an open tooltip), and the doc comment in `classSetLine.ts`. If `nextClassSetTier` is no longer used anywhere, keep it (shared rule, tested) and say so in the report.
- [X] T015 [US2] `src/components/meta/ClassSetLineRow.tsx`: the line becomes a `<button type="button">` (`data-testid="class-set-line"`, `aria-expanded`) showing the line text and an "ⓘ" mark; a tap toggles a small tooltip under it (`data-testid="class-set-tooltip"`, title "Gear stats bonus", rows `data-testid="class-set-tier"` with `data-current="true"` on the reached tier, highlighted with the gold token). A second tap on the line closes it; a `mousedown` or `touchstart` anywhere outside the component root (button and tooltip count as inside, so a tap on the line toggles exactly once) closes it, following `InventoryGrid.tsx`'s outside-tap pattern (document listeners removed in `onUnmounted`, CLAUDE.md cleanup rule); a change of the `heroId` prop closes it. Update the component's doc comment. Emotion object styles, `rem`/tokens, touch target at least 44 px tall, no animation, fits 390×844 (Principle V). Tests first in `tests/unit/components/PaperDollView.spec.ts` (or a new `ClassSetLineRow.spec.ts`): line text for the Warrior with 0, 2 and 5 pieces; closed by default; tap opens the chart with the right highlighted row (0 → none, 3 → 2-piece row, 4 → 4-piece row, 5 → 5-piece row); tap again and an outside `mousedown`/`touchstart` close it (fire the same events in the test); switching the shown hero closes it and changes the line.
- [X] T016 Update `cypress/e2e/class-sets.cy.ts` to the new texts: line "Plate Set 0/5", "1/5", "2/5"; tap the line at 2/5 and check the tooltip highlights "2 pieces: +10%" (and only that row); the Mage line reads "Cloth Set 0/5". While here, fix the open review Warnings in that spec: expect exactly 2 markers inside the paper doll (the two worn slot cards) and exactly 2 inside `[data-component="inventory-tiles"]` (the grid lists equipped items too), instead of "at least 2"; and assert 0 `class-match` on the page while the Mage is shown. Update the header comment's old line texts. `npm run typecheck:cypress`.
- [X] T017 Gates and E2E: `npm run lint && npm run build && npm test`, then `npm run typecheck:tests && npm run typecheck:cypress` (one after another); run `cypress/e2e/class-sets.cy.ts` and `cypress/e2e/gear-slots.cy.ts` locally, one at a time under `perl -e 'alarm 120; exec @ARGV'` (at most 5 runs each), with the server built in `server/dist` and `RATE_LIMIT_PROFILE=test`. No `src/data`/server change is expected; if one happens, also run `npm run verify:server`.

---

## Phase 7: Phase D fixes (2026-10-19)

**Purpose**: the user's second manual test and the review Warnings left open. No scope change. One batch: T018–T020.

- [X] T018 `nextClassSetTier(count)` in `src/data/classSet.rules.ts` must not depend on the order of `CLASS_SET_TIERS`: return the tier with the smallest `pieces` greater than `count` (undefined at 5). Test first in `tests/unit/data/classSetRules.spec.ts`: the same results as today, plus a test that the answer doesn't change when the tiers are given in another order (if needed, extract a pure helper that takes the tier list and test it with a reversed list; keep the exported signature). Gates include `npm run verify:server` (src/data changes).
- [X] T019 Principle V: no per-render work for the class match. In `src/components/meta/ItemTile.tsx` the badge label ("Matches <Hero>") is computed in a `computed` inside `ItemTile` from `props.item.baseId` and passed to the badge, instead of being looked up on every render of `ClassMatchBadge`. In `src/components/meta/PaperDollView.tsx` the slot-card match (`matchesShownHero`) and the picker-row match (`matchesHero` in `SlotPickerModal`) come from `computed` sets/maps keyed by item id (or slot), and the picker's inline badge gets its label from a `computed` map too. Behaviour and markup unchanged: existing tests keep passing without assertion changes (they are *guarding*); add no new test unless a helper is extracted.
- [X] T020 Set line width (user report): the `ClassSetLine` root in `src/components/meta/ClassSetLineRow.tsx` spans the whole row, so a tap beside the text counts as "inside" and does not close the tooltip. Make the root and the button only as wide as their content (e.g. `alignSelf: "center"` / `width: "fit-content"` / `margin: "0 auto"`), centred as today, with the tooltip absolutely positioned under the button so it doesn't widen the root; the touch target stays at least 44 px tall; fits 390×844. The bug is CSS width, which jsdom can't show, so the test that must fail first is E2E: in `cypress/e2e/class-sets.cy.ts`, with the tooltip open, click the element that holds the set line at its left edge (`.click("left")` on the line's container in PaperDollView, i.e. beside the button) and expect the tooltip to close; run it once before the fix to see it fail, then after. Also add a *guarding* unit test in `tests/unit/components/ClassSetLineRow.spec.ts`: an outside `mousedown`/`touchstart` on the parent element closes it. Run `class-sets.cy.ts` and `gear-slots.cy.ts` locally as before (server from `server/dist` with `RATE_LIMIT_PROFILE=test`, each under `perl -e 'alarm 120; exec @ARGV'`, at most 5 runs each).
- [X] T021 Set line tooltip width (review suggestion, user asked to fix): since T020 made the `ClassSetLine` root `fit-content`, the tooltip at `left: 50%` gets only about half the root's width and shrinks to its `minWidth`. In `tooltipStyle` in `src/components/meta/ClassSetLineRow.tsx` add `width: "max-content"`, keeping the existing `minWidth` and `maxWidth: calc(100vw - 2rem)`, so it sizes to its content and still fits 390×844. CSS only; existing tests are *guarding*. Gates: `npm run lint && npm run build && npm test`.
