import { describe, expect, it } from "vitest"
// Feature 010 T005 replaces the diamond-only brackets with the per-level table (spec FR-002), so
// the bracket-era upgrade expectations below are rewritten against it. The dismantle expectations
// are unchanged.
import {
  DISMANTLE_RARE_SCROLL_CHANCE,
  UPGRADE_STEPS,
  getUpgradeStep,
  isDismantleScrollEligible,
} from "@/data/upgrade.config"
import type { UpgradeStep } from "@/data/upgrade.config"
import { applyUpgradeRoll, dismantle } from "@/data/upgrade.rules"
import { createRng, deriveSeed } from "@/data/rng"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { Item, Rarity } from "@/types/item"

const buildItem = (level: number, investedDiamonds = 0, rarity: Rarity = "common"): Item =>
  createItem({ id: toItemId("test-item"), baseId: "dex_sword", rarity, level, investedDiamonds })

const TEST_SEED = "0123456789abcdef0123456789abcdef"

// The approved table, written out again from spec FR-002 so a typo in the config is caught.
const SPEC_TABLE: ReadonlyArray<
  readonly [
    target: number,
    success: number,
    gold: number,
    diamonds: number,
    scrolls: number,
    drop: number,
  ]
> = [
  [1, 1, 70, 0, 0, 0],
  [2, 1, 100, 0, 0, 0],
  [3, 1, 180, 0, 0, 0],
  [4, 0.9, 280, 0, 0, 0],
  [5, 0.8, 420, 0, 0, 0],
  [6, 0.7, 560, 2, 0, 0],
  [7, 0.6, 700, 4, 0, 0],
  [8, 0.55, 910, 6, 0, 0.15],
  [9, 0.5, 1120, 8, 0, 0.2],
  [10, 0.45, 1400, 11, 0, 0.25],
  [11, 0.4, 1750, 14, 1, 0.3],
  [12, 0.35, 2100, 18, 1, 0.35],
  [13, 0.3, 2450, 21, 2, 0.4],
  [14, 0.25, 2800, 28, 2, 0.45],
  [15, 0.2, 3500, 35, 3, 0.5],
]

describe("UPGRADE_STEPS", () => {
  it("has 15 rows equal to the spec table, row by row", () => {
    expect(UPGRADE_STEPS).toHaveLength(15)
    UPGRADE_STEPS.forEach((step, index) => {
      const [target, success, gold, diamonds, rareScrolls, drop] = SPEC_TABLE[index]
      expect(step).toEqual({
        targetLevel: target,
        successChance: success,
        gold,
        diamonds,
        rareScrolls,
        levelDropChance: drop,
      })
    })
  })

  it("matches the examples in the task text", () => {
    expect(UPGRADE_STEPS[9]).toEqual({
      targetLevel: 10,
      successChance: 0.45,
      gold: 1400,
      diamonds: 11,
      rareScrolls: 0,
      levelDropChance: 0.25,
    })
    expect(UPGRADE_STEPS[14]).toEqual({
      targetLevel: 15,
      successChance: 0.2,
      gold: 3500,
      diamonds: 35,
      rareScrolls: 3,
      levelDropChance: 0.5,
    })
  })

  it("getUpgradeStep returns the row for level + 1, and null at the cap or out of range", () => {
    for (let level = 0; level < 15; level++) {
      expect(getUpgradeStep(level)?.targetLevel).toBe(level + 1)
    }
    expect(getUpgradeStep(15)).toBeNull()
    expect(getUpgradeStep(-1)).toBeNull()
    expect(getUpgradeStep(16)).toBeNull()
  })
})

