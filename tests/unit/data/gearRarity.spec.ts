import { describe, expect, it } from "vitest"
import {
  chestGearChance,
  gearRarityOdds,
  newestTier,
  newestTierShare,
  rollRarityFromOdds,
} from "@/data/gearRarity.rules"
import type { GearSource } from "@/data/gearRarity.rules"
import { RARITIES } from "@/types/item"
import type { Rarity } from "@/types/item"

// Feature 013 T007 (research R3; FR-008, FR-009, FR-010): gear rarity bands by stage.
const SOURCES: readonly GearSource[] = ["regular", "elite", "chest"]
const STAGES = [...Array.from({ length: 200 }, (_, index) => index + 1), 1000]
const ENTRY_STAGE: Record<Rarity, number> = {
  common: 1,
  uncommon: 8,
  rare: 15,
  epic: 30,
  legendary: 41,
}

const meanRarityIndex = (source: GearSource, stage: number): number => {
  const odds = gearRarityOdds(source, stage)
  return RARITIES.reduce((sum, rarity, index) => sum + odds[rarity] * index, 0)
}

const rarityIndexForDraw = (source: GearSource, stage: number, draw: number): number =>
  RARITIES.indexOf(rollRarityFromOdds(() => draw, gearRarityOdds(source, stage)))

describe("gearRarityOdds", () => {
  it("has five non-negative keys that sum to 1, memoized and frozen", () => {
    for (const source of SOURCES) {
      for (const stage of STAGES) {
        const odds = gearRarityOdds(source, stage)
        expect(Object.keys(odds).sort()).toEqual([...RARITIES].sort())
        let sum = 0
        for (const rarity of RARITIES) {
          expect(odds[rarity]).toBeGreaterThanOrEqual(0)
          sum += odds[rarity]
        }
        expect(Math.abs(sum - 1)).toBeLessThan(1e-12)
        expect(gearRarityOdds(source, stage)).toBe(odds)
        expect(Object.isFrozen(odds)).toBe(true)
      }
    }
  })

  it("has no tier below its entry stage and at most two non-legendary tiers", () => {
    for (const source of SOURCES) {
      for (let stage = 1; stage <= 200; stage++) {
        const odds = gearRarityOdds(source, stage)
        let nonLegendary = 0
        for (const rarity of RARITIES) {
          if (stage < ENTRY_STAGE[rarity]) expect(odds[rarity], `${source} ${stage}`).toBe(0)
          if (rarity !== "legendary" && odds[rarity] > 0) nonLegendary++
        }
        expect(nonLegendary).toBeLessThanOrEqual(2)
      }
    }
  })

  it("drops only common on stages 1-7, for every source", () => {
    for (const source of SOURCES) {
      for (let stage = 1; stage <= 7; stage++) {
        expect(gearRarityOdds(source, stage).common).toBe(1)
      }
    }
  })
})

describe("newest tier and its share", () => {
  it("names the newest tier by band", () => {
    for (const [stage, tier] of [
      [1, "common"],
      [7, "common"],
      [8, "uncommon"],
      [14, "uncommon"],
      [15, "rare"],
      [29, "rare"],
      [30, "epic"],
      [51, "epic"],
      [200, "epic"],
    ] as const) {
      expect(newestTier(stage), `stage ${stage}`).toBe(tier)
    }
  })

  it("ramps the share from 0.1 to 0.9 inside each band and holds it above 50", () => {
    expect(newestTierShare(1)).toBe(0)
    expect(newestTierShare(7)).toBe(0)
    expect(newestTierShare(8)).toBeCloseTo(0.1, 12)
    expect(newestTierShare(11)).toBeCloseTo(0.5, 12)
    expect(newestTierShare(14)).toBeCloseTo(0.9, 12)
    expect(newestTierShare(15)).toBeCloseTo(0.1, 12)
    expect(newestTierShare(29)).toBeCloseTo(0.9, 12)
    expect(newestTierShare(30)).toBeCloseTo(0.1, 12)
    expect(newestTierShare(50)).toBeCloseTo(0.9, 12)
    expect(newestTierShare(51)).toBeCloseTo(0.9, 12)
    expect(newestTierShare(200)).toBeCloseTo(0.9, 12)
  })

  it("gives regular kills the newest tier by the share and the tier below by the rest", () => {
    const odds = gearRarityOdds("regular", 20)
    expect(odds.rare).toBeCloseTo(0.3857, 4)
    expect(odds.uncommon).toBeCloseTo(0.6143, 4)
    expect(odds.legendary).toBe(0)
  })

  it("gives elites the share plus 0.3, scaled by what legendary leaves", () => {
    for (const stage of [8, 11, 20, 29, 41, 45, 50, 80]) {
      const odds = gearRarityOdds("elite", stage)
      const expectedNewest = Math.min(1, newestTierShare(stage) + 0.3) * (1 - odds.legendary)
      expect(odds[newestTier(stage)], `stage ${stage}`).toBeCloseTo(expectedNewest, 12)
    }
  })

  it("gives chests the newest tier for everything legendary leaves", () => {
    for (const stage of [1, 8, 20, 30, 41, 45, 50, 80]) {
      const odds = gearRarityOdds("chest", stage)
      expect(odds[newestTier(stage)], `stage ${stage}`).toBeCloseTo(1 - odds.legendary, 12)
    }
  })
})

