# Research: Helmet, Gloves and Boots Slots and Themed Gear (feature 008)

All spec questions were answered in the spec's Clarifications (2026-10-18). This file records the design decisions the plan makes on top of them, from reading the code on branch `008-gear-slots` (cut from `007-server-owned-state`).

## R1. Slot list: extend the existing type, no new abstraction

- **Decision**: extend `EquipSlot` and `EQUIP_SLOTS` in `src/types/item.ts` to seven values in this order: `weapon`, `armor`, `helmet`, `gloves`, `boots`, `amulet`, `ring`. Every `Record<EquipSlot, …>` in the code (for example the slot labels in `PaperDollView.SlotPickerModal`, the `SlotIcon` switch in `ItemTile`) then fails to type-check until it handles the new slots, which is how the plan finds every place that needs a change.
- **Rationale**: the server already validates unequip slots through `EQUIP_SLOTS` (`server/src/player/actions.service.ts` `isEquipSlot`), equips take the slot from the item, and the shared copy reaches the server through `server/scripts/sync-shared.mjs`. One list keeps game and server in step (FR-013).
- **Alternatives considered**: a separate "slot config" module with labels and icons, shared by game and server. Rejected: labels and icons are UI-only, and the server only needs the list (Principle VI).

## R2. No database migration

- **Decision**: no schema change. `items.slot` is plain `text` with no check constraint (`server/src/db/schema.ts`, migration `0001_wet_sage.sql`), and the unique index `(account_id, equipped_hero_id, slot)` already covers any slot value. An item's `base_stats` are stored on the item when it is created, so changing or adding catalog entries never changes an owned item (SC-005).
- **Rationale**: the existing columns hold the new values as they are.
- **Alternatives considered**: a check constraint listing the seven slots. Rejected for this feature: nothing writes a slot that isn't from `createItem`, which reads it from the catalog. It can come with a later hardening pass.

## R3. Gear theme lives in the catalog, not on stored items

- **Decision**: add `GearTheme = "plate" | "leather" | "cloth"` and an optional `theme` field to `ItemBase` (catalog entries) in `src/types/item.ts`. It is required for the armor-like slots (armor, helmet, gloves, boots) and absent for weapons, amulets and rings. A `GEAR_THEME_HERO` map in `src/data/items.catalog.ts` links each theme to its hero id (`plate → warrior`, `leather → archer`, `cloth → mage`). The UI reads an item's theme with `getItemBase(item.baseId)?.theme`. The stored `Item` (API, database, run records) does not get a theme field.
- **Rationale**: the theme is fixed by the base item, so storing it would duplicate the catalog and need a migration. The class-bonus feature (009) can read it the same way. Weapons keep their existing `weaponType`, which already ties them to a class.
- **Alternatives considered**: a `theme` column on `items` like `weapon_type`. Rejected: migration and backfill for data the catalog already holds.

## R4. Catalog contents and stat budgets

