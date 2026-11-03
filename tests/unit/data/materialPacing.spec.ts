import { describe, expect, it } from "vitest"
import {
  HOURS_PER_DAY,
  materialsPerHour,
  scrollsPerHour,
  wonScrolls,
} from "./helpers/frontierModel"
import {
  BASELINE_DAY_ANCHORS,
  BASELINE_MINUTES_TO_FIRST_LOW_SCROLL,
  PACING_BASELINE,
} from "./fixtures/pacingBaseline"
import {
  MATERIAL_BUDGET_PER_MINUTE_STAGE_1,
  MATERIAL_CURVE_GAIN,
  MATERIAL_CURVE_LEVELLING,
} from "@/data/materialDrops.config"
import { chestMaterialChance, materialDropScales, scrollRankOdds } from "@/data/materialDrops.rules"
import { BOSS_COUNT, bossTimesMs } from "@/data/stages.config"
import { UPGRADE_STEPS } from "@/data/upgrade.config"
import type { DropMaterialKind, ScrollRank } from "@/types/material"
import type { Difficulty } from "@/types/stages"

// Feature 013 T015 (research R6; FR-014, FR-015, SC-003, SC-004), rewritten by feature 015 T013
// (research R9; FR-044, FR-046, SC-007; reason: "feature 015: waves replaced by stage time"): the
// pacing target on the time-based frontier model (tests/unit/data/helpers/frontierModel.ts: 50%
// wins, a lost run's death time uniform, boss fights of 45 s, 1 h of play a day). The reference is
// the baseline of T002 (fixtures/pacingBaseline.ts), the wave model's values before the cut-over.
// It replaces the wave-length case ("the model's wave length", waveSeconds, removed in T012).
//
// The budget constants are fitted in T013; a retune that leaves the targets, or the 5% bands
// around the fitted values, fails this test.

const BASELINE_STAGES = [1, 10, 20, 30, 40, 50]
const KINDS: DropMaterialKind[] = ["scroll", "stone", "purity"]
const PER_HOUR_KEYS = {
  scroll: "scrollsPerHour",
  stone: "stonesPerHour",
  purity: "purityPerHour",
} as const

/** Mean scrolls to climb from +0 to `target` (R6): U(L) = (c(L) + (1 - p) d U(L - 1)) / p, summed. */
const meanScrollsTo = (target: number): number => {
  let total = 0
  let previous = 0
  for (let level = 1; level <= target; level++) {
    const step = UPGRADE_STEPS[level - 1]
    const climb =
      (step.scrolls + (1 - step.successChance) * step.levelDropChance * previous) /
      step.successChance
    total += climb
    previous = climb
  }
  return total
}

/** Scrolls of one rank per hour of frontier play. */
const rankPerHour = (stageNumber: number, rank: ScrollRank): number =>
  scrollsPerHour(stageNumber) * scrollRankOdds(stageNumber)[rank]

/** Days to reach `target` with scrolls of the rank, at HOURS_PER_DAY of play. */
const daysTo = (stageNumber: number, rank: ScrollRank, target: number): number =>
  meanScrollsTo(target) / (rankPerHour(stageNumber, rank) * HOURS_PER_DAY)

/** True when `value` is within `tolerance` (a fraction) of `target`. */
const within = (value: number, target: number, tolerance: number): boolean =>
  Math.abs(value - target) / target <= tolerance

describe("the fitted constants (T013)", () => {
  it("are pinned within 5% (a retune must be deliberate)", () => {
    expect(within(MATERIAL_BUDGET_PER_MINUTE_STAGE_1.scroll, 0.03226, 0.05)).toBe(true)
    expect(within(MATERIAL_BUDGET_PER_MINUTE_STAGE_1.stone, 0.01971, 0.05)).toBe(true)
    expect(within(MATERIAL_BUDGET_PER_MINUTE_STAGE_1.purity, 0.003943, 0.05)).toBe(true)
    expect(within(MATERIAL_CURVE_GAIN, 15, 0.05)).toBe(true)
    expect(within(MATERIAL_CURVE_LEVELLING, 38.75, 0.05)).toBe(true)
  })
})

