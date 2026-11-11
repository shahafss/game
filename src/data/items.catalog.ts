import type { EquipSlot, GearTheme, ItemBase, WeaponType } from "@/types/item"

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
    theme: "leather",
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
  plate_cuirass: {
    baseId: "plate_cuirass",
    displayName: "Plate Cuirass",
    slot: "armor",
    theme: "plate",
    baseStats: { hp: 50, def: 5 },
  },
  cloth_robe: {
    baseId: "cloth_robe",
    displayName: "Cloth Robe",
    slot: "armor",
    theme: "cloth",
    baseStats: { hp: 20, atk: 4, critChance: 0.08 },
  },
  plate_helm: {
    baseId: "plate_helm",
    displayName: "Plate Helm",
    slot: "helmet",
    theme: "plate",
    baseStats: { hp: 30, def: 2 },
  },
  leather_cap: {
    baseId: "leather_cap",
    displayName: "Leather Cap",
    slot: "helmet",
    theme: "leather",
    baseStats: { hp: 10, moveSpeed: 10, attackSpeed: 0.1 },
  },
  cloth_hood: {
    baseId: "cloth_hood",
    displayName: "Cloth Hood",
    slot: "helmet",
    theme: "cloth",
    baseStats: { atk: 3, critChance: 0.04 },
  },
  plate_gauntlets: {
    baseId: "plate_gauntlets",
    displayName: "Plate Gauntlets",
    slot: "gloves",
    theme: "plate",
    baseStats: { hp: 10, atk: 2, def: 2 },
  },
  leather_gloves: {
    baseId: "leather_gloves",
    displayName: "Leather Gloves",
    slot: "gloves",
    theme: "leather",
    baseStats: { moveSpeed: 10, attackSpeed: 0.15 },
  },
  cloth_wraps: {
    baseId: "cloth_wraps",
    displayName: "Cloth Wraps",
    slot: "gloves",
    theme: "cloth",
    baseStats: { atk: 2, critChance: 0.04, critDmg: 0.1 },
  },
  plate_greaves: {
    baseId: "plate_greaves",
    displayName: "Plate Greaves",
    slot: "boots",
    theme: "plate",
    baseStats: { hp: 20, def: 3 },
  },
  leather_boots: {
    baseId: "leather_boots",
    displayName: "Leather Boots",
    slot: "boots",
    theme: "leather",
    baseStats: { moveSpeed: 20, attackSpeed: 0.05 },
  },
  cloth_sandals: {
    baseId: "cloth_sandals",
    displayName: "Cloth Sandals",
    slot: "boots",
    theme: "cloth",
    baseStats: { atk: 2, moveSpeed: 10, critDmg: 0.1 },
  },
  vitality_amulet: {
    baseId: "vitality_amulet",
    displayName: "Amulet of Vitality",
    slot: "amulet",
    baseStats: { hp: 40, def: 2 },
  },
  fury_amulet: {
    baseId: "fury_amulet",
    displayName: "Amulet of Fury",
    slot: "amulet",
    baseStats: { atk: 3, critDmg: 0.3 },
  },
  might_ring: {
    baseId: "might_ring",
    displayName: "Ring of Might",
    slot: "ring",
    baseStats: { atk: 5, hp: 20 },
  },
  reach_ring: {
    baseId: "reach_ring",
    displayName: "Ring of Reach",
    slot: "ring",
    baseStats: { def: 2, moveSpeed: 10, pickupRadius: 30 },
  },
})

/** The hero each armor-like gear theme is made for (feature 031: the class that may equip the theme). */
export const GEAR_THEME_HERO: Readonly<Record<GearTheme, string>> = Object.freeze({
  plate: "warrior",
  leather: "archer",
  cloth: "mage",
})

/** The hero each weapon type belongs to (feature 009). `none` belongs to no hero. */
export const WEAPON_TYPE_HERO: Readonly<Partial<Record<WeaponType, string>>> = Object.freeze({
  sword: "warrior",
  bow: "archer",
  staff: "mage",
})

/** Each hero's own armor theme (the inverse of GEAR_THEME_HERO), used by the balance model. */
export const HERO_GEAR_THEME: Readonly<Record<string, GearTheme>> = Object.freeze({
  warrior: "plate",
  archer: "leather",
  mage: "cloth",
})

/** The slots whose bases belong to a hero class (feature 031). Amulet and ring are classless. */
export const CLASS_SLOTS: readonly EquipSlot[] = ["weapon", "armor", "helmet", "gloves", "boots"]

export type CatalogItemId = keyof typeof ITEM_CATALOG

export const getItemBase = (baseId: string): ItemBase | undefined => ITEM_CATALOG[baseId]

/**
 * The hero an item belongs to: weapons by weapon type, armor-like gear by theme. Amulets, rings and
 * unknown base ids belong to no hero.
 */
export const getItemClassHero = (baseId: string): string | undefined => {
  const base = ITEM_CATALOG[baseId]
  if (!base) return undefined
  if (base.slot === "weapon") return base.weaponType ? WEAPON_TYPE_HERO[base.weaponType] : undefined
  return base.theme ? GEAR_THEME_HERO[base.theme] : undefined
}

export const listItemBases = (): ItemBase[] => Object.values(ITEM_CATALOG)

export const listItemBasesBySlot = (slot: ItemBase["slot"]): ItemBase[] =>
  listItemBases().filter((base) => base.slot === slot)