describe("legendary", () => {
  it("is 0 below stage 41 for every source and always 0 for regular", () => {
    for (const source of SOURCES) {
      for (let stage = 1; stage <= 40; stage++) {
        expect(gearRarityOdds(source, stage).legendary).toBe(0)
      }
    }
    for (const stage of STAGES) expect(gearRarityOdds("regular", stage).legendary).toBe(0)
  })

  it("ramps linearly from stage 41 to 50 and holds beyond", () => {
    expect(gearRarityOdds("elite", 41).legendary).toBeCloseTo(0.0005, 12)
    expect(gearRarityOdds("elite", 50).legendary).toBeCloseTo(0.002, 12)
    expect(gearRarityOdds("elite", 200).legendary).toBeCloseTo(0.002, 12)
    expect(gearRarityOdds("chest", 41).legendary).toBeCloseTo(0.005, 12)
    expect(gearRarityOdds("chest", 50).legendary).toBeCloseTo(0.02, 12)
    expect(gearRarityOdds("chest", 200).legendary).toBeCloseTo(0.02, 12)
    expect(gearRarityOdds("chest", 45).legendary).toBeCloseTo(0.005 + (0.015 * 4) / 9, 12)
    expect(gearRarityOdds("elite", 45).legendary).toBeCloseTo(0.0005 + (0.0015 * 4) / 9, 12)
  })
})

describe("the ladder (ties allowed)", () => {
  it("has mean rarity regular <= elite <= chest on stages 1-50, regular < elite from 8", () => {
    for (let stage = 1; stage <= 50; stage++) {
      const regular = meanRarityIndex("regular", stage)
      const elite = meanRarityIndex("elite", stage)
      const chest = meanRarityIndex("chest", stage)
      expect(regular, `stage ${stage}`).toBeLessThanOrEqual(elite + 1e-12)
      expect(elite, `stage ${stage}`).toBeLessThanOrEqual(chest + 1e-12)
      if (stage >= 8) expect(regular, `stage ${stage}`).toBeLessThan(elite)
    }
  })
})

// Feature 015 T010: "feature 015: waves replaced by stage time". The chest chance reads the boss
// index (1, 2, 3) where it read the wave (10, 20, 30); the values are the same.
describe("chestGearChance", () => {
  it("is 25% for boss 1, 50% for boss 2, 75% for boss 3, and never above 1", () => {
    expect(chestGearChance(1)).toBe(0.25)
    expect(chestGearChance(2)).toBe(0.5)
    expect(chestGearChance(3)).toBe(0.75)
    expect(chestGearChance(0)).toBe(0.25)
    expect(chestGearChance(4)).toBe(1)
    for (let bossIndex = 0; bossIndex <= 500; bossIndex++) {
      expect(chestGearChance(bossIndex)).toBeLessThanOrEqual(1)
    }
  })
})

describe("rollRarityFromOdds", () => {
  const odds = { legendary: 0.1, epic: 0.1, rare: 0.1, uncommon: 0.1, common: 0.6 }

  it("draws exactly one number and checks legendary first", () => {
    let drawn = 0
    rollRarityFromOdds(() => {
      drawn++
      return 0.5
    }, odds)
    expect(drawn).toBe(1)
    for (const [draw, rarity] of [
      [0.05, "legendary"],
      [0.15, "epic"],
      [0.25, "rare"],
      [0.35, "uncommon"],
      [0.5, "common"],
    ] as const) {
      expect(rollRarityFromOdds(() => draw, odds)).toBe(rarity)
    }
  })

  it("never gives a lower rarity for the same draw on a higher stage (US1 scenario 3)", () => {
    // Same 3 x 1000 x 199 grid as before, but collected into one assertion: ~600k separate
    // expect calls made this test hit the 5 s timeout under full-suite load.
    const regressions: string[] = []
    for (const source of SOURCES) {
      for (let draw = 0; draw < 1; draw += 0.001) {
        let previous = rarityIndexForDraw(source, 1, draw)
        for (let stage = 2; stage <= 200; stage++) {
          const current = rarityIndexForDraw(source, stage, draw)
          if (current < previous) regressions.push(`${source} draw ${draw} stage ${stage}`)
          previous = current
        }
      }
    }
    expect(regressions).toEqual([])
  })
})
