import type { Rarity } from "@/types/item";
import { MAX_ITEM_LEVEL } from "@/types/item";

export const UPGRADE_SUCCESS_CHANCE: Readonly<Record<number, number>> = Object.freeze({
  0: 1.0,
  1: 1.0,
  2: 1.0,
  3: 1.0,
  4: 0.9,
  5: 0.9,
  6: 0.9,
  7: 0.6,
  8: 0.6,
  9: 0.6,
  10: 0.5,
});

export const getSuccessChance = (currentLevel: number): number => {
  if (currentLevel < 0) return 1.0;
  if (currentLevel >= MAX_ITEM_LEVEL) return UPGRADE_SUCCESS_CHANCE[MAX_ITEM_LEVEL];
  return UPGRADE_SUCCESS_CHANCE[currentLevel] ?? 0;
};

export const diamondCostForUpgrade = (currentLevel: number): number => {
  const clamped = Math.max(0, currentLevel);
  return Math.round(10 * Math.pow(1.35, clamped));
};

export const DISMANTLE_DIAMOND_REFUND_RATIO = 0.75;

const DISMANTLE_GOLD_BY_RARITY: Record<Rarity, number> = {
  common: 25,
  uncommon: 60,
  rare: 150,
  epic: 400,
  legendary: 1000,
};

export const dismantleBaseGold = (rarity: Rarity): number =>
  DISMANTLE_GOLD_BY_RARITY[rarity];

export const dismantleLevelBonus = (level: number): number =>
  Math.round(DISMANTLE_GOLD_BY_RARITY.common * Math.pow(1.4, Math.max(0, level)));

export const computeDismantleRefund = (
  rarity: Rarity,
  level: number,
  investedDiamonds: number,
): { gold: number; diamonds: number } => ({
  gold: dismantleBaseGold(rarity) + dismantleLevelBonus(level),
  diamonds: Math.floor(investedDiamonds * DISMANTLE_DIAMOND_REFUND_RATIO),
});
