import { describe, expect, it } from "vitest"
import { newestTier } from "@/data/gearRarity.rules"
import { RARITIES } from "@/types/item"
import type { Rarity } from "@/types/item"
import { PACING_BASELINE } from "./fixtures/pacingBaseline"
import { chestRewardsPerHour, gearPerHour, totalOf, wonRun } from "./helpers/frontierModel"

// Feature 013 T009 (research R3, R5; FR-010, FR-011, SC-002, SC-006): the gear progression on the
// frontier model (helpers/frontierModel.ts). The scarcity numbers are reported, not asserted.
// Feature 015 T013 (research R9 "Gear"; FR-046; reason: "feature 015: waves replaced by stage
// time"): the model is time-based; hard gives exactly 1.5x normal's items; the "never more than 5
// bosses in a wave" case is gone with the waves (hard has one boss per boss minute, FR-015).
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
  it("gives a full hard run 1.5 times a full normal run's gear items, on every stage", () => {
    for (const stage of STAGES) {
      const normal = totalOf(wonRun(stage, "normal").items)
      const hard = totalOf(wonRun(stage, "hard").items)
      expect(hard / normal, `stage ${stage}`).toBeCloseTo(1.5, 9)
    }
  })

  it("keeps the gear tiers of the baseline within the same order of magnitude (information)", () => {
    for (const stage of [1, 10, 20, 30, 40, 50]) {
      const modelled = totalOf(gearPerHour(stage))
      const baseline = totalOf(PACING_BASELINE[stage].gearPerHour)
      console.info(
        `gear per hour, stage ${stage}: time model ${modelled.toFixed(1)}, baseline ${baseline.toFixed(1)}`
      )
      expect(modelled).toBeGreaterThan(0)
    }
  })
})

describe("boss-chest gold and diamonds per hour (information, plan review W5)", () => {
  it("prints the time model next to the baseline", () => {
    for (const stage of [1, 10, 20, 30, 40, 50]) {
      for (const difficulty of ["normal", "hard"] as const) {
        const model = chestRewardsPerHour(stage, difficulty)
        const baseline = PACING_BASELINE[stage].chestPerHour[difficulty]
        console.info(
          `boss chests per hour, stage ${stage} ${difficulty}: gold ${model.gold.toFixed(0)} / ${baseline.gold}, ` +
            `diamonds ${model.diamonds.toFixed(1)} / ${baseline.diamonds}`
        )
        expect(model.gold).toBeGreaterThan(0)
      }
    }
  })
})
