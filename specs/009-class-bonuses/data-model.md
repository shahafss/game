# Data Model: Class Set Bonuses (feature 009)

Nothing new is stored. All entities are derived at read time from the catalog and the hero's loadout.

## Item class (derived)

- Source: catalog entry by `Item.baseId` (`ItemBase.theme` or `ItemBase.weaponType`).
- Value: a hero id (`warrior`, `archer`, `mage`) or none.
- Rules: plate/sword → warrior; leather/bow → archer; cloth/staff → mage; amulet, ring, `none` weapon type and unknown bases → none.
- New shared constants in `src/data/items.catalog.ts`: `WEAPON_TYPE_HERO` (sword, bow, staff → hero), `HERO_GEAR_THEME` (hero → theme, inverse of `GEAR_THEME_HERO`).

## Class set (derived, per hero)

- Inputs: hero id, the hero's equipped map (`heroEquipment[heroId]`), the inventory.
- Count: number of slots among `weapon`, `armor`, `helmet`, `gloves`, `boots` whose worn item's class is the hero (0–5).
- Tier: 0–1 → 0; 2–3 → 0.1; 4 → 0.2; 5 → 0.3 (`CLASS_SET_TIERS`, highest first).
- Next tier: the lowest tier with more pieces than the count, or none at 5.

## Stats context (changed type)

- `StatsContext` (`src/data/characterStats.rules.ts`) gains `heroId: string` (required).
- `scaleItemStats(item, bonus = 0)` gains an optional bonus fraction.
- `computeCharacterStats` raises only the own-class pieces in set slots by the tier, then sums as today.

## State transitions

- Equip/unequip/transfer and upgrades already change the loadout or item level; the count and the raised stats are recomputed from the new state (no stored bonus to keep in sync).
- A run's stats are fixed at run start (unchanged).