describe("upgrade roll", () => {
  it("always succeeds for the first three targets, even on the highest roll", () => {
    const outcome = applyUpgradeRoll(buildItem(1, 1), 0.999, 0)

    expect(outcome.success).toBe(true)
    expect(outcome.item.level).toBe(2)
    expect(outcome.item.investedDiamonds).toBe(1)
    expect(outcome.spent).toEqual({ gold: 100, diamonds: 0, rareScrolls: 0 })
  })

  it.each<[number, number, number, boolean, boolean, number]>([
    // level, success roll, drop roll, success, leveled down, expected level
    [3, 0.89, 0.0, true, false, 4],
    [3, 0.9, 0.0, false, false, 3],
    [5, 0.0, 0.0, true, false, 6],
    [6, 0.7, 0.0, false, false, 6],
    [7, 0.54, 0.0, true, false, 8],
    [7, 0.55, 0.14, false, true, 6],
    [7, 0.55, 0.15, false, false, 7],
    [9, 0.45, 0.24, false, true, 8],
    [9, 0.45, 0.25, false, false, 9],
    [14, 0.19, 0.99, true, false, 15],
    [14, 0.2, 0.49, false, true, 13],
    [14, 0.2, 0.5, false, false, 14],
  ])(
    "level %i with success roll %f and drop roll %f: success %s, leveled down %s, ends at %i",
    (level, successRoll, dropRoll, success, leveledDown, expectedLevel) => {
      const outcome = applyUpgradeRoll(buildItem(level, 3), successRoll, dropRoll)

      expect(outcome.success).toBe(success)
      expect(outcome.leveledDown).toBe(leveledDown)
      expect(outcome.item.level).toBe(expectedLevel)
    }
  )

  it("ends at L+1, L or L-1 only, never drops for targets up to +7, never goes below 6 (SC-003)", () => {
    for (let level = 0; level < 15; level++) {
      const step = UPGRADE_STEPS[level]
      const rolls = [0, step.successChance - 1e-9, step.successChance, 0.999]
      const dropRolls = [0, step.levelDropChance - 1e-9, step.levelDropChance, 0.999]
      for (const successRoll of rolls) {
        for (const dropRoll of dropRolls) {
          const outcome = applyUpgradeRoll(buildItem(level), Math.max(0, successRoll), dropRoll)
          expect([level - 1, level, level + 1]).toContain(outcome.item.level)
          if (step.targetLevel <= 7) expect(outcome.item.level).toBeGreaterThanOrEqual(level)
          if (outcome.item.level < level) {
            expect(step.targetLevel).toBeGreaterThanOrEqual(8)
            expect(outcome.item.level).toBeGreaterThanOrEqual(6)
          }
          expect(outcome.leveledDown).toBe(outcome.item.level < level)
        }
      }
    }
  })

  it("spends the step's three costs on success and on failure, and invests the diamonds", () => {
    for (let level = 0; level < 15; level++) {
      const step = UPGRADE_STEPS[level]
      const expectedSpent = {
        gold: step.gold,
        diamonds: step.diamonds,
        rareScrolls: step.rareScrolls,
      }
      const success = applyUpgradeRoll(buildItem(level, 5), 0, 0.999)
      const failure = applyUpgradeRoll(buildItem(level, 5), 0.999, 0.999)

      expect(success.success).toBe(true)
      expect(success.spent).toEqual(expectedSpent)
      expect(success.item.investedDiamonds).toBe(5 + step.diamonds)
      // The first three targets always succeed, so they have no failure to compare.
      if (step.successChance < 1) {
        expect(failure.success).toBe(false)
        expect(failure.spent).toEqual(expectedSpent)
        expect(failure.item.investedDiamonds).toBe(5 + step.diamonds)
      }
    }
  })

  it("keeps everything else about the item", () => {
    const item = buildItem(7, 2, "epic")

    const outcome = applyUpgradeRoll(item, 0.1, 0.5)

    expect(outcome.item).toEqual({ ...item, level: 8, investedDiamonds: 2 + 6 })
  })
})

// SC-002: observed success and level-drop rates are within 2 points of the table.
describe("upgrade rates over a large sample (SC-002)", () => {
  const ATTEMPTS = 20_000

  it.each(Array.from({ length: 15 }, (_, level) => level))(
    "level %i matches the table within 2 points",
    (level) => {
      const step = UPGRADE_STEPS[level]
      const rng = createRng(deriveSeed(TEST_SEED, "sc002:" + level))
      let successes = 0
      let failures = 0
      let drops = 0
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        const outcome = applyUpgradeRoll(buildItem(level), rng.next(), rng.next())
        if (outcome.success) successes++
        else {
          failures++
          if (outcome.leveledDown) drops++
        }
      }

      expect(Math.abs(successes / ATTEMPTS - step.successChance)).toBeLessThan(0.02)
      // The drop rate is a share of the failures; the test compares it per attempt.
      expect(
        Math.abs(drops / ATTEMPTS - (1 - step.successChance) * step.levelDropChance)
      ).toBeLessThan(0.02)
      if (failures > 1000 && step.levelDropChance > 0) {
        expect(Math.abs(drops / failures - step.levelDropChance)).toBeLessThan(0.02)
      }
    }
  )
})

