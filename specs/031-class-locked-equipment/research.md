# Research: Class-Locked Equipment (feature 031)

All facts below were checked in the code on 2026-11-09 (branch `031-class-locked-equipment`, cut
from `dev` after feature 030).

## R1 — Where the class of an item comes from (FR-001)

- **Decision**: Keep `getItemClassHero(baseId)` in `src/data/items.catalog.ts` as the only source
  of an item's class. It reads `WEAPON_TYPE_HERO` (sword → warrior, bow → archer, staff → mage;
  `none` has no entry) for weapons and `GEAR_THEME_HERO` (plate → warrior, leather → archer,
  cloth → mage) for armor-like slots; amulets, rings and unknown bases return `undefined`.
  `HERO_GEAR_THEME` (the inverse) stays: `combatBalance.rules.ts` builds each hero's class gear
  with it.
- **Rationale**: the mapping already exists, is tested (`itemsCatalog.spec.ts`) and is shared
  with the server through `sync-shared`. The class is derived, never stored per item.
- **Alternatives**: a `classHero` field per base (duplicates the theme/weapon type; rejected).

## R2 — One shared equip-eligibility rule (FR-002)

- **Decision**: add `canHeroEquip(heroId: string, baseId: string): boolean` to
  `src/data/equipment.rules.ts`: `true` when `getItemClassHero(baseId)` is `undefined` or equals
  `heroId`. The server (`ActionsService.equip`) and the client (`usePlayerActions.equip`,
  `useEquipWithTransfer.requestEquip`, the slot picker filter, the tooltip line) all call it.
  `equipment.rules.ts` gains one value import (`@/data/items.catalog`), which stays inside the
  pure shared layer.
- **Rationale**: one function, one test table (every hero × every catalog base), and the server
  gets it through `server/scripts/sync-shared.mjs` (copies `src/types` and `src/data` into the
  gitignored `server/src/shared`; nothing to edit by hand on the server side).
- **Alternatives**: a check inside `applyEquip` (would need the inventory and make the pure move
  rule throw; rejected); a server-only check (FR-002 needs the same rule on both sides).

## R3 — Server refusal (FR-003)

- **Decision**: new `ApiErrorCode` `ITEM_WRONG_CLASS`, HTTP 409 like the other equipment
  refusals (`ITEM_IN_RUN`). `ActionsService.equip` checks, in order: unknown hero
  (`INVALID_ACTION`), item not owned (`ITEM_NOT_FOUND`), item in an active run (`ITEM_IN_RUN`),
  then `canHeroEquip(heroId, target.baseId)` → `ITEM_WRONG_CLASS`. The check throws through
  `apiError` before `writeEquipment`, inside the action transaction, so nothing is written or
  recorded (equip writes no ledger row anyway). Unequip gets no check (FR-007).
- The two exhaustive code maps get the new key: `src/api/http.ts` (client known codes) and
  `server/src/common/api-error.filter.ts` (server known codes); `server/test/sharedTypes.spec.ts`
  asserts the code is part of `ApiErrorCode`. No `details` payload: the client already knows the
  item and derives its class (R4).
- **Rationale**: matches the existing pattern (`ITEM_IN_RUN`); ordering keeps "not yours" and
  "in a run" answers stable for existing tests (the spec allows either message when both apply).
- **Alternatives**: 400 `INVALID_ACTION` (not a dedicated code; FR-003 rejects it); `details`
  with the class hero (unneeded: the class is derivable from the item on the client).

## R4 — Client mirror, message and rollback (FR-002, FR-004)

- **Decision**:
  - `src/data/playerMessages.ts`: `ITEM_WRONG_CLASS: "This hero can't wear that item."` as the
    generic text, plus a pure helper `wrongClassMessage(classHeroName: string)` →
    `"Only the <Hero> can wear this."` (e.g. "Only the Archer can wear this.").
  - `usePlayerActions.equip`: after the existing locked-item check, if
    `!canHeroEquip(heroId, item.baseId)` it refuses locally (kind `refused`, code
    `ITEM_WRONG_CLASS`, the class message), sets the `equipment` notice, and sends nothing and
    changes nothing (same shape as `refuseLockedItem`).
  - If the server still answers `ITEM_WRONG_CLASS` (a hand-made or old-client request reaching
    this code path), `runAction` rolls back the optimistic equip as for every refusal; the
    equip call passes a per-code message override (a new optional `RunOptions` field, e.g.
    `refusalMessages: { ITEM_WRONG_CLASS: wrongClassMessage(name) }`) so the notice names the
    class there too.
  - `useEquipWithTransfer.requestEquip`: a wrong-class item is refused (through
    `actions.equip`, which refuses locally) **before** the transfer prompt, like a locked item,
    so the player never confirms a transfer that would be refused.
  - The hero name comes from `getHeroConfig(classHeroId)?.name` (`src/data/heroes.config.ts`:
    "Warrior", "Mage", "Archer").
