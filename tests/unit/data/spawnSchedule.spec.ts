import { describe, expect, it } from "vitest"
import { createRng } from "@/data/rng"
import {
  BASE_SPAWN_RATE,
  HARD_DENSITY,
  MAX_BATCH,
  SEGMENTS,
  SPAWN_RATE_GROWTH,
  compositionAt,
  densityOf,
  pickArchetype,
  scheduledSpawnsBy,
  slotsPerDraw,
  spawnRateAt,
  swarmerGroupSize,
} from "@/data/spawnSchedule.rules"
import { REGULAR_ARCHETYPES, stageCountMultiplier } from "@/data/enemies.config"
import type { RegularArchetype } from "@/data/enemies.config"
import {
  FEATURED_WEIGHT,
  MEAN_SWARMER_GROUP,
  SWARMER_GROUP_MAX,
  SWARMER_GROUP_MIN,
} from "@/data/enemyTypes.config"
import { featuredTypes } from "@/data/featuredTypes.rules"

// Feature 015 T004 (research R3; FR-005, FR-006, FR-008, FR-017).
const STAGE_LENGTH_MS = 900_000
const SEED = "0123456789abcdef0123456789abcdef"

/** The unfloored closed form of research R3, for the hard check. */
const unflooredNormal = (stage: number, timeMs: number): number => {
  const seconds = timeMs / 1000
  const lengthSeconds = STAGE_LENGTH_MS / 1000
  return (
    BASE_SPAWN_RATE *
    stageCountMultiplier(stage) *
    (seconds + (SPAWN_RATE_GROWTH * seconds * seconds) / (2 * lengthSeconds))
  )
}

describe("constants", () => {
  it("pins the tuning", () => {
    expect(BASE_SPAWN_RATE).toBe(1.2)
    expect(SPAWN_RATE_GROWTH).toBe(2)
    expect(HARD_DENSITY).toBe(2.5)
    expect(MAX_BATCH).toBe(5)
    expect(densityOf("normal")).toBe(1)
    expect(densityOf("hard")).toBe(2.5)
  })
})

describe("scheduledSpawnsBy", () => {
  it("gives 2160 regular enemies for a full normal run on stage 1", () => {
    expect(scheduledSpawnsBy(1, "normal", STAGE_LENGTH_MS)).toBe(2160)
  })

  it("gives 5400 on stage 39 and later (the count multiplier cap)", () => {
    expect(scheduledSpawnsBy(39, "normal", STAGE_LENGTH_MS)).toBe(5400)
    expect(scheduledSpawnsBy(50, "normal", STAGE_LENGTH_MS)).toBe(5400)
  })

  it("gives hard floor(2.5 x the unfloored normal count)", () => {
    for (const stage of [1, 10, 25, 39, 50]) {
      for (const timeMs of [60_000, 450_000, STAGE_LENGTH_MS]) {
        expect(scheduledSpawnsBy(stage, "hard", timeMs), `${stage} @ ${timeMs}`).toBe(
          Math.floor(2.5 * unflooredNormal(stage, timeMs) + 1e-6)
        )
      }
    }
  })

  it("is 0 at t = 0 and never falls over 100 ms steps", () => {
    for (const difficulty of ["normal", "hard"] as const) {
      expect(scheduledSpawnsBy(1, difficulty, 0)).toBe(0)
      let previous = 0
      for (let timeMs = 0; timeMs <= STAGE_LENGTH_MS; timeMs += 100) {
        const count = scheduledSpawnsBy(20, difficulty, timeMs)
        expect(count).toBeGreaterThanOrEqual(previous)
        expect(Number.isInteger(count)).toBe(true)
        previous = count
      }
    }
  })
})

describe("spawnRateAt", () => {
  it("rises from 1.2 to 3.6 enemies a second on stage 1 normal", () => {
    expect(spawnRateAt(1, "normal", 0)).toBeCloseTo(1.2, 12)
    expect(spawnRateAt(1, "normal", STAGE_LENGTH_MS)).toBeCloseTo(3.6, 12)
  })

  it("multiplies by the stage count multiplier and the hard density", () => {
    expect(spawnRateAt(39, "hard", 0)).toBeCloseTo(1.2 * 2.5 * 2.5, 12)
  })
})

