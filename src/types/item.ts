import type { ItemId } from "@/types/ids"
import type { StatBlock } from "@/types/character"

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary"
export type EquipSlot = "weapon" | "armor" | "helmet" | "gloves" | "boots" | "amulet" | "ring"

/**
 * Look of armor-like gear (armor, helmet, gloves, boots). Each theme belongs to one hero (see
 * GEAR_THEME_HERO in src/data/items.catalog.ts). Descriptive only: it never changes stats.
 */
export type GearTheme = "plate" | "leather" | "cloth"

/**
 * Discriminator for the modular Basic Attack system. Each weapon item declares
 * its archetype via this key, which RunScene reads on cmd:start-run to pick
 * an AttackStrategy (Projectile / MeleeCleave / HitscanLightning).
 *
 * "none" is the bare-fist fallback used when no weapon is equipped — short
 * range, small arc, low damage. Non-weapon items leave `weaponType` undefined.
 */
export type WeaponType = "sword" | "bow" | "staff" | "none"

export const WEAPON_TYPES: readonly WeaponType[] = ["sword", "bow", "staff", "none"] as const

export const RARITIES: readonly Rarity[] = [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
] as const

export const EQUIP_SLOTS: readonly EquipSlot[] = [
  "weapon",
  "armor",
  "helmet",
  "gloves",
  "boots",
  "amulet",
  "ring",
] as const

export const MAX_ITEM_LEVEL = 10
export const MIN_ITEM_LEVEL = 0

export interface ItemBase {
  baseId: string
  displayName: string
  slot: EquipSlot
  baseStats: StatBlock
  icon?: string
  /** Required for slot==="weapon", undefined otherwise. */
  weaponType?: WeaponType
  /**
   * Required for armor, helmet, gloves and boots; absent otherwise. Catalog only: never stored
   * on an Item.
   */
  theme?: GearTheme
}

export interface Item {
  id: ItemId
  baseId: string
  slot: EquipSlot
  rarity: Rarity
  level: number
  baseStats: StatBlock
  investedDiamonds: number
  /** Mirrored from the item's catalog entry on creation. Undefined for non-weapons. */
  weaponType?: WeaponType
}

export const isItemMaxLevel = (item: Item): boolean => item.level >= MAX_ITEM_LEVEL

export const isValidItem = (item: Item): boolean =>
  item.level >= MIN_ITEM_LEVEL && item.level <= MAX_ITEM_LEVEL && item.investedDiamonds >= 0
