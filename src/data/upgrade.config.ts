import type { Item, Rarity } from "@/types/item"
import { MAX_ITEM_LEVEL } from "@/types/item"

/**
 * One row per target level (feature 010, spec FR-002). `levelDropChance` is the chance, after a
 * failed roll, that the item also loses one level; it is 0 for targets up to +7.
 */
export interface UpgradeStep {
  targetLevel: number
  successChance: number
  gold: number
  diamonds: number
  rareScrolls: number
  levelDropChance: number
}

export const UPGRADE_STEPS: readonly UpgradeStep[] = [
  { targetLevel: 1, successChance: 1, gold: 70, diamonds: 0, rareScrolls: 0, levelDropChance: 0 },
  { targetLevel: 2, successChance: 1, gold: 100, diamonds: 0, rareScrolls: 0, levelDropChance: 0 },
  { targetLevel: 3, successChance: 1, gold: 180, diamonds: 0, rareScrolls: 0, levelDropChance: 0 },
  {
    targetLevel: 4,
    successChance: 0.9,
    gold: 280,
    diamonds: 0,
    rareScrolls: 0,
    levelDropChance: 0,
  },
  {
    targetLevel: 5,
    successChance: 0.8,
    gold: 420,
    diamonds: 0,
    rareScrolls: 0,
    levelDropChance: 0,
  },
  {
    targetLevel: 6,
    successChance: 0.7,
    gold: 560,
    diamonds: 2,
    rareScrolls: 0,
    levelDropChance: 0,
  },
  {
    targetLevel: 7,
    successChance: 0.6,
    gold: 700,
    diamonds: 4,
    rareScrolls: 0,
    levelDropChance: 0,
  },
  {
    targetLevel: 8,
    successChance: 0.55,
    gold: 910,
    diamonds: 6,
    rareScrolls: 0,
    levelDropChance: 0.15,
  },
  {
    targetLevel: 9,
    successChance: 0.5,
    gold: 1120,
    diamonds: 8,
    rareScrolls: 0,
    levelDropChance: 0.2,
  },
  {
    targetLevel: 10,
    successChance: 0.45,
    gold: 1400,
    diamonds: 11,
    rareScrolls: 0,
    levelDropChance: 0.25,
  },
  {
    targetLevel: 11,
    successChance: 0.4,
    gold: 1750,
    diamonds: 14,
    rareScrolls: 1,
    levelDropChance: 0.3,
  },
  {
    targetLevel: 12,
    successChance: 0.35,
    gold: 2100,
    diamonds: 18,
    rareScrolls: 1,
    levelDropChance: 0.35,
  },
  {
    targetLevel: 13,
    successChance: 0.3,
    gold: 2450,
    diamonds: 21,
    rareScrolls: 2,
    levelDropChance: 0.4,
  },
  {
    targetLevel: 14,
    successChance: 0.25,
    gold: 2800,
    diamonds: 28,
    rareScrolls: 2,
    levelDropChance: 0.45,
  },
  {
    targetLevel: 15,
    successChance: 0.2,
    gold: 3500,
    diamonds: 35,
    rareScrolls: 3,
    levelDropChance: 0.5,
  },
] as const

/** The row for the attempt from `currentLevel` to the next one; null at the cap or out of range. */
export const getUpgradeStep = (currentLevel: number): UpgradeStep | null => {
  if (!Number.isInteger(currentLevel) || currentLevel < 0 || currentLevel >= MAX_ITEM_LEVEL) {
    return null
  }
  return UPGRADE_STEPS[currentLevel] ?? null
}

export const DISMANTLE_DIAMOND_REFUND_RATIO = 0.75

/** Chance that dismantling an eligible item also gives back one rare scroll (feature 010, R6). */
export const DISMANTLE_RARE_SCROLL_CHANCE = 0.25

/** From this level up, dismantling can give a rare scroll. */
export const DISMANTLE_SCROLL_MIN_LEVEL = 8

/** True when dismantling the item can give a rare scroll: +8 or higher, or legendary. */
export const isDismantleScrollEligible = (item: Pick<Item, "level" | "rarity">): boolean =>
  item.level >= DISMANTLE_SCROLL_MIN_LEVEL || item.rarity === "legendary"

const DISMANTLE_GOLD_BY_RARITY: Record<Rarity, number> = {
  common: 25,
  uncommon: 60,
  rare: 150,
  epic: 400,
  legendary: 1000,
}

export const dismantleBaseGold = (rarity: Rarity): number => DISMANTLE_GOLD_BY_RARITY[rarity]

export const dismantleLevelBonus = (level: number): number =>
  Math.round(DISMANTLE_GOLD_BY_RARITY.common * Math.pow(1.4, Math.max(0, level)))

export const computeDismantleRefund = (
  rarity: Rarity,
  level: number,
  investedDiamonds: number
): { gold: number; diamonds: number } => ({
  gold: dismantleBaseGold(rarity) + dismantleLevelBonus(level),
  diamonds: Math.floor(investedDiamonds * DISMANTLE_DIAMOND_REFUND_RATIO),
})