describe("compositionAt", () => {
  const weights = (stage: number, timeMs: number): Record<string, number> =>
    Object.fromEntries(compositionAt(stage, timeMs).map((entry) => [entry.archetype, entry.weight]))

  it("follows the time bands on stage 1", () => {
    expect(weights(1, 0)).toEqual({ grunt: 100 })
    expect(weights(1, 59_999)).toEqual({ grunt: 100 })
    expect(weights(1, 60_000)).toEqual({ grunt: 70, runner: 30 })
    expect(weights(1, 179_999)).toEqual({ grunt: 70, runner: 30 })
    expect(weights(1, 180_000)).toEqual({ grunt: 55, runner: 30, brute: 15 })
    expect(weights(1, 359_999)).toEqual({ grunt: 55, runner: 30, brute: 15 })
    // feature 016: the caster is replaced by the Shaman and leaves the base band (FR-002)
    expect(weights(1, 360_000)).toEqual({ grunt: 40, runner: 30, brute: 20 })
    expect(weights(1, STAGE_LENGTH_MS)).toEqual({ grunt: 40, runner: 30, brute: 20 })
  })

  it("never contains an elite or a boss", () => {
    for (const timeMs of [0, 60_000, 180_000, 360_000]) {
      for (const entry of compositionAt(50, timeMs)) {
        // feature 016: featured special types join the mix, but only regular types
        expect(REGULAR_ARCHETYPES).toContain(entry.archetype)
      }
    }
  })

  it("returns the same array object for the same band", () => {
    expect(compositionAt(1, 10_000)).toBe(compositionAt(1, 50_000))
    expect(compositionAt(1, 400_000)).toBe(compositionAt(1, 800_000))
    expect(compositionAt(1, 10_000)).not.toBe(compositionAt(1, 70_000))
  })
})

// FR-049: replaces waves.spec.ts "leaves out a type before its start stage (test-only table)",
// which called compositionForWave(stage, wave, table). Feature 016 T013: the start-stage table is
// real now and featured types replace the `startStage` parameter, so the test table is gone; the
// real stages and minutes decide where a type joins the mix.
describe("compositionAt featured types", () => {
  const SPECIALS: readonly string[] = ["swarmer", "shaman", "bomber", "shieldbearer", "splitter"]
  const archetypesOn = (stageNumber: number, timeMs: number): string[] =>
    compositionAt(stageNumber, timeMs).map((entry) => entry.archetype)

  it("has grunt, runner and brute from stage 1 and never a caster", () => {
    expect(archetypesOn(1, 400_000)).toEqual(expect.arrayContaining(["grunt", "runner", "brute"]))
    for (const stageNumber of [1, 20, 50]) {
      expect(archetypesOn(stageNumber, 400_000)).not.toContain("caster")
    }
  })

  it("holds no special type on stages 1 and 2 at any minute", () => {
    for (const stageNumber of [1, 2]) {
      for (let timeMs = 0; timeMs <= STAGE_LENGTH_MS; timeMs += 30_000) {
        for (const archetype of archetypesOn(stageNumber, timeMs)) {
          expect(SPECIALS).not.toContain(archetype)
        }
      }
    }
  })

  it("adds the swarmer on stage 3 at 06:00 with weight 1.5", () => {
    expect(archetypesOn(3, 359_999)).not.toContain("swarmer")
    const entry = compositionAt(3, 360_000).find((candidate) => candidate.archetype === "swarmer")
    expect(entry?.weight).toBe(1.5)
    expect(entry?.weight).toBe(FEATURED_WEIGHT.swarmer)
  })

  it("adds swarmer 02:00, shaman 03:00 and bomber 06:00 on stage 9", () => {
    expect(archetypesOn(9, 119_999)).not.toContain("swarmer")
    expect(archetypesOn(9, 120_000)).toContain("swarmer")
    expect(archetypesOn(9, 179_999)).not.toContain("shaman")
    expect(archetypesOn(9, 180_000)).toContain("shaman")
    expect(archetypesOn(9, 359_999)).not.toContain("bomber")
    expect(archetypesOn(9, 360_000)).toContain("bomber")
  })

  it("never holds an unfeatured unlocked type (stage 14 has no shaman or splitter)", () => {
    const featured = featuredTypes(14).map((entry) => entry.archetype)
    expect(featured).not.toContain("shaman")
    for (const timeMs of [0, 120_000, 400_000, STAGE_LENGTH_MS]) {
      expect(archetypesOn(14, timeMs)).not.toContain("shaman")
      expect(archetypesOn(14, timeMs)).not.toContain("splitter")
    }
  })

  it("returns frozen results, identical across calls in the same segment", () => {
    for (const [stageNumber, timeMs] of [
      [1, 10_000],
      [9, 130_000],
      [20, 500_000],
    ]) {
      expect(Object.isFrozen(compositionAt(stageNumber, timeMs))).toBe(true)
    }
    expect(compositionAt(9, 130_000)).toBe(compositionAt(9, 170_000))
    expect(compositionAt(9, 130_000)).not.toBe(compositionAt(9, 190_000))
  })

  it("returns the same reference on a cached call", () => {
    const first = compositionAt(2, 400_000)
    expect(compositionAt(2, 400_000)).toBe(first)
    expect(compositionAt(16, 700_000)).toBe(compositionAt(16, 700_000))
  })

  it("does not change a stage's mix with another stage's calls", () => {
    compositionAt(3, 400_000)
    expect(archetypesOn(2, 400_000)).not.toContain("swarmer")
  })
})

