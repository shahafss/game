# Data Model: Helmet, Gloves and Boots Slots and Themed Gear (feature 008)

No database migration (research R2). Changes are to the shared types and catalog in `src/types` and `src/data`, which the server receives through `sync-shared`.

## EquipSlot (`src/types/item.ts`)

- Union: `"weapon" | "armor" | "helmet" | "gloves" | "boots" | "amulet" | "ring"`.
- `EQUIP_SLOTS`: the same seven values in that order (used by the server to validate `unequip`, and by tests).
- Validation: an item fits only `item.slot`; a hero wears at most one item per slot; an item is worn by at most one hero (unchanged `applyEquip`/`applyUnequip` in `src/data/equipment.rules.ts`, and the unique index on `items`).

## GearTheme (`src/types/item.ts`, new)

- Union: `"plate" | "leather" | "cloth"`.
- `GEAR_THEME_HERO: Readonly<Record<GearTheme, string>>` in `src/data/items.catalog.ts`: `plate → "warrior"`, `leather → "archer"`, `cloth → "mage"` (hero ids from `src/data/heroes.config.ts`).
- Descriptive only in this feature: it never changes stats (FR-014).

## ItemBase (catalog entry, `src/types/item.ts`)

| Field | Type | Rule |
|---|---|---|
| baseId | string | unique key in `ITEM_CATALOG` |
| displayName | string | |
| slot | EquipSlot | |
| baseStats | StatBlock | |
| icon | string? | unchanged, optional |
| weaponType | WeaponType? | required when `slot === "weapon"`, otherwise absent (unchanged) |
| **theme** | **GearTheme?** | **new: required when slot is armor, helmet, gloves or boots; absent otherwise** |

`ITEM_CATALOG` (`src/data/items.catalog.ts`) holds the 21 entries of [contracts/gear-catalog.md](./contracts/gear-catalog.md), in that order. The order matters: `rollBaseId` picks by index over `Object.keys(ITEM_CATALOG)`.

Catalog invariants (unit-tested):

- Exactly three entries per slot.
- Each armor-like slot has one plate, one leather and one cloth entry.
- Budget points per [research.md R4](./research.md): weapon 17, armor 10, amulet 6, ring 7, helmet/gloves/boots 5 each (±0.5).
- The six existing entries (`dex_sword`, `dex_bow`, `dex_staff`, `dex_vest`, `dex_amulet`, `dex_ring`) keep their id, name, slot and stats; `dex_vest` gains `theme: "leather"`.

## Item (stored and sent, `src/types/item.ts`)

Unchanged shape. `slot` can now hold any of the seven values. `baseStats` stays a snapshot taken at creation, so catalog edits never change owned items. No `theme` field: read it with `getItemBase(item.baseId)?.theme`.

## Hero loadout

`heroEquipment: Record<heroId, Partial<Record<EquipSlot, ItemId>>>` (player state) and the run's loadout snapshot: unchanged shape, now up to seven entries per hero. On the server they are derived from `items.equipped_hero_id` + `items.slot`, as today.

## InventoryFilter (`src/composables/useInventory.ts`)

Unchanged values `all | weapon | armor | jewelry`. Mapping: `armor` → armor, helmet, gloves, boots; `jewelry` → amulet, ring; `weapon` → weapon.

## Drop rolls (`src/data/loot.rules.ts`)

Unchanged rules and draw order. With 21 catalog keys, each base has a 1/21 chance per rolled item, so each slot has 1/7.
