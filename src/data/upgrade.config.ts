import type { Rarity } from "@/types/item"
import { MAX_ITEM_LEVEL } from "@/types/item"

export interface UpgradeBracket {
  fromLevelInclusive: number
  toLevelInclusive: number
  diamondCost: number
  successChance: number
  demoteOnFailure: boolean
}

export const UPGRADE_BRACKETS: readonly UpgradeBracket[] = [
  {
    fromLevelInclusive: 0,
    toLevelInclusive: 2,
    diamondCost: 1,
    successChance: 1.0,
    demoteOnFailure: false,
  },
  {
    fromLevelInclusive: 3,
    toLevelInclusive: 5,
    diamondCost: 2,
    successChance: 0.9,
    demoteOnFailure: true,
  },
  {
    fromLevelInclusive: 6,
    toLevelInclusive: 8,
    diamondCost: 4,
    successChance: 0.6,
    demoteOnFailure: true,
  },
  {
    fromLevelInclusive: 9,
    toLevelInclusive: 9,
    diamondCost: 10,
    successChance: 0.5,
    demoteOnFailure: true,
  },
] as const

const resolveBracket = (currentLevel: number): UpgradeBracket | null => {
  if (currentLevel < 0 || currentLevel >= MAX_ITEM_LEVEL) return null
  for (const bracket of UPGRADE_BRACKETS) {
    if (currentLevel >= bracket.fromLevelInclusive && currentLevel <= bracket.toLevelInclusive) {
      return bracket
    }
  }
  return null
}

export const getUpgradeBracket = (currentLevel: number): UpgradeBracket | null =>
  resolveBracket(currentLevel)

export const diamondCostForUpgrade = (currentLevel: number): number =>
  resolveBracket(currentLevel)?.diamondCost ?? 0

export const getSuccessChance = (currentLevel: number): number =>
  resolveBracket(currentLevel)?.successChance ?? 0

export const canUpgradeLevel = (currentLevel: number): boolean =>
  resolveBracket(currentLevel) !== null

export const DISMANTLE_DIAMOND_REFUND_RATIO = 0.75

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
