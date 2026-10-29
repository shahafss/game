import { describe, expect, it } from "vitest"
import { createRng } from "@/data/rng"
import {
  BASE_SPAWN_RATE,
  HARD_DENSITY,
  MAX_BATCH,
  SPAWN_RATE_GROWTH,
  compositionAt,
  densityOf,
  pickArchetype,
  scheduledSpawnsBy,
  spawnRateAt,
} from "@/data/spawnSchedule.rules"
import { ENEMY_START_STAGE, stageCountMultiplier } from "@/data/enemies.config"
import type { RegularArchetype } from "@/data/enemies.config"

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
    expect(weights(1, 360_000)).toEqual({ grunt: 40, runner: 30, brute: 20, caster: 10 })
    expect(weights(1, STAGE_LENGTH_MS)).toEqual({ grunt: 40, runner: 30, brute: 20, caster: 10 })
  })

  it("never contains an elite or a boss", () => {
    for (const timeMs of [0, 60_000, 180_000, 360_000]) {
      for (const entry of compositionAt(50, timeMs)) {
        expect(["grunt", "runner", "brute", "caster"]).toContain(entry.archetype)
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
// which called compositionForWave(stage, wave, table). The start stage of a type still decides
// where it joins the mix.
describe("compositionAt start stages", () => {
  const archetypesOn = (
    stageNumber: number,
    startStage?: Readonly<Record<RegularArchetype, number>>
  ): string[] => compositionAt(stageNumber, 400_000, startStage).map((entry) => entry.archetype)

  it("has every current type from stage 1", () => {
    expect(archetypesOn(1)).toEqual(expect.arrayContaining(["grunt", "runner", "brute", "caster"]))
  })

  it("leaves out a type before its start stage (test-only table)", () => {
    const table = { ...ENEMY_START_STAGE, caster: 3 }

    expect(archetypesOn(2, table)).not.toContain("caster")
    expect(archetypesOn(3, table)).toContain("caster")
    expect(archetypesOn(1)).toContain("caster")
  })

  it("does not let a test table leak into the cached default mix", () => {
    const table = { ...ENEMY_START_STAGE, caster: 3 }
    archetypesOn(2, table)

    expect(archetypesOn(2)).toContain("caster")
    expect(compositionAt(2, 400_000)).toBe(compositionAt(2, 400_000))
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
    const counts: Record<RegularArchetype, number> = { grunt: 0, runner: 0, brute: 0, caster: 0 }
    const picks = 100_000
    for (let pick = 0; pick < picks; pick++) counts[pickArchetype(composition, rng)] += 1
    const totalWeight = composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of composition) {
      const expectedShare = (100 * entry.weight) / totalWeight
      expect(Math.abs((100 * counts[entry.archetype]) / picks - expectedShare)).toBeLessThan(1)
    }
  })
})
