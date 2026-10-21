import { describe, expect, it } from "vitest"
import { createRng } from "@/data/rng"
import {
  PURITY_CHANCE_DIVISOR,
  STONE_ARCHETYPE_MULTIPLIER,
  STONE_BASE_CHANCE,
  STONE_STAGE_GROWTH,
  STONE_WAVE_GROWTH,
} from "@/data/loot.config"
import { purityDropChance, stoneDropChance } from "@/data/loot.rules"
import { STAGES } from "@/data/stages.config"
import { buildWaveDefinition } from "@/data/waves.config"
import type { EnemyArchetype } from "@/data/waves.config"

// Feature 011 T015 (research R5, FR-007, FR-008, SC-002): the stone drop chances.

const ARCHETYPES: EnemyArchetype[] = ["grunt", "runner", "brute", "caster", "elite", "boss"]

describe("stoneDropChance", () => {
  it("is above zero for a grunt in wave 1 of stage 1: 0.0046%", () => {
    expect(stoneDropChance("grunt", 1, 1)).toBeCloseTo(0.000046, 10)
    expect(stoneDropChance("grunt", 1, 1)).toBeGreaterThan(0)
    expect(STONE_BASE_CHANCE).toBe(0.000046)
  })

  it("multiplies by 1 / 1 / 3 / 3 / 20 / 300 by archetype", () => {
    const multipliers = ARCHETYPES.map((archetype) => STONE_ARCHETYPE_MULTIPLIER[archetype])
    expect(multipliers).toEqual([1, 1, 3, 3, 20, 300])
    for (const archetype of ARCHETYPES) {
      expect(stoneDropChance(archetype, 1, 1)).toBeCloseTo(
        STONE_BASE_CHANCE * STONE_ARCHETYPE_MULTIPLIER[archetype],
        10
      )
    }
  })

  it("grows 2% per wave and 5% per stage", () => {
    expect(STONE_WAVE_GROWTH).toBe(1.02)
    expect(STONE_STAGE_GROWTH).toBe(1.05)
    expect(stoneDropChance("brute", 11, 1) / stoneDropChance("brute", 10, 1)).toBeCloseTo(1.02, 10)
    expect(stoneDropChance("brute", 10, 4) / stoneDropChance("brute", 10, 3)).toBeCloseTo(1.05, 10)
    expect(stoneDropChance("boss", 30, 5)).toBeCloseTo(
      0.000046 * 300 * Math.pow(1.02, 29) * Math.pow(1.05, 4),
      10
    )
  })
})

describe("purityDropChance", () => {
  it("is 1/5 of the stone chance, for every archetype", () => {
    expect(PURITY_CHANCE_DIVISOR).toBe(5)
    for (const archetype of ARCHETYPES) {
      expect(purityDropChance(archetype, 7, 3)).toBeCloseTo(
        stoneDropChance(archetype, 7, 3) / 5,
        12
      )
    }
  })
})

// Expected stones of a full normal run: every non-boss enemy killed (share of its archetype in the
// wave's composition), and the boss of a boss wave through its chest.
const expectedStonesPerRun = (stageNumber: number, chanceOf: typeof stoneDropChance): number => {
  const waveCount = STAGES[stageNumber - 1].waveCount
  let expected = 0
  for (let wave = 1; wave <= waveCount; wave++) {
    const definition = buildWaveDefinition(wave)
    const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of definition.composition) {
      expected +=
        definition.quantity *
        (entry.weight / totalWeight) *
        chanceOf(entry.archetype, wave, stageNumber)
    }
  }
  return expected
}

describe("SC-002 analytic: stones per full normal run", () => {
  it("is 0.05 on stage 1 and 0.5 on stage 5, within 10%", () => {
    expect(expectedStonesPerRun(1, stoneDropChance)).toBeGreaterThan(0.05 * 0.9)
    expect(expectedStonesPerRun(1, stoneDropChance)).toBeLessThan(0.05 * 1.1)
    expect(expectedStonesPerRun(5, stoneDropChance)).toBeGreaterThan(0.5 * 0.9)
    expect(expectedStonesPerRun(5, stoneDropChance)).toBeLessThan(0.5 * 1.1)
  })

  it("rises strictly from stage 1 to stage 5", () => {
    const perStage = [1, 2, 3, 4, 5].map((stage) => expectedStonesPerRun(stage, stoneDropChance))
    for (let index = 1; index < perStage.length; index++) {
      expect(perStage[index]).toBeGreaterThan(perStage[index - 1])
    }
    expect(perStage[1]).toBeGreaterThan(perStage[0])
    expect(perStage[3]).toBeLessThan(perStage[4])
  })

  it("gives Purity Stones 1/5 of the stones", () => {
    for (const stage of [1, 3, 5]) {
      expect(expectedStonesPerRun(stage, purityDropChance)).toBeCloseTo(
        expectedStonesPerRun(stage, stoneDropChance) / 5,
        10
      )
    }
  })
})

describe("SC-002 simulation: 5,000 stage-5 runs from one fixed seed", () => {
  it("averages about 0.5 stones and 0.1 Purity Stones per run", () => {
    const RUNS = 5_000
    const STAGE_NUMBER = 5
    // Cumulative weights per wave, so picking an archetype is a single draw.
    const waves = Array.from({ length: STAGES[STAGE_NUMBER - 1].waveCount }, (_, waveIndex) => {
      const wave = waveIndex + 1
      const definition = buildWaveDefinition(wave)
      const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
      let running = 0
      return {
        quantity: definition.quantity,
        isBossWave: definition.isBossWave,
        picks: definition.composition.map((entry) => {
          running += entry.weight / totalWeight
          return {
            upTo: running,
            stone: stoneDropChance(entry.archetype, wave, STAGE_NUMBER),
            purity: purityDropChance(entry.archetype, wave, STAGE_NUMBER),
          }
        }),
      }
    })

    // The seed was picked once; it is not tuned to make the test pass.
    const draw = createRng("0123456789abcdef0123456789abcdef").next
    let stones = 0
    let purityStones = 0
    for (let run = 0; run < RUNS; run++) {
      for (const wave of waves) {
        for (let kill = 0; kill < wave.quantity; kill++) {
          const archetypeDraw = draw()
          const pick =
            wave.picks.find((candidate) => archetypeDraw < candidate.upTo) ??
            wave.picks[wave.picks.length - 1]
          // Two draws per kill, always both (a boss wave's single kill is the chest's pair).
          if (draw() < pick.stone) stones++
          if (draw() < pick.purity) purityStones++
        }
      }
    }

    expect(Math.abs(stones / RUNS - 0.5)).toBeLessThan(0.05)
    expect(Math.abs(purityStones / RUNS - 0.1)).toBeLessThan(0.025)
  })
})