- **Decision**: 21 catalog entries, three per slot, listed with exact stats in [contracts/gear-catalog.md](./contracts/gear-catalog.md). The six existing entries keep their ids, names and stats. The 15 new entries are appended after them, in the order of that contract.
- **Stat budget yardstick** (used only to balance and to test the budgets, not shown to players): 1 point = 1 atk = 10 hp = 1 def = 5 moveSpeed = 0.05 attackSpeed = 0.02 critChance = 0.1 critDmg = 10 pickupRadius. Measured with it, today's items are worth: weapon 17, vest 10, amulet 6, ring 7.
  - Armor variants: 10 points each (the vest's budget).
  - Amulet variants: 6 points each; ring variants: 7 points each (the existing pieces' budgets).
  - Helmet, gloves and boots: 5 points each, half of the vest. The three together add 15 points, 1.5 vests' worth (FR-004, FR-012, SC-006).
  - Weapons are unchanged.
- **Leather armor note**: the user decided that the existing "Vest of Dexterity" (`dex_vest`) becomes the leather armor with its stats unchanged (health, defence, attack speed). So the leather armor leans less to speed than the other leather pieces; plate armor is more defensive and cloth armor offensive. Existing names stay as they are; the theme shows as a label (R7).
- **Rationale**: an explicit yardstick turns "same budget" and "half strength" into numbers a unit test can check.
- **Alternatives considered**: `computeItemPower` (`src/composables/useInventory.ts`, the sum of raw stat values) as the budget. Rejected: it adds 40 hp and 0.1 crit chance as if they were the same unit.

## R5. Drop share: keep the uniform roll over catalog keys

- **Decision**: `rollBaseId` in `src/data/loot.rules.ts` stays as it is (`catalogKeys[Math.floor(rng() * catalogKeys.length)]`). With 21 keys, three per slot, each item has 1/21 and each slot 1/7 of gear drops (FR-006). The number of random draws per rule doesn't change, so draw order, drop counts, rarity odds and claim limits stay the same.
- **Consequence for tests**: the seeded expectations in `tests/unit/data/lootRules.spec.ts` (which base a given seed rolls) change because the key count changes. They are updated in the same task, with the reason stated (Constitution III), and a distribution test is added for SC-003 (≥ 10,000 seeded rolls, each slot within 1 percentage point of 14.3%).
- **Alternatives considered**: a two-step roll (slot, then variant). Rejected: with three items per slot it gives the same shares and adds a draw, which changes the draw order the game and server share.

## R6. Runs active while the update ships

- **Decision**: no special handling. The server rolls claim contents from the run's seed with its current catalog (`server/src/runs/claims.service.ts` `grant`), and the end response's `loot` lists what the server granted. A run started on an old client before the deploy may show one item on the ground and get another in its results and inventory. The account only ever receives what the server's rules and limits allow.
- **Rationale**: rare (client and server deploy together; runs are short), and the server stays the source of truth. This follows the user's "keep rare cases light" guidance.
- **Spec impact**: the spec's edge case is worded to match (updated with this plan).

## R7. UI decisions

- **Paper doll** (`src/components/meta/PaperDollView.tsx`): the side columns keep three slots each, matching the existing placeholders: left Weapon, Amulet, Gloves; right Armor, Ring, Boots. The locked Gloves/Boots cards and `LockedSlotCard` go away (Principle VI). The Helmet slot sits centred above the hero portrait in the middle column. The slot picker's labels cover all seven slots, and its "jewelry" check (no glow) stays amulet + ring.
- **Item icons**: the 15 new items use the slot icon fallback in `ItemTile.SlotIcon`, which gets helmet, gloves and boots shapes. No new per-item SVG icons (they can come with the visual pass the vision plans for glow).
- **Theme label**: `ItemCard` and `ItemTooltip` show the theme and its hero on armor-like items, for example "Plate · Warrior gear". There's no label on weapons, amulets or rings.
- **Inventory filter**: `slotMatchesFilter` in `src/composables/useInventory.ts` maps `armor` to armor, helmet, gloves and boots (FR-010); the filter buttons don't change.
- **Phaser hero look** (`src/game/entities/Player.ts` `updateAppearance`): today the boots layer shows when an amulet is worn and the head (helm) layer when a ring is worn, as placeholders. With real slots, the head layer follows the helmet and the boots layer follows the boots; amulet, ring and gloves have no layer. Glow stays armor-only. Visibility and tint writes stay in the state-change handler, never per frame (Principle V).
- **Rationale**: smallest layout change that fits the existing 3-column stage on a 390×844 screen.
- **Alternatives considered**: four slots in one column. Rejected: the side column would grow to about 22rem, taller than the hero frame (14–20rem).

## R8. Development tools

- **Decision**: the Enhancement screen's DEV-only buttons get a "+ All gear" button that grants one item of every catalog base (21, random rarity) through the existing `POST /dev/player/grant`, so every new item can be tested by hand without grinding. The existing random "+ Item" button stays. The server's dev grant already accepts any catalog `baseId`.
- **Rationale**: the quickstart and manual tests need specific items; a random pick out of 21 makes that slow.
- **Alternatives considered**: a picker per base id. Rejected as more UI than a dev tool needs.

## R10. Warrior + sword synergy changes the attack, not a stat (added 2026-10-19)

- **Decision**: in `src/game/systems/HeroWeaponSynergy.ts` the Warrior + sword entry stops multiplying `player.attackSpeed` by 1.2 and instead multiplies the sword's `BasicAttackStats.range` by 1.3 (140 → 182 px). Archer + bow and Mage + staff are unchanged. The synergy table no longer takes the player, since no entry changes a player stat.
- **Rationale**: user decision (spec Clarifications 2026-10-19, FR-015). Found by the 7-slot E2E: the old bonus wasn't shown in the stats panel and `Player.applyStats` dropped it on the next stat change.
- **Alternatives considered**: showing the bonus in the panel. Rejected by the user in favour of synergies that only change attack behaviour.

## R9. Tests

- Unit (Vitest): catalog shape and budgets (`tests/unit/data/itemsCatalog.spec.ts`, new): 21 entries, three per slot, themes on exactly the armor-like slots, one of each theme per armor-like slot, budget points per R4 within ±0.5 point, existing six entries unchanged. Loot distribution (R5). `slotMatchesFilter` for the new slots. Equipment rules for the new slots (`applyEquip`/`applyUnequip` are slot-generic; one test per new slot is enough). `computeCharacterStats` with seven slots equals the sum (SC-002). Paper doll renders seven slots and opens the picker for the helmet. Theme label in `ItemCard`. Player appearance mapping.
- Server (Vitest + PGlite): equip and unequip on the new slots; unequip with an unknown slot is still refused; a run loadout includes the new slots; a dev grant of a new base creates an item with the right slot; upgrade and dismantle of a new item cost and refund like any item of the same rarity and level (SC-004).
- E2E (Cypress, real server): one new spec `cypress/e2e/gear-slots.cy.ts`: grant a helmet, gloves and boots through the server helpers, equip them on the Character screen, check the stats panel, start a run, and check that the in-run stats include them (SC-002). It also updates `cypress/support/storage.ts` `GEAR_TEMPLATES` if a test needs the new templates.
