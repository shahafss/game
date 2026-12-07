import { describe, it, expect } from "vitest"
import { bestStageTimeFor, withBestStageTime } from "@/data/bestStageTimes.rules"
import type { BestStageTimes } from "@/types/stages"

// Feature 035 (T001; contract C1, research R2): the best time per stage and difficulty.

/** Freezes the map and every per-stage entry, so a mutation throws in strict mode. */
const frozen = (times: BestStageTimes): BestStageTimes => {
  for (const entry of Object.values(times)) Object.freeze(entry)
  return Object.freeze(times)
}

describe("bestStageTimeFor", () => {
  it("is 0 on an empty map", () => {
    expect(bestStageTimeFor({}, "stage_1", "normal")).toBe(0)
  })

  it("is 0 when the stage has no time at that difficulty", () => {
    const times: BestStageTimes = { stage_1: { hard: 90_000 } }
    expect(bestStageTimeFor(times, "stage_1", "normal")).toBe(0)
  })

  it("is 0 for a stage with no entry", () => {
    const times: BestStageTimes = { stage_1: { normal: 90_000 } }
    expect(bestStageTimeFor(times, "stage_2", "normal")).toBe(0)
  })

  it("returns the stored time", () => {
    const times: BestStageTimes = { stage_1: { normal: 130_000, hard: 45_000 } }
    expect(bestStageTimeFor(times, "stage_1", "normal")).toBe(130_000)
    expect(bestStageTimeFor(times, "stage_1", "hard")).toBe(45_000)
  })
})

describe("withBestStageTime", () => {
  it("sets the first time on an empty map", () => {
    expect(withBestStageTime(frozen({}), "stage_1", "normal", 130_000)).toEqual({
      stage_1: { normal: 130_000 },
    })
  })

  it("adds a missing difficulty and keeps the other one", () => {
    const times = frozen({ stage_1: { normal: 130_000 } })
    expect(withBestStageTime(times, "stage_1", "hard", 60_000)).toEqual({
      stage_1: { normal: 130_000, hard: 60_000 },
    })
  })

  it("raises a stored time when the new one is longer", () => {
    const times = frozen({ stage_1: { normal: 130_000 } })
    expect(withBestStageTime(times, "stage_1", "normal", 240_000)).toEqual({
      stage_1: { normal: 240_000 },
    })
  })

  it("returns the same map when the new time equals the stored one", () => {
    const times = frozen({ stage_1: { normal: 130_000 } })
    expect(withBestStageTime(times, "stage_1", "normal", 130_000)).toBe(times)
  })

  it("returns the same map when the new time is lower", () => {
    const times = frozen({ stage_1: { normal: 130_000 } })
    expect(withBestStageTime(times, "stage_1", "normal", 90_000)).toBe(times)
  })

  it("returns the same map for a zero time", () => {
    const times = frozen({})
    expect(withBestStageTime(times, "stage_1", "normal", 0)).toBe(times)
  })

  it("returns the same map for a negative time", () => {
    const times = frozen({ stage_1: { normal: 130_000 } })
    expect(withBestStageTime(times, "stage_1", "hard", -5_000)).toBe(times)
  })

  it("keeps the other difficulty when raising one", () => {
    const times = frozen({ stage_1: { normal: 130_000, hard: 45_000 } })
    expect(withBestStageTime(times, "stage_1", "hard", 70_000)).toEqual({
      stage_1: { normal: 130_000, hard: 70_000 },
    })
  })

  it("keeps other stages when raising one", () => {
    const times = frozen({ stage_1: { normal: 130_000 }, stage_2: { hard: 240_000 } })
    expect(withBestStageTime(times, "stage_2", "normal", 30_000)).toEqual({
      stage_1: { normal: 130_000 },
      stage_2: { normal: 30_000, hard: 240_000 },
    })
  })

  it("never mutates the input map", () => {
    const times = frozen({ stage_1: { normal: 130_000 }, stage_2: { hard: 240_000 } })
    const raised = withBestStageTime(times, "stage_1", "normal", 200_000)
    expect(raised).not.toBe(times)
    expect(times).toEqual({ stage_1: { normal: 130_000 }, stage_2: { hard: 240_000 } })
  })
})