- **Rationale**: same notice area and rollback path as other equipment refusals (SC-003); the
  mirror uses the shared rule, so it is not a lobby-only check (FR-002).
- **Alternatives**: no local mirror (the player would see the optimistic change flash and roll
  back; worse feel, rejected).

## R5 — Inventory tooltip: class-lock line in place of Equip (FR-005, FR-006)

- **Decision**: `InventoryGrid` (used by `CharacterView` and `BlacksmithView`) computes, for the
  active tooltip item, `classLockLine = isEquipped(item) ? undefined : getClassLockLine(item.baseId, shownHeroId)`
  and passes it to `ItemTooltip` as a new prop (e.g. `equipBlockedText`). When `showEquipAction`
  is on and the prop is set, the tooltip renders the line
  `"Can be equipped by <Hero> only"` (`data-testid="item-class-lock"`) in warning red instead of
  the Equip button. The red is the tooltip's existing "worse" red (`#d94040`, already used for
  worse stats on the same dark background; `colors.danger` `#a01b1b` is too dark there).
  `getClassLockLine(baseId, heroId)` lives next to `getGearThemeLine` in
  `src/components/meta/gearThemeLine.ts` and returns `undefined` when `canHeroEquip` is true.
- An item the shown hero already wears (a legacy wrong-class item) keeps its "✓ Unequip" button
  (FR-007, FR-008). Blacksmith upgrade/enhance actions are untouched (they live on the anvil,
  not the tooltip).
- The tooltip opens on tap (existing behaviour), so the line is readable without hover (FR-006).
- `ItemCard`'s own `showEquipAction` button is not used by any screen today (checked: no caller
  passes it), so it needs no change; the plan does not remove it (out of scope).
- **Alternatives**: disabled Equip button with a tooltip reason (needs hover; rejected by spec).

## R6 — Slot picker filter and empty state (FR-005, US2 AS1/AS3/AS4)

- **Decision**: in `PaperDollView`, the list passed to `SlotPickerModal` becomes the slot's
  items for which `canHeroEquip(shownHeroId, item.baseId)` is true, plus the item worn in that
  slot (even if wrong-class), computed in a `computed`/helper (not in the render function).
  `SlotPickerModal` gets a second count (how many items exist for the slot before filtering) or
  a flag, and shows:
  - no items for the slot at all → existing "No <slot> items in inventory.";
  - items exist but none fit → new text `"No <plural> this hero can wear."` (`helmets`,
    `weapons`, `armor`, `gloves`, `boots`, `amulets`, `rings`;
    `data-testid="picker-empty-class"`).
  Amulet and ring pickers are never filtered (jewelry has no class).
- The filter is a pure helper (`pickerItemsFor(items, heroId, equippedId)` in
  `src/data/equipment.rules.ts` or next to the component) so it is unit-tested without mounting.
- **Alternatives**: show other-class items greyed out (rejected in clarify: hidden).

## R7 — Weapon class line (FR-005a)

- **Decision**: `getGearThemeLine(baseId)` returns, for a weapon with a class,
  `"<Weapon type> · <Hero> weapon"` ("Sword · Warrior weapon", "Staff · Mage weapon",
  "Bow · Archer weapon"); armor-like items keep `"<Theme> · <Hero> gear"`; amulets, rings,
  weaponType `none` and unknown bases return `undefined`. `ItemTooltip` and `ItemCard` already
  render it under `data-testid="item-theme"`, so no component change is needed for the line.
- **Alternatives**: a separate weapon helper (two call sites would need both; rejected).

## R8 — Removing the class set bonus and the ★ marker (FR-010)

- **Decision**: delete `src/data/classSet.rules.ts`, `src/components/meta/classSetLine.ts`,
  `src/components/meta/ClassSetLineRow.tsx` and their specs
  (`classSetRules.spec.ts`, `classSetLine.spec.ts`, `ClassSetLineRow.spec.ts`), plus
  `cypress/e2e/class-sets.cy.ts` (replaced by the class-lock E2E, R11).