describe("pacing at the three reference frontiers against the baseline (FR-044, SC-007)", () => {
  it("gives the first Low scroll on stage 1 in 45 minutes within 10%", () => {
    const minutes = 60 / rankPerHour(1, "low")
    expect(within(minutes, 45, 0.1)).toBe(true)
    expect(within(minutes, BASELINE_MINUTES_TO_FIRST_LOW_SCROLL, 0.1)).toBe(true)
  })

  it("matches the 013 day-anchors within 10% of the baseline", () => {
    expect(
      within(daysTo(5, "low", 10), BASELINE_DAY_ANCHORS.stage5LowTo10, 0.1),
      "stage 5 Low to +10"
    ).toBe(true)
    expect(
      within(daysTo(5, "low", 15), BASELINE_DAY_ANCHORS.stage5LowTo15, 0.1),
      "stage 5 Low to +15"
    ).toBe(true)
    expect(
      within(daysTo(20, "medium", 15), BASELINE_DAY_ANCHORS.stage20MediumTo15, 0.1),
      "stage 20 Medium to +15"
    ).toBe(true)
    expect(
      within(daysTo(50, "high", 15), BASELINE_DAY_ANCHORS.stage50HighTo15, 0.1),
      "stage 50 High to +15"
    ).toBe(true)
  })

  it("reports the legendary chase on stage 50 with Highest scrolls (not asserted)", () => {
    const days = daysTo(50, "highest", 15)
    console.info(`legendary +15 with Highest scrolls on stage 50: ${days.toFixed(1)} days`)
    expect(days).toBeGreaterThan(0)
  })

  it.each(BASELINE_STAGES)(
    "stage %s: scrolls, stones and purity per hour are within 10% of the baseline",
    (stage) => {
      for (const kind of KINDS) {
        const baseline = PACING_BASELINE[stage][PER_HOUR_KEYS[kind]]
        const modelled = materialsPerHour(kind, stage)
        expect(within(modelled, baseline, 0.1), `${kind}: ${modelled} vs ${baseline}`).toBe(true)
      }
    }
  )

  it("reports the scrolls per hour next to the baseline (not asserted)", () => {
    console.info(
      "scrolls per hour (time model / baseline): " +
        BASELINE_STAGES.map(
          (stage) =>
            `${stage}: ${scrollsPerHour(stage).toFixed(2)} / ${PACING_BASELINE[stage].scrollsPerHour}`
        ).join(", ")
    )
    expect(scrollsPerHour(1)).toBeGreaterThan(0)
  })
})

describe("materials per hour never fall from one stage to the next (SC-004)", () => {
  it("is at least as high on stage N+1 as on stage N, for N = 1..49, for every kind", () => {
    for (const kind of KINDS) {
      for (let stage = 1; stage < 50; stage++) {
        const ratio = materialsPerHour(kind, stage + 1) / materialsPerHour(kind, stage)
        expect(ratio, `${kind}: stage ${stage} to ${stage + 1}`).toBeGreaterThanOrEqual(1)
      }
    }
  })
})

describe("boss chests keep below the chance limit (plan review suggestion)", () => {
  it("never reach min(1, ...) on stages 1-50, normal and hard, for any kind", () => {
    for (let stage = 1; stage <= 50; stage++) {
      for (const difficulty of ["normal", "hard"] as Difficulty[]) {
        const scales = materialDropScales(stage, difficulty, 1)
        for (const kind of KINDS) {
          for (let bossIndex = 0; bossIndex < BOSS_COUNT; bossIndex++) {
            const chance = chestMaterialChance(scales, kind, bossTimesMs(stage)[bossIndex], stage)
            expect(
              chance,
              `${kind} stage ${stage} ${difficulty} boss ${bossIndex + 1}`
            ).toBeLessThan(1)
          }
        }
      }
    }
  })
})

describe("the model itself", () => {
  it("gives a full stage-1 run about 0.53 scrolls (the per-minute budget times 15 minutes, chests in)", () => {
    // wonScrolls counts a won run's kills, small chests and boss chests: the budget exactly.
    const budget = MATERIAL_BUDGET_PER_MINUTE_STAGE_1.scroll * 15
    expect(Math.abs(wonScrolls(1) / budget - 1)).toBeLessThan(1e-3)
  })

  it("derives the mean scrolls to +10 and +15 from UPGRADE_STEPS (26.3 and 224.7, unchanged)", () => {
    expect(meanScrollsTo(10)).toBeCloseTo(26.3, 1)
    expect(meanScrollsTo(15)).toBeCloseTo(224.7, 1)
  })
})