// SC-005: expected total cost of a climb from +0. Reference: with p the success chance, d the
// level-drop chance and c the cost of one attempt, the expected cost T(L) to go from L-1 to L
// satisfies T(L) = c + (1 - p) * (d * T(L-1) + T(L)), so T(L) = (c + (1 - p) * d * T(L-1)) / p
// (a drop to L-2 has to climb back to L-1 first). The total to reach L is the sum of T(1)..T(L).
type Material = "gold" | "diamonds" | "rareScrolls"

const expectedCost = (material: Material, targetLevel: number): number => {
  let previousStepCost = 0
  let total = 0
  for (let index = 0; index < targetLevel; index++) {
    const step: UpgradeStep = UPGRADE_STEPS[index]
    const stepCost =
      (step[material] + (1 - step.successChance) * step.levelDropChance * previousStepCost) /
      step.successChance
    total += stepCost
    previousStepCost = stepCost
  }
  return total
}

describe("expected climb cost (SC-005)", () => {
  it("the Markov reference is about the spec's figures", () => {
    const reference = {
      to10: {
        gold: expectedCost("gold", 10),
        diamonds: expectedCost("diamonds", 10),
        rareScrolls: expectedCost("rareScrolls", 10),
      },
      to15: {
        gold: expectedCost("gold", 15),
        diamonds: expectedCost("diamonds", 15),
        rareScrolls: expectedCost("rareScrolls", 15),
      },
    }
    // The exact reference values (rounded), so a change to the table shows up here.
    expect(Math.round(reference.to10.gold)).toBe(11_455)
    expect(reference.to10.diamonds).toBeCloseTo(69.65, 2)
    expect(Math.round(reference.to15.gold)).toBe(166_983)
    expect(reference.to15.diamonds).toBeCloseTo(1_456.69, 2)
    expect(reference.to15.rareScrolls).toBeCloseTo(100.77, 2)
    expect(reference.to10.gold).toBeGreaterThan(10_500)
    expect(reference.to10.gold).toBeLessThan(11_500)
    expect(reference.to10.diamonds).toBeGreaterThan(66)
    expect(reference.to10.diamonds).toBeLessThan(74)
    expect(reference.to15.gold).toBeGreaterThan(158_650)
    expect(reference.to15.gold).toBeLessThan(175_350)
    expect(reference.to15.diamonds).toBeGreaterThan(1_387)
    expect(reference.to15.diamonds).toBeLessThan(1_533)
    expect(reference.to15.rareScrolls).toBeGreaterThan(95)
    expect(reference.to15.rareScrolls).toBeLessThan(105)
  })

  it("2,000 simulated climbs from +0 are within 5% of the reference", () => {
    const rng = createRng(deriveSeed(TEST_SEED, "sc005:climb"))
    const CLIMBS = 2_000
    const totals = { to10: { gold: 0, diamonds: 0 }, to15: { gold: 0, diamonds: 0, scrolls: 0 } }
    for (let climb = 0; climb < CLIMBS; climb++) {
      let item = buildItem(0)
      let gold = 0
      let diamonds = 0
      let scrolls = 0
      let reached10 = false
      while (item.level < 15) {
        const outcome = applyUpgradeRoll(item, rng.next(), rng.next())
        gold += outcome.spent.gold
        diamonds += outcome.spent.diamonds
        scrolls += outcome.spent.rareScrolls
        item = outcome.item
        if (item.level === 10 && !reached10) {
          reached10 = true
          totals.to10.gold += gold
          totals.to10.diamonds += diamonds
        }
      }
      totals.to15.gold += gold
      totals.to15.diamonds += diamonds
      totals.to15.scrolls += scrolls
    }

    const within = (observed: number, expected: number) =>
      Math.abs(observed / CLIMBS - expected) / expected < 0.05
    expect(within(totals.to10.gold, expectedCost("gold", 10))).toBe(true)
    expect(within(totals.to10.diamonds, expectedCost("diamonds", 10))).toBe(true)
    expect(within(totals.to15.gold, expectedCost("gold", 15))).toBe(true)
    expect(within(totals.to15.diamonds, expectedCost("diamonds", 15))).toBe(true)
    expect(within(totals.to15.scrolls, expectedCost("rareScrolls", 15))).toBe(true)
  })
})