- `CLASS_SET_SLOTS` is still needed by two unrelated rules (`ENHANCEABLE_SLOTS` in
  `itemOptions.config.ts`, the aura in `heroAura.rules.ts`). It moves to
  `src/data/items.catalog.ts` as `CLASS_SLOTS` ("the slots whose bases belong to a hero class:
  weapon, armor, helmet, gloves, boots"), and both import it from there; their behaviour and
  tests stay the same (`itemOptionsConfig.spec.ts` compares with the new name).
- `characterStats.rules.ts`: `computeCharacterStats` drops the set bonus; `scaleItemStats(item)`
  loses its `bonus` parameter; `StatsContext.heroId` (used only by the set) is removed
  (Principle VI) together with every caller's `heroId:` (client composables, `useGameState`,
  `combatBalance.rules.ts`, `server/src/runs/runs.service.ts`, tests).
- `useCharacterStats.ts`: `useClassSetCount` is removed. `PaperDollView`: the
  `class-set-row` and `ClassSetLine` go; `matchingSlots` / `classMatch` on slots go;
  `matchLabels` and the inline badge in `SlotPickerModal` go. `ItemTile`: `ClassMatchBadge`,
  `matchLabelFor`, the `classMatch` prop and their styles go. `InventoryGrid`: the
  `showClassMatch` prop and `classMatchIds` go; `CharacterView` stops passing it.
- `itemOptionsBalance.spec.ts` "keeps every stat total at or below the class set's 16%"
  (feature 011 SC-004) is kept as a plain 16% cap test with the reference to the removed set
  constant dropped (the cap itself is the 011 number; the reason is stated in the test).
- Server: `server/test/runs.spec.ts` "counts the class set bonus … in the loadout stats" is
  rewritten to "the loadout stats include no set bonus" (same heroes, plain sums).
- **Rationale**: FR-010 and SC-006/SC-007; one stats function on both sides keeps them equal.

## R9 — Removing the hero–weapon synergy (FR-009)

- **Decision**: delete `src/game/systems/HeroWeaponSynergy.ts` and
  `tests/unit/systems/HeroWeaponSynergy.spec.ts`; remove the call and the
  `"[BasicAttack] Synergy active"` log from `BasicAttackSystem`'s constructor and step 2 of its
  lifecycle comment. Comments: `Player.ts` (heroId "Used for synergy lookups" → used by the
  special skill and the rig), `AttackStrategy.ts` (`applySynergy()` mutation clause → stats are
  read-only after construction), `HitscanLightning.ts` ("so a +count synergy" → "so a larger
  count"), `basicAttack.config.ts` ("count / piercing = mutated by hero-weapon synergy" → fixed
  per weapon), `combatBalance.rules.ts` ("synergy effects are not modelled" → plain basic
  attack). `MeleeCleave.spec.ts` "passes a synergy-raised reach through unchanged" is renamed to
  "passes a raised reach through unchanged" (the strategy still must pass any range through;
  only the wording changes). `Player.heroId` stays (used by `SpecialSkillSystem` and `HeroRig`).
- A unit test in `BasicAttackSystem.spec.ts` asserts that for each hero with their own weapon
  the system's stats equal `BASIC_ATTACK_CONFIG[weaponType]` (with the bridge's cooldown and
  range) — no extra pierce, reach or bolt (US3 AS2).
- SC-005 is checked with a grep over `src/`, `tests/`, `server/src` (not `shared`),
  `server/test` and `cypress/` for `synergy` (case-insensitive). Old planning docs under
  `specs/` and `modular_weapon_attack_system_plan.md` are history and are not edited.

## R10 — Combat balance after the set bonus removal (decision D1 — user chose **D1-A** at the Phase B gate, 2026-11-09)

Measured on 2026-11-09 with a scratch probe that mocks `classSetBonusFor` to 0 (no source
change), through the same `combatBalance.rules.ts` functions the tests use:

| Check (test) | Today (with set) | Without set | Window / anchor |
|---|---|---|---|
| FR-024 grunt at 00:00, stages 1–50 (`combatBalance.spec.ts` T022) | 2.26 – 2.77 s | **2.71 – 3.51 s** | 2.0 – 3.0 s → **fails on 46 of 50 stages** (stage 1 and 6–50) |
| FR-024 boss 1, stages 1/10/20/30/40/50 | 44.7 – 49.8 s | 55.4 – 63.1 s | 22.5 – 67.5 s → passes |
| FR-025 card-build check | passes | passes | — |
| 027 SC-001 Cleave hit (stage 10, Lv 15) | 572 | **502** | 571 ± 5% → **fails** |
| 027 SC-001 Blink hit | 2,042 | **1,683** | 2,037 ± 5% → **fails** |
| 027 SC-001 storm arrow hit | 176 | **156** | 178 ± 5% → **fails** |
| 027 thrown bow at 8× | ≈ 2 × 176 | ≈ 2 × 156 | 2 × 178 ± 5% → **fails** |
| 027 "about 149, 325 and 22 with the old multipliers" | passes | **fails** | ± 5% |

