import { describe, expect, it } from "vitest"
import { newestTier } from "@/data/gearRarity.rules"
import { stageWaveTable } from "@/data/materialDrops.rules"
import { RARITIES } from "@/types/item"
import type { Rarity } from "@/types/item"
import { gearPerHour, totalOf, wonRun } from "./helpers/frontierModel"

// Feature 013 T009 (research R3, R5; FR-010, FR-011, SC-002, SC-006): the gear progression on the
// frontier model (helpers/frontierModel.ts). The scarcity numbers are reported, not asserted.
const STAGES = Array.from({ length: 50 }, (_, index) => index + 1)
const ENTRY_STAGE: Record<Rarity, number> = {
  common: 1,
  uncommon: 8,
  rare: 15,
  epic: 30,
  legendary: 41,
}
const SLOT_COUNT = 7
// H7 = 1 + 1/2 + ... + 1/7: the expected number of drops to see all 7 equally likely slots is 7 x H7.
const HARMONIC_7 = Array.from({ length: SLOT_COUNT }, (_, index) => 1 / (index + 1)).reduce(
  (sum, term) => sum + term,
  0
)
const DROPS_TO_FILL_SET = SLOT_COUNT * HARMONIC_7
const REPORT_STAGES = [1, 8, 15, 20, 30, 41, 50]

/** Total rarity index of the drops of an hour: sum of items per hour x the tier's index. */
const rarityIndexPerHour = (stageNumber: number): number => {
  const perHour = gearPerHour(stageNumber)
  return RARITIES.reduce((sum, rarity, index) => sum + perHour[rarity] * index, 0)
}

describe("gear progression on the frontier (SC-002)", () => {
  it("has no item of a tier below its entry stage, and only common on stages 1-7", () => {
    for (const stage of STAGES) {
      const perHour = gearPerHour(stage)
      for (const rarity of RARITIES) {
        if (stage < ENTRY_STAGE[rarity]) {
          expect(perHour[rarity], `stage ${stage} ${rarity}`).toBe(0)
        }
      }
      if (stage <= 7) expect(perHour.common, `stage ${stage}`).toBeGreaterThan(0)
    }
  })

  it("never lowers the expected rarity index of an hour of drops from stage N to N+1", () => {
    for (let stage = 1; stage < 50; stage++) {
      expect(
        rarityIndexPerHour(stage + 1),
        `stage ${stage} -> ${stage + 1}`
      ).toBeGreaterThanOrEqual(rarityIndexPerHour(stage) - 1e-9)
    }
  })

  it("reports items per hour, hours to a full set of the newest tier and hours per legendary", () => {
    const lines = REPORT_STAGES.map((stage) => {
      const perHour = gearPerHour(stage)
      const tiers = RARITIES.filter((rarity) => perHour[rarity] > 0.0005)
        .map((rarity) => `${rarity} ${perHour[rarity].toFixed(1)}`)
        .join(", ")
      const newest = newestTier(stage)
      const hoursToSet = DROPS_TO_FILL_SET / perHour[newest]
      const hoursPerLegendary = perHour.legendary > 0 ? 1 / perHour.legendary : Infinity
      return (
        `stage ${stage}: newest ${newest}; items/h: ${tiers}; ` +
        `hours to a full ${newest} set ${hoursToSet.toFixed(2)}; ` +
        `hours per legendary ${Number.isFinite(hoursPerLegendary) ? hoursPerLegendary.toFixed(1) : "-"}`
      )
    })
    console.info(
      `gear scarcity (frontier model, 7 x H7 = ${DROPS_TO_FILL_SET.toFixed(2)})\n${lines.join("\n")}`
    )
    expect(lines).toHaveLength(REPORT_STAGES.length)
  })
})

describe("hard gear supply against normal (SC-006)", () => {
  it("gives a full hard run 1.5 times a full normal run's gear items, +-10%, on every stage", () => {
    for (const stage of STAGES) {
      const normal = totalOf(wonRun(stage, "normal").items)
      const hard = totalOf(wonRun(stage, "hard").items)
      const ratio = hard / normal
      expect(ratio, `stage ${stage}`).toBeGreaterThanOrEqual(1.5 * 0.9)
      expect(ratio, `stage ${stage}`).toBeLessThanOrEqual(1.5 * 1.1)
    }
  })

  it("never has more than 5 bosses in a wave, on either difficulty", () => {
    for (const stage of STAGES) {
      for (const difficulty of ["normal", "hard"] as const) {
        for (const definition of stageWaveTable(`stage_${stage}`, difficulty)) {
          expect(
            definition.bossCount,
            `stage ${stage} ${difficulty} wave ${definition.wave}`
          ).toBeLessThanOrEqual(5)
        }
      }
    }
  })
})
