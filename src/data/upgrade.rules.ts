// Upgrade and dismantle rules (feature 007, research R2). Pure: the roll comes in as a parameter
// (the game and the tests pass one, the server draws it), and the caller stores the result and
// charges the diamonds.
import { computeDismantleRefund, getUpgradeBracket } from "@/data/upgrade.config"
import type { Item } from "@/types/item"

export interface UpgradeRollResult {
  /** The item after the roll (a new object; the input is not changed). */
  item: Item
  success: boolean
  leveledDown: boolean
  diamondsSpent: number
}

/**
 * Applies one upgrade attempt to `item`. `roll` is in [0, 1) and succeeds when it is strictly below
 * the bracket's chance. A failure may demote the item by one level; the diamonds are spent either
 * way and count as invested. The caller has checked the item is below the maximum level and that
 * the player can pay `diamondsSpent`; at the maximum level this throws.
 */
export const applyUpgradeRoll = (item: Item, roll: number): UpgradeRollResult => {
  const bracket = getUpgradeBracket(item.level)
  if (!bracket) throw new Error(`Item at level ${item.level} cannot be upgraded`)

  const investedDiamonds = item.investedDiamonds + bracket.diamondCost
  if (roll < bracket.successChance) {
    return {
      item: { ...item, level: item.level + 1, investedDiamonds },
      success: true,
      leveledDown: false,
      diamondsSpent: bracket.diamondCost,
    }
  }

  const leveledDown = bracket.demoteOnFailure && item.level > 0
  return {
    item: { ...item, level: leveledDown ? item.level - 1 : item.level, investedDiamonds },
    success: false,
    leveledDown,
    diamondsSpent: bracket.diamondCost,
  }
}

/** The gold and diamonds a dismantled item gives back. */
export const dismantle = (item: Item): { gold: number; diamonds: number } =>
  computeDismantleRefund(item.rarity, item.level, item.investedDiamonds)
