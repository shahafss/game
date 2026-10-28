import { describe, expect, it } from "vitest"
import { waveSeconds } from "@/data/pacing.config"
import { HOURS_PER_DAY, scrollsPerHour, wonScrolls } from "./helpers/frontierModel"
import { scrollRankOdds } from "@/data/materialDrops.rules"
import { UPGRADE_STEPS } from "@/data/upgrade.config"
import type { ScrollRank } from "@/types/material"

// Feature 013 T015 (research R6; FR-014, FR-015, SC-003, SC-004): the pacing target on the three
// reference frontiers, on the shared frontier model (tests/unit/data/helpers/frontierModel.ts:
// per-stage wave length, 50% wins, a lost run's death wave uniform, 1 h of play a day).
// It replaces 012's pacing test (R18), which had a fixed 22 s wave and one frontier.
//
// The budget constants are fitted in research R6; a retune that leaves the targets, or the
// 5% bands around the fitted values, fails this test.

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

describe("the model's wave length (FR-014)", () => {
  it("is 22 s on stage 1, grows 0.2 s per stage and is 30 s from stage 41", () => {
    expect(waveSeconds(1)).toBe(22)
    expect(waveSeconds(5)).toBeCloseTo(22.8, 12)
    expect(waveSeconds(20)).toBeCloseTo(25.8, 12)
    expect(waveSeconds(41)).toBe(30)
    expect(waveSeconds(50)).toBe(30)
  })
})

describe("pacing at the three reference frontiers (FR-014, FR-015, SC-003)", () => {
  it("gives the first Low scroll on stage 1 in 45 minutes within 15%", () => {
    const minutes = 60 / rankPerHour(1, "low")
    expect(within(minutes, 45, 0.15)).toBe(true)
    // Within 5% of the fitted value (research R6: 45.0 min), so a retune is visible.
    expect(within(minutes, 45.0, 0.05)).toBe(true)
  })

  it("takes a common item on stage 5 with Low scrolls about 9 days to +10 and 75 days to +15", () => {
    const toTen = daysTo(5, "low", 10)
    const toFifteen = daysTo(5, "low", 15)
    expect(within(toTen, 9, 0.15)).toBe(true)
    expect(within(toFifteen, 75, 0.15)).toBe(true)
    expect(within(toTen, 9.3, 0.05)).toBe(true)
    expect(within(toFifteen, 79.6, 0.05)).toBe(true)
  })

  it("takes a rare item on stage 20 with Medium scrolls about 89 days to +15", () => {
    const days = daysTo(20, "medium", 15)
    expect(within(days, 89, 0.15)).toBe(true)
    expect(within(days, 91.5, 0.05)).toBe(true)
  })

  it("takes an epic item on stage 50 with High scrolls about 75 days to +15", () => {
    const days = daysTo(50, "high", 15)
    expect(within(days, 75, 0.15)).toBe(true)
    expect(within(days, 70.4, 0.05)).toBe(true)
  })

  it("reports the legendary chase on stage 50 with Highest scrolls (about 142 days, not asserted)", () => {
    const days = daysTo(50, "highest", 15)
    console.info(`legendary +15 with Highest scrolls on stage 50: ${days.toFixed(1)} days`)
    expect(days).toBeGreaterThan(0)
  })

  it("reports the scrolls per hour of research R6 (all ranks, not asserted)", () => {
    const stages = [1, 5, 10, 11, 20, 21, 30, 31, 40, 41, 50]
    console.info(
      "scrolls per hour: " +
        stages.map((stage) => `${stage}: ${scrollsPerHour(stage).toFixed(2)}`).join(", ")
    )
    expect(scrollsPerHour(1)).toBeGreaterThan(0)
  })
})

describe("scrolls per hour never fall from one stage to the next (SC-004)", () => {
  it("is at least as high on stage N+1 as on stage N, for N = 1..49", () => {
    for (let stage = 1; stage < 50; stage++) {
      const ratio = scrollsPerHour(stage + 1) / scrollsPerHour(stage)
      expect(ratio, `stage ${stage} to ${stage + 1}`).toBeGreaterThanOrEqual(1)
    }
  })
})

describe("the model itself", () => {
  it("gives 0.1303 scrolls to a full stage-1 run (the per-wave budget times 10 waves)", () => {
    expect(wonScrolls(1)).toBeCloseTo(0.1303, 9)
  })

  it("derives the mean scrolls to +10 and +15 from UPGRADE_STEPS (26.3 and 224.7, unchanged)", () => {
    expect(meanScrollsTo(10)).toBeCloseTo(26.3, 1)
    expect(meanScrollsTo(15)).toBeCloseTo(224.7, 1)
  })
})
