// Upgrade and dismantle rules (feature 007, research R2; two rolls and the per-level table in
// feature 010). Pure: the rolls come in as parameters (the game and the tests pass them, the server
// draws them), and the caller stores the result and charges the cost.
import { scrollMaterialFor } from "@/data/materials.rules"
import { computeDismantleRefund, getUpgradeStep } from "@/data/upgrade.config"
import type { Item } from "@/types/item"
import type { MaterialId } from "@/types/material"

/** What one attempt costs, whether it succeeds or fails. */
export interface UpgradeCost {
  gold: number
  diamonds: number
  /** How many scrolls of `scrollMaterial` the attempt costs. */
  scrolls: number
  /** The scroll rank the item's rarity needs (feature 012, research R5). */
  scrollMaterial: MaterialId
}

export interface UpgradeRollResult {
  /** The item after the roll (a new object; the input is not changed). */
  item: Item
  success: boolean
  leveledDown: boolean
  spent: UpgradeCost
}

/**
 * Applies one upgrade attempt to `item`. `successRoll` and `dropRoll` are in [0, 1). The attempt
 * succeeds when `successRoll` is strictly below the step's chance. On a failure the item drops one
 * level when the step has a level-drop chance and `dropRoll` is strictly below it. The cost is spent
 * either way, and its diamonds count as invested. The caller has checked the item is below the
 * maximum level and that the player can pay `spent`; at the maximum level this throws.
 */
export const applyUpgradeRoll = (
  item: Item,
  successRoll: number,
  dropRoll: number
): UpgradeRollResult => {
  const step = getUpgradeStep(item.level)
  if (!step) throw new Error(`Item at level ${item.level} cannot be upgraded`)

  const spent: UpgradeCost = {
    gold: step.gold,
    diamonds: step.diamonds,
    scrolls: step.scrolls,
    scrollMaterial: scrollMaterialFor(item.rarity),
  }
  const investedDiamonds = item.investedDiamonds + step.diamonds
  if (successRoll < step.successChance) {
    return {
      item: { ...item, level: item.level + 1, investedDiamonds },
      success: true,
      leveledDown: false,
      spent,
    }
  }

  const leveledDown = step.levelDropChance > 0 && dropRoll < step.levelDropChance
  return {
    item: { ...item, level: leveledDown ? item.level - 1 : item.level, investedDiamonds },
    success: false,
    leveledDown,
    spent,
  }
}

/** What a dismantled item gives back: gold and diamonds only (FR-019a, no scroll or stone). */
export interface DismantleRefund {
  gold: number
  diamonds: number
}

/** The refund for dismantling `item`. */
export const dismantle = (item: Item): DismantleRefund =>
  computeDismantleRefund(item.rarity, item.level, item.investedDiamonds)
