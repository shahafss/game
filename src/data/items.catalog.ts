import type { ItemBase } from "@/types/item"

export const ITEM_CATALOG: Readonly<Record<string, ItemBase>> = Object.freeze({
  dex_sword: {
    baseId: "dex_sword",
    displayName: "Sword of Dexterity",
    slot: "weapon",
    weaponType: "sword",
    baseStats: { atk: 12, attackSpeed: 0.25 },
  },
  dex_bow: {
    baseId: "dex_bow",
    displayName: "Bow of Dexterity",
    slot: "weapon",
    weaponType: "bow",
    baseStats: { atk: 12, attackSpeed: 0.25 },
  },
  dex_staff: {
    baseId: "dex_staff",
    displayName: "Staff of Dexterity",
    slot: "weapon",
    weaponType: "staff",
    baseStats: { atk: 12, attackSpeed: 0.25 },
  },
  dex_vest: {
    baseId: "dex_vest",
    displayName: "Vest of Dexterity",
    slot: "armor",
    baseStats: { hp: 40, def: 4, attackSpeed: 0.1 },
  },
  dex_amulet: {
    baseId: "dex_amulet",
    displayName: "Amulet of Dexterity",
    slot: "amulet",
    baseStats: { moveSpeed: 15, attackSpeed: 0.15 },
  },
  dex_ring: {
    baseId: "dex_ring",
    displayName: "Ring of Dexterity",
    slot: "ring",
    baseStats: { critChance: 0.1, attackSpeed: 0.1 },
  },
})

export type CatalogItemId = keyof typeof ITEM_CATALOG

export const getItemBase = (baseId: string): ItemBase | undefined => ITEM_CATALOG[baseId]

export const listItemBases = (): ItemBase[] => Object.values(ITEM_CATALOG)

export const listItemBasesBySlot = (slot: ItemBase["slot"]): ItemBase[] =>
  listItemBases().filter((base) => base.slot === slot)
