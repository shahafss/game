import type { ItemBase } from "@/types/item";

export const ITEM_CATALOG: Readonly<Record<string, ItemBase>> = Object.freeze({
  starter_blade: {
    baseId: "starter_blade",
    displayName: "Starter Blade",
    slot: "weapon",
    baseStats: { atk: 6, attackSpeed: 0.1 },
  },
  iron_dagger: {
    baseId: "iron_dagger",
    displayName: "Iron Dagger",
    slot: "weapon",
    baseStats: { atk: 10, attackSpeed: 0.2, critChance: 0.05 },
  },
  gem_wand: {
    baseId: "gem_wand",
    displayName: "Gem Wand",
    slot: "weapon",
    baseStats: { atk: 14, attackSpeed: 0.15 },
  },
  cloth_tunic: {
    baseId: "cloth_tunic",
    displayName: "Cloth Tunic",
    slot: "armor",
    baseStats: { hp: 25, def: 2 },
  },
  scale_vest: {
    baseId: "scale_vest",
    displayName: "Scale Vest",
    slot: "armor",
    baseStats: { hp: 50, def: 5, moveSpeed: -10 },
  },
  runed_plate: {
    baseId: "runed_plate",
    displayName: "Runed Plate",
    slot: "armor",
    baseStats: { hp: 80, def: 9 },
  },
  swift_amulet: {
    baseId: "swift_amulet",
    displayName: "Swift Amulet",
    slot: "amulet",
    baseStats: { moveSpeed: 20, attackSpeed: 0.1 },
  },
  magnet_amulet: {
    baseId: "magnet_amulet",
    displayName: "Magnet Amulet",
    slot: "amulet",
    baseStats: { pickupRadius: 40 },
  },
  crit_ring: {
    baseId: "crit_ring",
    displayName: "Critical Ring",
    slot: "ring",
    baseStats: { critChance: 0.08, critDmg: 0.2 },
  },
  vitality_ring: {
    baseId: "vitality_ring",
    displayName: "Ring of Vitality",
    slot: "ring",
    baseStats: { hp: 30, def: 1 },
  },
});

export type CatalogItemId = keyof typeof ITEM_CATALOG;

export const getItemBase = (baseId: string): ItemBase | undefined =>
  ITEM_CATALOG[baseId];

export const listItemBases = (): ItemBase[] => Object.values(ITEM_CATALOG);

export const listItemBasesBySlot = (
  slot: ItemBase["slot"],
): ItemBase[] => listItemBases().filter((base) => base.slot === slot);