The plan reviewer re-ran the whole spec with the set mocked to zero: 137/137 pass today and 51
fail without the set (the 46 grunt stages + the 5 anchors above).

The synergy removal does not change these numbers (the model never included it).

The spec accepts weaker heroes and puts tuning out of scope, but Principle III forbids silently
weakening tests. Two ways forward — **the user picks at the Phase B gate**:

- **D1-A (recommended): keep the 016 time-to-kill targets by re-fitting one constant.** Lower
  `ENEMY_HP_MULTIPLIER` (24.08) by about 0.8× (≈ 19.2; exact value by the same time-to-kill
  search, centred in the 2.0–3.0 s window), which puts grunts at about 2.15–2.8 s and boss 1 at
  about 44–50 s. The game feels as hard as today; heroes and enemies both get weaker. Tests
  updated with reason: `enemies.spec.ts` pin of the multiplier and base-HP table, and the five
  feature 027 anchors re-recorded (they describe hero-side hit sizes, which drop with the set).
  `docs/vision.md` §4.4 gets the new multiplier and grunt HP.
- **D1-B: accept harder runs now, tune later.** Keep enemy HP; re-record the FR-024 grunt window
  around the new numbers and the five 027 anchors, with the reason "set bonus removed by
  feature 031; tuning in the combat-balance backlog item". The game becomes about 20–25 % slower
  to kill on most stages until the balance session; `docs/vision.md` §4.4's 2.5 s ± 20% target
  and its "boss 1 about 45 s" line are rewritten as suspended until then.

**Decision (user, 2026-11-09): D1-A** — re-fit `ENEMY_HP_MULTIPLIER` (spec FR-013, SC-008). tasks.md T014 does the re-fit and T015 the vision update; D1-B is dropped.

## R11 — Tests that equip other-class items today

The lock makes some existing tests equip a wrong-class item. They test other behaviour, so they
switch to an own-class or jewelry item with the same intent (stated in each change). Found by
grep on 2026-11-09:

- Cypress: `happy-path.cy.ts` (legendary bow on the Warrior → the same bow on the Archer, run
  started with the Archer, so the ranged Act 3 kill keeps working), `restart-weapon.cy.ts` (bow and staff cases on
  the Warrior → each weapon on its own hero, or the Warrior case only for the sword and the
  others on Archer/Mage), `gear-slots.cy.ts` (Warrior wears Leather Cap, Cloth Robe, Leather
  Gloves, Cloth Sandals only because of the old set bonus → Plate pieces, now that no set bonus
  exists; the "each equip moves the panel by exactly the catalog stats" intent is unchanged),
  and the rest of the specs that send `equip` (`hero-leveling`, `multi-device`, `run-loot`,
  `upgrades`) are audited.
- Server: `playerActions.spec.ts`, `runs.spec.ts`, `runClaims.spec.ts`, `enhancement.spec.ts`,
  `devTools.spec.ts`, `adminItems.spec.ts`, `helpers/runs.ts` (25+ references to bow/staff/cloth/leather
  bases): audit every equip that would now be refused. Plan review round 2 found four by name:
  `adminItems.spec.ts` ~313 (`dex_vest` on the Mage, always fails) and three that pick an item by
  inventory position from a same-`createdAt` grant (random order → flaky): `playerActions.spec.ts`
  ~1829–1846 and ~1976–1993, `devTools.spec.ts` ~456.
- Client unit: `usePlayerActions.spec.ts`, `useEquipWithTransfer.spec.ts`,
  `CharacterView.spec.ts`, `PaperDollView.spec.ts`, `BlacksmithView.spec.ts`,
  `InventoryGrid.spec.ts`, `ItemTile.spec.ts`, `useCharacterStats.spec.ts`,
  `characterStatsRules.spec.ts`, `combatBalance.spec.ts`.

## R12 — Starter weapons and other grant paths (FR-011, edge cases)

- `DEFAULT_STARTER_WEAPONS` (`server/src/player-core/player-state.service.ts`) is
  `{ warrior: "dex_sword", mage: "dex_staff", archer: "dex_bow" }`. A new case in
  `server/test/starterWeapons.spec.ts` asserts `getItemClassHero(baseId) === heroId` for every
  entry (FR-011). The dev "reset to starter weapons" path uses the same constant.
