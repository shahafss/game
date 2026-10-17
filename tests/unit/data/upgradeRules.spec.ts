import { describe, expect, it } from "vitest"
// Moved from useEnhancement.ts (feature 007 T009). The expectations were written against the old
// code (its upgradeItem and dismantleItem) and kept unchanged.
import { applyUpgradeRoll, dismantle } from "@/data/upgrade.rules"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { Item, Rarity } from "@/types/item"

const buildItem = (level: number, investedDiamonds = 0, rarity: Rarity = "common"): Item =>
  createItem({ id: toItemId("test-item"), baseId: "dex_sword", rarity, level, investedDiamonds })

const upgrade = applyUpgradeRoll

// Balance lock (SC-006). Brackets: levels 0-2 cost 1 and always succeed; 3-5 cost 2 at 90% with
// demotion; 6-8 cost 4 at 60% with demotion; level 9 costs 10 at 50% with demotion. A roll
// succeeds when it is strictly below the chance.
describe("upgrade roll", () => {
  it("always succeeds in the first bracket, even on the highest roll", () => {
    const outcome = upgrade(buildItem(1, 1), 0.999)

    expect(outcome.success).toBe(true)
    expect(outcome.item.level).toBe(2)
    expect(outcome.item.investedDiamonds).toBe(2)
    expect(outcome.diamondsSpent).toBe(1)
  })

  it.each<[number, number, number, boolean, number, number]>([
    // level, roll, cost, success, expected level, expected invested (starting at 3)
    [3, 0.89, 2, true, 4, 5],
    [3, 0.9, 2, false, 2, 5],
    [5, 0.0, 2, true, 6, 5],
    [6, 0.59, 4, true, 7, 7],
    [6, 0.6, 4, false, 5, 7],
    [8, 0.999, 4, false, 7, 7],
    [9, 0.49, 10, true, 10, 13],
    [9, 0.5, 10, false, 8, 13],
  ])(
    "level %i with roll %f: costs %i, success %s, ends at level %i with %i diamonds invested",
    (level, roll, cost, success, expectedLevel, expectedInvested) => {
      const outcome = upgrade(buildItem(level, 3), roll)

      expect(outcome.success).toBe(success)
      expect(outcome.leveledDown).toBe(!success)
      expect(outcome.diamondsSpent).toBe(cost)
      expect(outcome.item.level).toBe(expectedLevel)
      expect(outcome.item.investedDiamonds).toBe(expectedInvested)
    }
  )

  it("keeps everything else about the item", () => {
    const item = buildItem(4, 2, "epic")

    const outcome = upgrade(item, 0.1)

    expect(outcome.item).toEqual({ ...item, level: 5, investedDiamonds: 4 })
  })
})

describe("dismantle refund", () => {
  it("refunds gold by rarity plus a level bonus, and 75% of the invested diamonds rounded down", () => {
    // common 25 + round(25 * 1.4^0) = 50
    expect(dismantle(buildItem(0, 0))).toEqual({ gold: 50, diamonds: 0 })
  })

  it("scales the gold with the level", () => {
    // rare 150 + round(25 * 1.4^5 = 134.4) = 284; floor(7 * 0.75 = 5.25) = 5
    expect(dismantle(buildItem(5, 7, "rare"))).toEqual({ gold: 284, diamonds: 5 })
  })

  it("rounds the diamond refund down", () => {
    expect(dismantle(buildItem(2, 1)).diamonds).toBe(0)
    expect(dismantle(buildItem(2, 4)).diamonds).toBe(3)
  })

  it("refunds a legendary item at the top level", () => {
    // 1000 + round(25 * 1.4^10 = 723.1) = 1723; floor(40 * 0.75) = 30
    expect(dismantle(buildItem(10, 40, "legendary"))).toEqual({ gold: 1723, diamonds: 30 })
  })
})

describe("applyUpgradeRoll edge cases", () => {
  it("does not change the item it is given", () => {
    const item = Object.freeze({ ...buildItem(4, 2), baseStats: Object.freeze({ atk: 5 }) })
    expect(() => applyUpgradeRoll(item, 0.5)).not.toThrow()
    expect(item.level).toBe(4)
    expect(item.investedDiamonds).toBe(2)
  })

  it("never demotes below level 0 (the first bracket always succeeds anyway)", () => {
    const outcome = applyUpgradeRoll(buildItem(0), 0.999)
    expect(outcome.success).toBe(true)
    expect(outcome.item.level).toBe(1)
  })

  it("throws for an item at the maximum level (callers refuse it first)", () => {
    expect(() => applyUpgradeRoll(buildItem(10), 0.1)).toThrow()
  })
})

describe("dismantle does not change the item", () => {
  it("leaves the item as it was", () => {
    const item = Object.freeze(buildItem(3, 2))
    expect(() => dismantle(item)).not.toThrow()
  })
})
