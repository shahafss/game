import type { ItemId } from "@/types/ids";
import type { StatBlock } from "@/types/character";

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";
export type EquipSlot = "weapon" | "armor" | "amulet" | "ring";

export const RARITIES: readonly Rarity[] = [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
] as const;

export const EQUIP_SLOTS: readonly EquipSlot[] = [
  "weapon",
  "armor",
  "amulet",
  "ring",
] as const;

export const MAX_ITEM_LEVEL = 10;
export const MIN_ITEM_LEVEL = 0;

export interface ItemBase {
  baseId: string;
  displayName: string;
  slot: EquipSlot;
  baseStats: StatBlock;
  icon?: string;
}

export interface Item {
  id: ItemId;
  baseId: string;
  slot: EquipSlot;
  rarity: Rarity;
  level: number;
  baseStats: StatBlock;
  investedDiamonds: number;
}

export const isItemMaxLevel = (item: Item): boolean =>
  item.level >= MAX_ITEM_LEVEL;

export const isValidItem = (item: Item): boolean =>
  item.level >= MIN_ITEM_LEVEL &&
  item.level <= MAX_ITEM_LEVEL &&
  item.investedDiamonds >= 0;
