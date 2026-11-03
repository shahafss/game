import type { ItemId } from "@/types/ids"
import type { StatBlock } from "@/types/character"

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary"
/**
 * Where an item came from (stored in `items.source`). `starter` = a new account's starter weapon,
 * `admin` = granted from the admin panel (feature 024).
 */
export type ItemSource = "gear_drop" | "chest" | "dev" | "starter" | "admin"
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

export const MAX_ITEM_LEVEL = 15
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

/**
 * The 12 option kinds a stone can roll on an item (feature 011, FR-004). Six raise the hero's
 * stats, six act in the run.
 */
export type ItemOptionKind =
  | "atkPct"
  | "hpPct"
  | "defPct"
  | "attackSpeedPct"
  | "moveSpeedPct"
  | "pickupRadiusPct"
  | "critChance"
  | "critDmg"
  | "lifesteal"
  | "freezeChance"
  | "goldBonus"
  | "skillCooldown"

/** One rolled option. `value` is in the option table's units: percent, or points for crit. */
export interface ItemOption {
  kind: ItemOptionKind
  value: number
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
  /**
   * Stone options: rolled by an enhancement stone (1-3 entries, distinct kinds). Absent or empty
   * means the item is not enhanced.
   */
  options?: readonly ItemOption[]
  /**
   * Rolled when a boss chest drops the item (feature 014); never changed. 1-3 entries, distinct
   * kinds, never a kind the item's stone options have. Absent or empty means none.
   */
  dropOptions?: readonly ItemOption[]
}

export const isItemMaxLevel = (item: Item): boolean => item.level >= MAX_ITEM_LEVEL

export const isValidItem = (item: Item): boolean =>
  item.level >= MIN_ITEM_LEVEL && item.level <= MAX_ITEM_LEVEL && item.investedDiamonds >= 0