// Feature 016 T012 (research R5; FR-004, FR-014).
describe("swarmerGroupSize", () => {
  it("draws exactly one number and stays in 8..12", () => {
    let draws = 0
    const counting = (): number => {
      draws += 1
      return 0.5
    }
    const size = swarmerGroupSize(counting)
    expect(draws).toBe(1)
    expect(size).toBeGreaterThanOrEqual(SWARMER_GROUP_MIN)
    expect(size).toBeLessThanOrEqual(SWARMER_GROUP_MAX)
  })

  it("covers every value over a seeded run, and averages the mean group", () => {
    const rng = createRng(SEED).next
    const seen = new Set<number>()
    let total = 0
    const draws = 5_000
    for (let draw = 0; draw < draws; draw++) {
      const size = swarmerGroupSize(rng)
      seen.add(size)
      total += size
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([8, 9, 10, 11, 12])
    expect(Math.abs(total / draws - MEAN_SWARMER_GROUP)).toBeLessThan(0.1)
  })
})

describe("slotsPerDraw", () => {
  it("gives the swarmer 10 slots and every other type 1", () => {
    expect(slotsPerDraw("swarmer")).toBe(10)
    for (const archetype of REGULAR_ARCHETYPES) {
      if (archetype !== "swarmer") expect(slotsPerDraw(archetype)).toBe(1)
    }
  })
})

describe("pickArchetype", () => {
  it("draws exactly one number", () => {
    let draws = 0
    const counting = (): number => {
      draws += 1
      return 0.5
    }
    pickArchetype(compositionAt(1, 400_000), counting)
    expect(draws).toBe(1)
  })

  it("follows the weights over 100,000 seeded picks within 1 point", () => {
    const composition = compositionAt(1, 400_000)
    const rng = createRng(SEED).next
    const counts = Object.fromEntries(
      REGULAR_ARCHETYPES.map((archetype) => [archetype, 0])
    ) as Record<RegularArchetype, number>
    const picks = 100_000
    for (let pick = 0; pick < picks; pick++) counts[pickArchetype(composition, rng)] += 1
    const totalWeight = composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of composition) {
      const expectedShare = (100 * entry.weight) / totalWeight
      expect(Math.abs((100 * counts[entry.archetype]) / picks - expectedShare)).toBeLessThan(1)
    }
  })
})

// Feature 016 (T013 review, Note 2): SEGMENTS sizes the composition cache key.
describe("composition segments per stage", () => {
  it("never exceed SEGMENTS on stages 1 to 50 (band starts plus featured entry minutes)", () => {
    for (let stageNumber = 1; stageNumber <= 50; stageNumber++) {
      let segments = 0
      let previous: readonly unknown[] | null = null
      for (let stageTimeMs = 0; stageTimeMs <= STAGE_LENGTH_MS; stageTimeMs += 1_000) {
        const composition = compositionAt(stageNumber, stageTimeMs)
        if (composition !== previous) segments += 1
        previous = composition
      }
      expect(segments).toBeLessThanOrEqual(SEGMENTS)
    }
  })
})