// Feature 010 T010: `dismantle(item, scrollRoll)` also returns the rare scrolls. The gold and diamond
// expectations below are unchanged; only the extra `rareScrolls` field and the roll argument were added.
describe("dismantle refund", () => {
  // A roll that never gives a scroll, for the cases about gold and diamonds.
  const NO_SCROLL_ROLL = 0.99

  it("refunds gold by rarity plus a level bonus, and 75% of the invested diamonds rounded down", () => {
    // common 25 + round(25 * 1.4^0) = 50
    expect(dismantle(buildItem(0, 0), NO_SCROLL_ROLL)).toEqual({
      gold: 50,
      diamonds: 0,
      rareScrolls: 0,
    })
  })

  it("scales the gold with the level", () => {
    // rare 150 + round(25 * 1.4^5 = 134.4) = 284; floor(7 * 0.75 = 5.25) = 5
    expect(dismantle(buildItem(5, 7, "rare"), NO_SCROLL_ROLL)).toEqual({
      gold: 284,
      diamonds: 5,
      rareScrolls: 0,
    })
  })

  it("rounds the diamond refund down", () => {
    expect(dismantle(buildItem(2, 1), NO_SCROLL_ROLL).diamonds).toBe(0)
    expect(dismantle(buildItem(2, 4), NO_SCROLL_ROLL).diamonds).toBe(3)
  })

  it("refunds a legendary item at +10", () => {
    // 1000 + round(25 * 1.4^10 = 723.1) = 1723; floor(40 * 0.75) = 30
    expect(dismantle(buildItem(10, 40, "legendary"), NO_SCROLL_ROLL)).toEqual({
      gold: 1723,
      diamonds: 30,
      rareScrolls: 0,
    })
  })

  it("keeps today's gold formula up to +15", () => {
    for (let level = 0; level <= 15; level++) {
      const expectedGold = 25 + Math.round(25 * Math.pow(1.4, level))
      expect(dismantle(buildItem(level), NO_SCROLL_ROLL).gold).toBe(expectedGold)
    }
    // round(25 * 1.4^15) = 3,889
    expect(dismantle(buildItem(15), NO_SCROLL_ROLL).gold).toBe(25 + 3889)
  })
})

describe("dismantle rare scroll", () => {
  it("is eligible at +8 or higher, or for a legendary item", () => {
    expect(isDismantleScrollEligible(buildItem(7))).toBe(false)
    expect(isDismantleScrollEligible(buildItem(8))).toBe(true)
    expect(isDismantleScrollEligible(buildItem(15))).toBe(true)
    expect(isDismantleScrollEligible(buildItem(0, 0, "epic"))).toBe(false)
    expect(isDismantleScrollEligible(buildItem(0, 0, "legendary"))).toBe(true)
  })

  it("gives 1 scroll for an eligible item when the roll is below 25%", () => {
    expect(DISMANTLE_RARE_SCROLL_CHANCE).toBe(0.25)
    expect(dismantle(buildItem(8), 0).rareScrolls).toBe(1)
    expect(dismantle(buildItem(8), 0.249).rareScrolls).toBe(1)
    expect(dismantle(buildItem(8), 0.25).rareScrolls).toBe(0)
    expect(dismantle(buildItem(2, 0, "legendary"), 0.1).rareScrolls).toBe(1)
  })

  it("never gives a scroll for an ineligible item, whatever the roll", () => {
    expect(dismantle(buildItem(7, 0, "epic"), 0).rareScrolls).toBe(0)
    expect(dismantle(buildItem(0), 0).rareScrolls).toBe(0)
  })

  it("gives scrolls at about 25% over 20,000 seeded rolls", () => {
    const next = createRng(deriveSeed("0123456789abcdef0123456789abcdef", "dismantle")).next
    const item = buildItem(9)
    let scrolls = 0
    for (let attempt = 0; attempt < 20_000; attempt++) {
      scrolls += dismantle(item, next()).rareScrolls
    }
    expect(Math.abs(scrolls / 20_000 - 0.25)).toBeLessThan(0.02)
  })
})

describe("applyUpgradeRoll edge cases", () => {
  it("does not change the item it is given", () => {
    const item = Object.freeze({ ...buildItem(4, 2), baseStats: Object.freeze({ atk: 5 }) })
    expect(() => applyUpgradeRoll(item, 0.5, 0.5)).not.toThrow()
    expect(item.level).toBe(4)
    expect(item.investedDiamonds).toBe(2)
  })

  it("throws for an item at the maximum level (callers refuse it first)", () => {
    expect(() => applyUpgradeRoll(buildItem(15), 0.1, 0.1)).toThrow()
  })
})

describe("dismantle does not change the item", () => {
  it("leaves the item as it was", () => {
    const item = Object.freeze(buildItem(3, 2))
    expect(() => dismantle(item, 0.5)).not.toThrow()
  })
})