- Admin, dev and run-loot grants create items unequipped (checked: `grantStarterWeapons` is the
  only server path that writes `equippedHeroId` on creation), so the lock does not touch them.
- Run start reads the equipped weapon type unchanged; a legacy wrong-class weapon still runs as
  today (no new check at run start; FR-008).

## R13 — Product vision update

`docs/vision.md` lines 38–39 say "Any hero can equip any gear … set bonus … synergies
unchanged". Per the governance rule, this feature updates them: weapons and armor are
class-locked, jewelry classless, no set bonus, no synergy (a skill card that grants the old
synergy effects is planned), and a decision-log row dated 2026-11-09 is added.

## R14 — Removing the DEV STATS panel and the Skill Bar (US5; FR-014, FR-015)

Checked in `src/components/game/HudLayer.tsx` (HEAD version; the working tree has a hand-made,
uncommitted edit that only comments the panel out — T017 replaces it with a clean removal):

- **DEV STATS panel** = the `import.meta.env.DEV` block with the "DEV STATS" label and eight
  `DevPill`s (ATK, HP, DEF, ASPD, SPD, CRIT, CRIT×, PICK). Its only inputs are the `devStats`
  computed and the `runStats` ref, which only the `run:stats-changed` listener fills. Removed:
  the block, `DevPill`, `devStats`, `runStats` and its listener, the `devPanel*`/`devStatsGrid`/
  `devPill*` styles, the now-unused `computed` and `CharacterStats` imports if nothing else uses
  them. `gearStats` stays (it seeds the HP bar). `run:stats-changed` itself stays: Phaser still
  emits it and the Cypress spec `gear-slots.cy.ts` reads it as a test seam (and `class-sets.cy.ts`, until T016
  deletes it).
- **Already-dead code next to it**: the `combat` ref (`CombatState`) is written by a
  `run:combat-stats` listener and never read. Removed with the panel (Principle VI). The event
  stays: `PerformanceOverlay` reads it.
- **Skill Bar** = the `activeWeapons.value.length > 0` block (labels + `hud-skill-pip` pips).
  Its only input is `activeWeapons`, filled by `run:weapons-changed`. Removed: the block,
  `activeWeapons`, `ActiveWeaponSlot`, the listener and its resets in `run:started`/`run:ended`,
  the `skillBar*`/`skillSlot*`/`skillPip*` styles, and the `MAX_SKILL_LEVEL` /
  `getSkillDefinitionByKey` imports if nothing else in the file uses them. The Mega flash
  (`run:skill-mega`, `megaFlash`) stays.
- **Bridge event `run:weapons-changed`**: after the Skill Bar goes, nothing listens to it (grep:
  no other `src/` listener, no Cypress use). Principle VI ("unused events … are removed"): remove
  it from `BridgeEventMap` (`src/types/events.ts`), remove `LevelUpDirector.emitWeaponsChanged()`
  and its three call sites, and rewrite the `LevelUpDirector.spec.ts` cases that spy on it
  (~399, ~428, ~613, ~911) to assert the remaining behaviour (`addSkill`/`setSkillLevel`,
  `run:skill-mega`, `run:stats-changed`) without it.
- **Follow-on dead code**: `ActiveSkillRegistry.getActiveSkills()` had one game caller,
  `emitWeaponsChanged()`. It leaves the registry interface (and the test mocks); the class keeps
  it because `ActiveSkillSystem.spec.ts` reads levels through it (plan Complexity Tracking).
  `run:stats-changed` keeps no `src/` listener but stays as the E2E seam of SC-006 (same table).
- **Order**: the user's hand edit already makes two `HudLayer.spec.ts` tests fail, so T017 runs
  right after the baseline (T001), before any other task's gate.
- **"DEV STATS" wording elsewhere**: comments in `RunScene.ts`, `events.ts` (`run:dev-timings`,
  `run:dev-combat`), `DevTimings.ts`, `DevCombatStats.ts`, `DevCombatPanel.tsx` and
  `cypress/e2e/dev-enemy-types.cy.ts` call the dev Performance overlay "the DEV STATS panel".
  Those numbers render in `PerformanceOverlay` / `DevCombatPanel`, which stay. The comments are
  reworded to "the dev Performance overlay" so the name no longer points at the removed panel;
  `docs/vision.md` §4.4 ("judged in play with DEV STATS") likewise. No behaviour change there.
- The player still sees owned skills and levels on the level-up cards (feature 030 build strip)
  and in the pause screen ("Skills Acquired"), so no information is lost.
- **Alternatives**: hide the Skill Bar behind a setting (not asked; rejected).
