---

description: "Task list for feature 008: helmet, gloves and boots slots and themed gear"
---

# Tasks: Helmet, Gloves and Boots Slots and Themed Gear

**Input**: Design documents from `specs/008-gear-slots/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/gear-catalog.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first). Each task writes or updates its tests first and sees them fail for the right reason, except tests marked *guarding* (they cover behaviour that is already slot-generic and are expected to pass at once; say so in the task report).

**Gates for every task**: `npm run lint && npm run build && npm test`. Tasks that touch `src/types`, `src/data` or `server/` also run `npm run verify:server` (the server gets the shared folders through `sync-shared`). Run client and server gates one after the other, never in parallel.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1–US5 in spec.md)

---

## Phase 1: Setup

- [X] T001 Run the baseline gates on branch `008-gear-slots` before any change (`npm run lint && npm run build && npm test`, then `npm run verify:server`, then `npm run typecheck:tests && npm run typecheck:cypress`) and record the test counts in the task report; nothing to edit.

---

## Phase 2: Foundational (blocks all stories)

**Purpose**: the seven slots, the theme type and the 21-item catalog in the shared rules, with the game and server compiling and tests green.

**Gate note**: once T003 widens `EquipSlot`, `npm run build` fails at `PaperDollView.tsx` (`Record<EquipSlot, string>`) until T006. T003–T005 are therefore checked with their own tests (`npx vitest run` on the files they touch), and the full gates for this batch run at the end of T006 and T007. Don't pull T006 work into T003.

- [X] T002 Write `tests/unit/data/itemsCatalog.spec.ts` (new, failing first) for the catalog in contracts/gear-catalog.md: `EQUIP_SLOTS` equals `["weapon","armor","helmet","gloves","boots","amulet","ring"]` in that order; `ITEM_CATALOG` has exactly 21 entries in the contract's order (key order matters, research R5); exactly three entries per slot; `theme` "required when slot is armor, helmet, gloves or boots; absent otherwise"; each armor-like slot has one plate, one leather and one cloth entry; `weaponType` present exactly on weapons (unchanged rule); the six existing entries (`dex_sword`, `dex_bow`, `dex_staff`, `dex_vest`, `dex_amulet`, `dex_ring`) keep their id, display name, slot and base stats, and `dex_vest.theme === "leather"`; `GEAR_THEME_HERO` maps `plate → "warrior"`, `leather → "archer"`, `cloth → "mage"` and every value is a hero id in `HERO_CONFIGS`; budget points per research R4 (yardstick defined inside the test file only: 1 point = 1 atk = 10 hp = 1 def = 5 moveSpeed = 0.05 attackSpeed = 0.02 critChance = 0.1 critDmg = 10 pickupRadius) are weapon 17, armor 10, amulet 6, ring 7, helmet/gloves/boots 5 each, within ±0.5.
- [X] T003 Extend the shared types in `src/types/item.ts`: `EquipSlot = "weapon" | "armor" | "helmet" | "gloves" | "boots" | "amulet" | "ring"`; `EQUIP_SLOTS` with the same seven values in that order; new `GearTheme = "plate" | "leather" | "cloth"`; optional `theme?: GearTheme` on `ItemBase` with a doc comment ("Required for armor, helmet, gloves and boots; absent otherwise. Catalog only: never stored on an Item"). `Item` keeps its shape (data-model.md).
- [X] T004 Fill `src/data/items.catalog.ts` with the 21 entries of contracts/gear-catalog.md, in the contract's order (the six existing entries first and unchanged except `dex_vest` gains `theme: "leather"`; then the 15 new entries with the exact ids, display names, slots, themes and base stats of the contract). Add and export `GEAR_THEME_HERO: Readonly<Record<GearTheme, string>>` (`plate: "warrior"`, `leather: "archer"`, `cloth: "mage"`). T002 must pass.
- [X] T005 Update `tests/unit/data/lootRules.spec.ts` for the 21-key catalog (research R5): the seeded expectations that name a base change because the key count changed; update them with a comment stating that reason (Constitution III; do not weaken the assertions or the draw-order checks), replace the 6-base uniformity test with one over all 21 keys, and add the SC-003 test: at least 10,000 seeded `rollGearDrop` rolls, the share of each slot is within 1 percentage point of 1/7. `src/data/loot.rules.ts` itself does not change.
- [X] T006 Make the client compile and render the new slots in the shared tile: in `src/components/meta/ItemTile.tsx` add `SlotIcon` shapes for `helmet`, `gloves` and `boots` (inline SVG like the existing ones), test first in `tests/unit/components/ItemTile.spec.ts` (new: a tile for an item of each new slot without a per-item icon renders that slot's icon, and an item with an entry in `ITEM_ICONS` still renders its own icon); in `src/components/meta/PaperDollView.tsx` extend the `SLOT_LABELS` record of `SlotPickerModal` to all seven slots (Weapon, Armor, Helmet, Gloves, Boots, Amulet, Ring). Fix any other compile error the wider `EquipSlot` causes in `src/`, `tests/` or `cypress/` without changing behaviour, and list each such file in the task report. Known: `tests/unit/api/apiTypes.spec.ts:110` asserts the `unequip` slot type is the four old slots; widen it to the seven slots with a comment giving the reason (feature 008 widens the slot list, Constitution III). Gate for T006 adds `npm run typecheck:tests && npm run typecheck:cypress` (the build and Vitest don't type-check `tests/` or `cypress/`).
- [X] T007 Server side of the foundation: run `npm run verify:server` with the new shared folders. Fix any server compile error the wider `EquipSlot` causes (none expected: research R1, R2), and add a guarding test in `server/test/playerActions.spec.ts` that `unequip` with slot `"helmet"` on an empty slot is accepted as today's no-op behaviour for empty slots, while slot `"shield"` is still refused with `400 INVALID_ACTION` "Unknown slot.".

**Checkpoint**: the 21-item catalog is live on both sides; all gates green.

---

## Phase 3: User Story 1 - Heroes wear helmet, gloves and boots (Priority: P1) 🎯 MVP

**Goal**: any hero equips any helmet, gloves and boots; stats count in the panel and in runs.

**Independent Test**: grant a helmet, gloves and boots, equip them on one hero, compare the stats panel with in-run stats; another hero's new slots are empty.

- [X] T008 [US1] Server tests in `server/test/playerActions.spec.ts` (guarding; the equip rules are slot-generic): granting `plate_helm`, `leather_gloves` and `cloth_sandals` through the dev grant creates items with slots `helmet`, `gloves`, `boots`; equip each on the Warrior → `heroEquipment.warrior` has all three; equipping the same helmet on the Mage moves it (Warrior's helmet slot empty); equipping other gloves replaces the old ones (old ones unequipped); unequip boots empties the slot; equips write no ledger rows (FR-003). In `server/test/runs.spec.ts`: a run started with all seven slots filled has a loadout with all seven item ids (FR-005).
- [X] T009 [P] [US1] Guarding rule tests: in `tests/unit/data/equipmentRules.spec.ts` one `applyEquip`/`applyUnequip` case per new slot (helmet, gloves, boots); in `tests/unit/data/characterStatsRules.spec.ts` a hero with all seven slots filled (one item per slot, mixed rarity and level) gets exactly base + hero + level + scaled gear + passive stats (SC-002).
- [X] T010 [US1] Paper doll with seven slots (FR-009, research R7), test first in `tests/unit/components/PaperDollView.spec.ts`: seven slot cards with labels; left column Weapon, Amulet, Gloves; right column Armor, Ring, Boots; Helmet centred above the hero portrait in the middle column; no locked cards (no 🔒 badge); tapping the Helmet card opens the slot picker titled "Select Helmet" listing only helmets; equipping from it calls the equip action. Implement in `src/components/meta/PaperDollView.tsx`: real `gloves`/`boots` entries in `LEFT_SLOTS`/`RIGHT_SLOTS`, a helmet `EquipSlotCard` above `heroFrameStyle` in the centre column, delete `LockedSlotDef`, `LOCKED_LEFT`, `LOCKED_RIGHT`, `LockedSlotCard` and their now-unused styles (Principle VI); keep the "jewelry = amulet or ring → no glow" check. The layout must fit 390×844 without horizontal scrolling (Emotion object styles, `rem`).
- [X] T011 [US1] Hero look in runs (research R7): the head layer follows the helmet slot and the boots layer follows the boots slot; amulet, ring and gloves drive no layer; glow stays armor-only. Extract the slot → item lookup that `updateAppearance` does into a small pure helper in a new Phaser-free file `src/game/entities/playerAppearance.ts` (for example `resolveAppearanceItems(snapshot)` returning `{ weapon, armor, head, boots }`), used by `updateAppearance` in `src/game/entities/Player.ts`, test it first in `tests/unit/game/playerAppearance.spec.ts` (new: helmet → head, boots → boots, amulet/ring alone → no head/boots), and update the doc comments that describe the old amulet/ring placeholders. No per-frame work (Principle V).

**Checkpoint**: US1 works end to end with dev-granted items.

---

## Phase 4: User Story 2 - The new items drop from runs (Priority: P1)

**Goal**: new items drop and are claimed like existing gear.

**Independent Test**: a claimed drop of a new base lands in the inventory with its slot; it is locked while the run is active.

- [X] T012 [US2] Server tests in `server/test/runClaims.spec.ts`: find (by trying claim indexes against the run's `run.seed` with the shared `createRng`/`deriveSeed`/`rollGearDrop`, as the existing tests in this file do) a gear-drop claim whose roll is a helmet, gloves or boots base; claiming it grants an item whose `slot` and `baseStats` come from the catalog entry, recorded in the ledger with reason `run_loot` (FR-006); while the run is active, equipping that item is refused with the existing `ITEM_IN_RUN` error and it is listed in `activeRunRef.lockedItemIds` (FR-008). Guarding if the code is already generic.
- [X] T013 [P] [US2] Client test in `tests/unit/systems/GearDropSystem.spec.ts`: the item of a drop comes from `createRng(deriveSeed(runSeed, "gear:" + index))`, not from the injected drop-chance stream; using the spec's existing `TEST_RUN_SEED` and `expectedRoll(label)` helpers, find a drop index whose roll is a helmet, gloves or boots base, spawn that drop and assert the item's `slot` and `baseStats` match its catalog entry; no code change expected in `src/game/systems/GearDropSystem.ts` (guarding).

---

## Phase 5: User Story 3 - Upgrade and dismantle the new items (Priority: P2)

**Goal**: new items upgrade (+0..+10) and dismantle on equal terms (SC-004).

**Independent Test**: gloves and a vest of the same rarity and level cost and refund the same.

- [X] T014 [US3] Server tests (guarding): in `server/test/playerActions.spec.ts` (`upgradeItem` describe; `server/test/upgrade.spec.ts` covers guest-to-email account upgrades, not items) upgrading `leather_gloves` and `dex_vest` of the same rarity and level charges the same gold/diamonds and uses the same success chance (FR-007); in `server/test/playerActions.spec.ts` dismantling `plate_greaves` refunds exactly `computeDismantleRefund` for its rarity and level, recorded in the ledger; a worn helmet that is upgraded shows the new level in the returned state.
- [X] T015 [US3] DEV "+ All gear" button (research R8), test first in `tests/unit/components/EnhancementView.spec.ts`: in DEV the button exists and one press calls `devTools.grant` once with `items` holding one entry per `ITEM_CATALOG` key (21, each with a rarity from `RARITIES`); the existing "+ Item" button still grants one random item. Implement in `src/components/meta/EnhancementView.tsx` inside the existing `import.meta.env.DEV` block. Check that the Enhancement inventory lists items of the new slots (FR-011; extend the existing view test with one helmet).

---

## Phase 6: User Story 4 - Choose between plate, leather and cloth (Priority: P2)

**Goal**: armor-like items show their theme; stats are the same for every hero.

**Independent Test**: plate, leather and cloth helmets show their theme lines; amulets and rings show none; the vest shows "Leather · Archer gear".

- [X] T016 [US4] Theme line (FR-014, contract "UI rules"), test first in `tests/unit/components/ItemCard.spec.ts` and `tests/unit/components/ItemTooltip.spec.ts` (new): an armor-like item shows "<Theme> · <Hero> gear" using the theme capitalised and the hero's `name` from `getHeroConfig(GEAR_THEME_HERO[theme])` (for example "Plate · Warrior gear", and "Leather · Archer gear" for `dex_vest`); a weapon, amulet or ring shows no theme line. Implement in `src/components/meta/ItemCard.tsx` and `src/components/meta/ItemTooltip.tsx`, computing the line in a `computed` from `getItemBase(item.baseId)?.theme` (no work in the render function, Principle V). In `tests/unit/data/characterStatsRules.spec.ts` add a guarding case: the same cloth helmet gives the Warrior and the Mage the same gear contribution.

---

## Phase 7: User Story 5 - Find the new items in the inventory (Priority: P3)

**Goal**: filters cover all slots.

**Independent Test**: "Armor" lists armor, helmets, gloves, boots; "Jewelry" lists amulets and rings; "All" lists everything.

- [X] T017 [US5] Filter mapping (FR-010), test first in `tests/unit/composables/useInventory.spec.ts` (new): with one item of every slot, filter `armor` returns exactly armor, helmet, gloves and boots; `jewelry` returns amulet and ring; `weapon` returns weapons; `all` returns all seven; `itemsForSlot("gloves")` returns only gloves. Implement in `src/composables/useInventory.ts` `slotMatchesFilter`. The filter buttons in `src/components/meta/InventoryGrid.tsx` do not change.

---

## Phase 8: Polish & Cross-Cutting

- [X] T018 E2E `cypress/e2e/gear-slots.cy.ts` (new) against the real server, with the helpers in `cypress/support/server.ts` (`POST /dev/player/grant`): grant `plate_helm`, `leather_gloves` and `cloth_sandals` (common, +0), open Character, equip each through its slot card, check the stats panel values include their stats, start a run and check the in-run stats match (SC-002; use the existing way other specs read in-run stats, for example `hero-leveling.cy.ts`), and check the "Armor" filter lists the three items. Update `cypress/support/storage.ts` `GEAR_TEMPLATES` only if the spec needs it. Run it with `perl -e 'alarm 120; exec @ARGV' npx cypress run --spec cypress/e2e/gear-slots.cy.ts` against a server started with `RATE_LIMIT_PROFILE=test` (at most 5 runs), plus `run-loot.cy.ts` and `hero-leveling.cy.ts` once each as regression.
- [X] T019 [P] Docs: update `docs/vision.md` §3 (gear now 7 slots, 21 items) and §4.1 (helmet, gloves and boots shipped in 008; armor-like gear comes in plate/Warrior, leather/Archer, cloth/Mage; amulets and rings are classless; class bonuses are next). No other doc mentions the slot count (checked: README.md, ARCHITECTURE.md, CLAUDE.md).
- [X] T020 Final verification: client gate, `npm run verify:server`, `npm run typecheck:tests`, `npm run typecheck:cypress`, and the E2E specs from T018, run one after the other; record test counts against T001. List the quickstart manual scenarios (quickstart.md 1–9) for the user to check, noting which ones automated tests already cover.

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2** first. Phase 2 blocks every story (types and catalog).
- **US1 (Phase 3)** after Phase 2. **US2, US3, US4, US5** depend only on Phase 2 and can follow in any order; T010 and T016 both touch only their own components.
- **Polish** after the stories it checks (T018 needs US1 and US5; T019 any time after Phase 2).
- Within Phase 2: T002 → T003 → T004 → T005; T006 after T003; T007 after T004.

### Parallel opportunities

- T009 alongside T008 or T010 (different files).
- T013 alongside T012.
- T019 alongside anything after Phase 2.
- Batches still run one at a time (coordinator rule; the machine times out under parallel gates).

### Suggested implementer batches

1. T001–T007 (foundation)
2. T008–T011 (US1)
3. T012–T015 (US2 + US3)
4. T016–T017 (US4 + US5)
5. T018–T020 (polish)

## Implementation Strategy

- **MVP**: Phase 2 + US1. Heroes can wear all seven slots with dev-granted items, and stats count in runs.
- **Then**: drops (US2) and upgrade/dismantle parity (US3), which are mostly guarding tests because the server code is slot-generic. After that, themes and filters (US4, US5), then E2E and docs.
- The balance numbers (contracts/gear-catalog.md) are approved at the Phase B gate before T004 writes them into the catalog.

---

## Phase 9: Convergence

- [X] T021 Make the slot picker fully tappable above the bottom tab bar per FR-009, US1/AC1 (partial): `src/components/meta/NavigationShell.tsx` `viewportStyle` (`position: relative`, `zIndex: 1`) creates a stacking context, so `PaperDollView`'s fixed `SlotPickerModal` backdrop (`zIndex.modal`) paints below the tab bar (`zIndex.overlay`) and its lower 3.75rem can't be tapped at 390×844. Fix it for the slot picker only, by rendering `SlotPickerModal` through Vue's `<Teleport to="body">` in `src/components/meta/PaperDollView.tsx` (don't change `NavigationShell`'s z-index: other overlays are a separate ticket). Test first in `tests/unit/components/PaperDollView.spec.ts` (the open picker is mounted under `document.body`, not inside the component root; adjust the existing picker tests to find it there, e.g. with `attachTo` and `document.body` queries). Remove `{ force: true }` from `cypress/e2e/gear-slots.cy.ts` so the E2E guards the fix, and run that spec (`perl -e 'alarm 120; exec @ARGV' npx cypress run --spec cypress/e2e/gear-slots.cy.ts`, server from server/dist with `RATE_LIMIT_PROFILE=test`, at most 5 runs).
- [X] T022 Check run stats against the panel with all seven slots filled per SC-002 (partial): in `cypress/e2e/gear-slots.cy.ts` also grant and equip a weapon (`dex_sword`), armor (`plate_cuirass`), amulet (`vitality_amulet`) and ring (`might_ring`), so the run-start check compares all eight stats with seven slots filled. After T024, the expected values equal the panel exactly: remove the ×1.2 attack-speed factor and its comment.
- [X] T023 Show the catalog display name and the item's icon in slot picker rows per US5/AC2 (partial): in `src/components/meta/PaperDollView.tsx` `SlotPickerModal`, replace `item.baseId.replace(/_/g, " ")` with `getItemBase(item.baseId)?.displayName ?? item.baseId` and the generic ⚙ with the item's icon (reuse `ItemTile` or the same `ITEM_ICONS`/`SlotIcon` lookup), test first in `tests/unit/components/PaperDollView.spec.ts`. Update the row lookup in `cypress/e2e/gear-slots.cy.ts` (it searches the underscore-free base id) to the display name.

---

## Phase 10: Synergy change (user decision 2026-10-19)

- [X] T024 Change the Warrior + sword synergy from +20% attack speed to +30% sword hit radius per FR-015, research R10: in `src/game/systems/HeroWeaponSynergy.ts` the warrior/sword entry multiplies `stats.range` by 1.3 (140 → 182 px with the base sword config) and no longer touches `player.attackSpeed`; since no entry changes a player stat any more, drop the `player` parameter from the table and from `applyHeroWeaponSynergy` and update its caller in `src/game/systems/BasicAttackSystem.ts`; update the doc comment's tuning list. Check that the sword strategy uses `range` for both reaching targets and the sweep's hit radius (and its visual, if it draws one), so the bigger radius really hits farther. Test first in a new `tests/unit/systems/HeroWeaponSynergy.spec.ts` (warrior + sword → range 182 and attack speed unchanged; archer + bow → +1 pierce; mage + staff → +1 count; no match → null and stats unchanged), and extend `tests/unit/systems/BasicAttackSystem.spec.ts` if it covers the synergy. Then finish T022 (remove the ×1.2 from the E2E) and run `cypress/e2e/gear-slots.cy.ts` (at most 5 runs).
