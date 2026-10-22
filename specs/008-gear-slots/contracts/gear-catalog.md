# Contract: Gear Slots and Catalog (feature 008)

This contract fixes the data that the game and the server share through `src/types` and `src/data` (synced to the server by `server/scripts/sync-shared.mjs`), and the few UI rules that tests check. The exact stats are the balance proposal the user approves at the Phase B gate (FR-012, SC-006).

## Slots

`EQUIP_SLOTS` (in this order): `weapon`, `armor`, `helmet`, `gloves`, `boots`, `amulet`, `ring`.

| Slot | Display label | Armor-like (has a theme) | Inventory filter |
|---|---|---|---|
| weapon | Weapon | no (has `weaponType`) | Weapon |
| armor | Armor | yes | Armor |
| helmet | Helmet | yes | Armor |
| gloves | Gloves | yes | Armor |
| boots | Boots | yes | Armor |
| amulet | Amulet | no | Jewelry |
| ring | Ring | no | Jewelry |

## Themes

| Theme | Hero (`GEAR_THEME_HERO`) | Leans to |
|---|---|---|
| plate | warrior | health, defence |
| leather | archer | movement speed, attack speed |
| cloth | mage | attack, critical hits |

## Catalog (21 entries, in this order)

Budget points use the yardstick in [research.md R4](../research.md): 1 point = 1 atk = 10 hp = 1 def = 5 moveSpeed = 0.05 attackSpeed = 0.02 critChance = 0.1 critDmg = 10 pickupRadius. Stats are base stats (common, +0); rarity and level scale them as today.

| # | baseId | Display name | Slot | Theme | Base stats | Points |
|---|---|---|---|---|---|---|
| 1 | dex_sword | Sword of Dexterity *(unchanged)* | weapon | — (sword) | atk 12, attackSpeed 0.25 | 17 |
| 2 | dex_bow | Bow of Dexterity *(unchanged)* | weapon | — (bow) | atk 12, attackSpeed 0.25 | 17 |
| 3 | dex_staff | Staff of Dexterity *(unchanged)* | weapon | — (staff) | atk 12, attackSpeed 0.25 | 17 |
| 4 | dex_vest | Vest of Dexterity *(unchanged; the leather armor)* | armor | leather | hp 40, def 4, attackSpeed 0.1 | 10 |
| 5 | dex_amulet | Amulet of Dexterity *(unchanged)* | amulet | — | moveSpeed 15, attackSpeed 0.15 | 6 |
| 6 | dex_ring | Ring of Dexterity *(unchanged)* | ring | — | critChance 0.1, attackSpeed 0.1 | 7 |
| 7 | plate_cuirass | Plate Cuirass | armor | plate | hp 50, def 5 | 10 |
| 8 | cloth_robe | Cloth Robe | armor | cloth | hp 20, atk 4, critChance 0.08 | 10 |
| 9 | plate_helm | Plate Helm | helmet | plate | hp 30, def 2 | 5 |
| 10 | leather_cap | Leather Cap | helmet | leather | hp 10, moveSpeed 10, attackSpeed 0.1 | 5 |
| 11 | cloth_hood | Cloth Hood | helmet | cloth | atk 3, critChance 0.04 | 5 |
| 12 | plate_gauntlets | Plate Gauntlets | gloves | plate | hp 10, atk 2, def 2 | 5 |
| 13 | leather_gloves | Leather Gloves | gloves | leather | moveSpeed 10, attackSpeed 0.15 | 5 |
| 14 | cloth_wraps | Cloth Wraps | gloves | cloth | atk 2, critChance 0.04, critDmg 0.1 | 5 |
| 15 | plate_greaves | Plate Greaves | boots | plate | hp 20, def 3 | 5 |
| 16 | leather_boots | Leather Boots | boots | leather | moveSpeed 20, attackSpeed 0.05 | 5 |
| 17 | cloth_sandals | Cloth Sandals | boots | cloth | atk 2, moveSpeed 10, critDmg 0.1 | 5 |
| 18 | vitality_amulet | Amulet of Vitality | amulet | — | hp 40, def 2 | 6 |
| 19 | fury_amulet | Amulet of Fury | amulet | — | atk 3, critDmg 0.3 | 6 |
| 20 | might_ring | Ring of Might | ring | — | atk 5, hp 20 | 7 |
| 21 | reach_ring | Ring of Reach | ring | — | def 2, moveSpeed 10, pickupRadius 30 | 7 |

## Balance effect (FR-012)

- **Ceiling**: helmet, gloves and boots add 15 budget points to a fully geared hero (5 each), 1.5 vests' worth. Today's full set is 17 + 10 + 6 + 7 = 40 points, so the gear ceiling rises by 37.5% at equal rarity and level. Armor, amulet and ring variants have the same budget as today's piece, so they change the mix, not the ceiling.
- **Example, all common +0, all three new pieces of one theme**:
  - Plate: hp +60, def +7, atk +2 (base hero: hp 100, def 0, atk 10).
  - Leather: moveSpeed +40, attackSpeed +0.30, hp +10 (base: moveSpeed 220, attackSpeed 1).
  - Cloth: atk +7, critChance +0.08, critDmg +0.2, moveSpeed +10 (base: critChance 0.05, critDmg 1.5).
  - Legendary +10 multiplies these by 3.0 × 2.0 = 6, as for every item today.
- **Drop share**: each of the 21 items 1/21 ≈ 4.76% of gear drops; each slot 1/7 ≈ 14.29%. Weapons go from 50% to 14.3% of drops, and a given weapon type from 16.7% to 4.8% (about 3.5 times rarer). Armor, amulet and ring each go from 16.7% to 14.3%. Drop counts, rarity odds and claim limits don't change.
- **No retune** of stages, enemies or rewards.

## API surface

- No new endpoint or field. `EquipSlot` widens to seven values everywhere it appears: `Item.slot`, `heroEquipment` maps in the player state, the `unequip` action's `slot`, and the run loadout.
- `unequip` with a slot outside `EQUIP_SLOTS` is still refused with `400 INVALID_ACTION` "Unknown slot." An `equip` of an item puts it in its own `slot` (unchanged).
- `ItemBase.theme` (catalog only) is never sent or stored; clients read it from the shared catalog.

## UI rules checked by tests

- The Character screen shows seven slot cards: left Weapon, Amulet, Gloves; right Armor, Ring, Boots; Helmet centred above the hero portrait. No locked placeholder cards remain.
- The "Armor" filter lists armor, helmet, gloves and boots; "Jewelry" lists amulet and ring; "All" lists everything.
- Armor-like items show "<Theme> · <Hero> gear" (for example "Plate · Warrior gear") in `ItemCard` and `ItemTooltip`; weapons, amulets and rings show no theme line.
- In a run, the hero's head layer shows when a helmet is worn and the boots layer when boots are worn; amulet and ring no longer drive those layers.
