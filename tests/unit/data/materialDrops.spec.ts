import { describe, expect, it } from "vitest"
import {
  HARD_MATERIAL_MULTIPLIER,
  MATERIAL_ARCHETYPE_WEIGHT,
  MATERIAL_BUDGET_STAGE_1,
  MATERIAL_CURVE_LEVELLING,
  MATERIAL_FACTOR_FLOOR,
  MATERIAL_FACTOR_FULL_STAGES,
  MATERIAL_FACTOR_STEP,
  MATERIAL_WAVE_GROWTH,
  SCROLL_RANK_LEVELLING,
  SCROLL_RANK_ODDS_LIMIT,
  SCROLL_RANK_ODDS_STAGE_1,
} from "@/data/materialDrops.config"
import {
  highestUnlockedStageNumber,
  materialBudget,
  materialDropChance,
  materialDropScales,
  materialFactor,
  rollScrollRank,
  scrollRankOdds,
  stageCurve,
  stageWaveTable,
} from "@/data/materialDrops.rules"
import { createRng } from "@/data/rng"
import { STAGES } from "@/data/stages.config"
import { buildWaveDefinition, effectiveWaveDefinition } from "@/data/waves.config"
import type { WaveDefinition } from "@/data/waves.config"
import type { DropMaterialKind, ScrollRank } from "@/types/material"
import type { Difficulty } from "@/types/stages"

// Feature 012 T012 (research R7, R8, R17; FR-005a-c, SC-002): the stage-based drop model.

const KINDS: DropMaterialKind[] = ["scroll", "stone", "purity"]
const RANKS: ScrollRank[] = ["low", "medium", "high", "highest"]

/** Named assumption (R18): hard waves take about twice as long as normal ones. */
const HARD_DURATION_FACTOR = 2

const stageId = (stageNumber: number): string => `stage_${stageNumber}`

/** A 30-wave table for the synthetic late stages (50, 100, 200). */
const syntheticTable = (waveCount: number): WaveDefinition[] =>
  Array.from({ length: waveCount }, (_, index) => buildWaveDefinition(index + 1))

/** Σ quantity × share × chance over a table, bosses included (the boss row is the chest). */
const expectedDrops = (
  scales: Record<DropMaterialKind, number>,
  kind: DropMaterialKind,
  table: readonly WaveDefinition[]
): number => {
  let expected = 0
  for (const definition of table) {
    const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of definition.composition) {
      expected +=
        definition.quantity *
        (entry.weight / totalWeight) *
        materialDropChance(scales, kind, entry.archetype, definition.wave)
    }
  }
  return expected
}

describe("constants (data-model.md)", () => {
  it("match the approved model", () => {
    expect(MATERIAL_BUDGET_STAGE_1).toEqual({ scroll: 0.18, stone: 0.11, purity: 0.022 })
    expect(MATERIAL_CURVE_LEVELLING).toBe(20)
    expect(HARD_MATERIAL_MULTIPLIER).toBe(1.5)
    expect(MATERIAL_ARCHETYPE_WEIGHT).toEqual({
      grunt: 1,
      runner: 1,
      brute: 3,
      caster: 3,
      elite: 20,
      boss: 2000,
    })
    expect(MATERIAL_WAVE_GROWTH).toBe(1.02)
    expect(SCROLL_RANK_ODDS_STAGE_1).toEqual({
      low: 0.85,
      medium: 0.11,
      high: 0.035,
      highest: 0.005,
    })
    expect(SCROLL_RANK_ODDS_LIMIT).toEqual({ low: 0.4, medium: 0.3, high: 0.2, highest: 0.1 })
    expect(SCROLL_RANK_LEVELLING).toBe(20)
    expect(MATERIAL_FACTOR_FULL_STAGES).toBe(2)
    expect(MATERIAL_FACTOR_STEP).toBe(0.75)
    expect(MATERIAL_FACTOR_FLOOR).toBe(0.1)
  })
})

describe("stageCurve", () => {
  it("is 1 on stage 1, strictly rising, and 4.54 on stage 5", () => {
    expect(stageCurve(1)).toBeCloseTo(1, 12)
    expect(stageCurve(5)).toBeCloseTo(4.54, 2)
    // Strictly rising while the curve is distinguishable in floating point, never falling after.
    for (let stage = 1; stage < 200; stage++) {
      expect(stageCurve(stage + 1)).toBeGreaterThan(stageCurve(stage))
    }
    for (let stage = 200; stage < 1000; stage++) {
      expect(stageCurve(stage + 1)).toBeGreaterThanOrEqual(stageCurve(stage))
    }
  })

  it("is bounded (below 20.6 up to stage 1,000) and levels off", () => {
    for (let stage = 1; stage <= 1000; stage++) {
      expect(stageCurve(stage)).toBeLessThan(20.6)
    }
    expect(stageCurve(200) / stageCurve(100)).toBeLessThan(1.01)
  })
})

describe("materialBudget", () => {
  it("gives the scroll budget of R7 on stages 1 / 5 / 50 / 100 / 200", () => {
    const expected: [number, number][] = [
      [1, 0.18],
      [5, 0.82],
      [50, 3.39],
      [100, 3.67],
      [200, 3.69],
    ]
    for (const [stage, budget] of expected) {
      expect(materialBudget("scroll", stage, "normal")).toBeCloseTo(budget, 1)
      expect(Math.abs(materialBudget("scroll", stage, "normal") - budget)).toBeLessThan(0.01)
    }
  })

  it("is 1.5 times higher on hard", () => {
    for (const kind of KINDS) {
      expect(materialBudget(kind, 3, "hard")).toBeCloseTo(
        materialBudget(kind, 3, "normal") * 1.5,
        12
      )
    }
  })

  it("makes a Purity Stone five times rarer than an Enhancement Stone", () => {
    for (const stage of [1, 5, 50]) {
      expect(materialBudget("purity", stage, "normal")).toBeCloseTo(
        materialBudget("stone", stage, "normal") / 5,
        12
      )
    }
  })
})

describe("stageWaveTable", () => {
  it("lists the effective definition of every wave of the stage", () => {
    const table = stageWaveTable("stage_3", "hard")
    expect(table).toHaveLength(20)
    table.forEach((definition, index) => {
      expect(definition).toEqual(effectiveWaveDefinition(index + 1, "hard"))
    })
  })
})

describe("materialDropScales and materialDropChance", () => {
  const difficulties: Difficulty[] = ["normal", "hard"]

  it("the expected drops of a full run equal the budget times the factor (stages 1-5)", () => {
    for (let stage = 1; stage <= STAGES.length; stage++) {
      for (const difficulty of difficulties) {
        const table = stageWaveTable(stageId(stage), difficulty)
        for (const factor of [1, 0.5625]) {
          const scales = materialDropScales(stage, table, difficulty, factor)
          for (const kind of KINDS) {
            expect(expectedDrops(scales, kind, table)).toBeCloseTo(
              materialBudget(kind, stage, difficulty) * factor,
              9
            )
          }
        }
      }
    }
  })

  it("holds on synthetic tables too", () => {
    const handMade: WaveDefinition[] = [
      {
        wave: 3,
        quantity: 40,
        spawnIntervalMs: 500,
        isEliteWave: true,
        isBossWave: false,
        composition: [
          { archetype: "brute", weight: 50 },
          { archetype: "caster", weight: 30 },
          { archetype: "elite", weight: 20 },
        ],
      },
      buildWaveDefinition(4),
    ]
    const tables = [syntheticTable(7), syntheticTable(30), handMade]
    for (const table of tables) {
      const scales = materialDropScales(50, table, "normal", 1)
      for (const kind of KINDS) {
        expect(expectedDrops(scales, kind, table)).toBeCloseTo(
          materialBudget(kind, 50, "normal"),
          9
        )
      }
    }
  })

  it("is invariant when every wave's quantity is doubled (SC-002)", () => {
    const table = stageWaveTable("stage_4", "normal")
    const doubled = table.map((definition) => ({
      ...definition,
      quantity: definition.quantity * 2,
    }))
    const scales = materialDropScales(4, table, "normal", 1)
    const doubledScales = materialDropScales(4, doubled, "normal", 1)
    for (const kind of KINDS) {
      expect(expectedDrops(doubledScales, kind, doubled)).toBeCloseTo(
        expectedDrops(scales, kind, table),
        9
      )
      expect(doubledScales[kind]).toBeLessThan(scales[kind])
    }
  })

  it("gives a grunt in wave 1 of stage 1 a small chance above zero (about 0.0057% for scrolls)", () => {
    const scales = materialDropScales(1, stageWaveTable("stage_1", "normal"), "normal", 1)
    const chance = materialDropChance(scales, "scroll", "grunt", 1)
    expect(chance).toBeGreaterThan(0)
    expect(chance * 100).toBeCloseTo(0.0057, 3)
  })

  it("multiplies by the archetype weight and grows 2% per wave", () => {
    const scales = materialDropScales(2, stageWaveTable("stage_2", "normal"), "normal", 1)
    expect(materialDropChance(scales, "scroll", "brute", 1)).toBeCloseTo(
      3 * materialDropChance(scales, "scroll", "grunt", 1),
      12
    )
    expect(
      materialDropChance(scales, "stone", "elite", 6) /
        materialDropChance(scales, "stone", "elite", 5)
    ).toBeCloseTo(1.02, 12)
  })

  it("gives boss chests the scroll chances of R7 on stage 1 and stage 5", () => {
    const stage1 = materialDropScales(1, stageWaveTable("stage_1", "normal"), "normal", 1)
    expect(materialDropChance(stage1, "scroll", "boss", 10) * 100).toBeCloseTo(13.9, 0)
    expect(Math.abs(materialDropChance(stage1, "scroll", "boss", 10) * 100 - 13.9)).toBeLessThan(
      0.1
    )
    const stage5 = materialDropScales(5, stageWaveTable("stage_5", "normal"), "normal", 1)
    const expected: [number, number][] = [
      [10, 11.8],
      [20, 14.4],
      [30, 17.6],
    ]
    for (const [wave, percent] of expected) {
      expect(
        Math.abs(materialDropChance(stage5, "scroll", "boss", wave) * 100 - percent)
      ).toBeLessThan(0.1)
    }
  })

  it("keeps every chance at or below 1 up to stage 200 on hard", () => {
    const archetypes = Object.keys(
      MATERIAL_ARCHETYPE_WEIGHT
    ) as (keyof typeof MATERIAL_ARCHETYPE_WEIGHT)[]
    for (let stage = 1; stage <= 200; stage++) {
      const waveCount = stage <= STAGES.length ? STAGES[stage - 1].waveCount : 30
      const table = Array.from({ length: waveCount }, (_, index) =>
        effectiveWaveDefinition(index + 1, "hard")
      )
      const scales = materialDropScales(stage, table, "hard", 1)
      for (const kind of KINDS) {
        for (const archetype of archetypes) {
          for (let wave = 1; wave <= waveCount; wave++) {
            const raw =
              scales[kind] * MATERIAL_ARCHETYPE_WEIGHT[archetype] * Math.pow(1.02, wave - 1)
            expect(raw).toBeLessThanOrEqual(1)
            expect(materialDropChance(scales, kind, archetype, wave)).toBeLessThanOrEqual(1)
          }
        }
      }
    }
  })
})

describe("scrollRankOdds and rollScrollRank", () => {
  const rows: [number, number[]][] = [
    [1, [85.0, 11.0, 3.5, 0.5]],
    [2, [82.8, 11.9, 4.3, 1.0]],
    [3, [80.7, 12.8, 5.1, 1.4]],
    [4, [78.7, 13.6, 5.8, 1.8]],
    [5, [76.8, 14.4, 6.5, 2.2]],
    [50, [43.9, 28.4, 18.6, 9.2]],
    [100, [40.3, 29.9, 19.9, 9.9]],
    [200, [40.0, 30.0, 20.0, 10.0]],
  ]

  it("matches the R8 table and sums to 1", () => {
    for (const [stage, percents] of rows) {
      const odds = scrollRankOdds(stage)
      RANKS.forEach((rank, index) => {
        expect(Math.abs(odds[rank] * 100 - percents[index])).toBeLessThan(0.1)
      })
      expect(RANKS.reduce((sum, rank) => sum + odds[rank], 0)).toBeCloseTo(1, 12)
    }
  })

  it("lowers the Low share and raises the Highest share with the stage", () => {
    for (let stage = 1; stage < 300; stage++) {
      expect(scrollRankOdds(stage + 1).low).toBeLessThan(scrollRankOdds(stage).low)
      expect(scrollRankOdds(stage + 1).highest).toBeGreaterThan(scrollRankOdds(stage).highest)
    }
  })

  it("draws exactly one number", () => {
    let draws = 0
    rollScrollRank(() => {
      draws++
      return 0.5
    }, 3)
    expect(draws).toBe(1)
  })

  it("gives each rank at the cumulative edges of stage 1 and stage 5", () => {
    for (const stage of [1, 5]) {
      const odds = scrollRankOdds(stage)
      const edges = [
        0,
        odds.low - 1e-9,
        odds.low + 1e-9,
        odds.low + odds.medium - 1e-9,
        odds.low + odds.medium + 1e-9,
        odds.low + odds.medium + odds.high - 1e-9,
        odds.low + odds.medium + odds.high + 1e-9,
        0.999999,
      ]
      const expected: ScrollRank[] = [
        "low",
        "low",
        "medium",
        "medium",
        "high",
        "high",
        "highest",
        "highest",
      ]
      edges.forEach((draw, index) => {
        expect(rollScrollRank(() => draw, stage)).toBe(expected[index])
      })
    }
  })
})

describe("materialFactor and highestUnlockedStageNumber (R17)", () => {
  it("is 1 for a gap of 0, 1 or 2 and falls by 0.75 per stage after that", () => {
    expect(materialFactor(5, 5)).toBe(1)
    expect(materialFactor(4, 5)).toBe(1)
    expect(materialFactor(3, 5)).toBe(1)
    expect(materialFactor(2, 5)).toBeCloseTo(0.75, 12)
    expect(materialFactor(1, 5)).toBeCloseTo(0.5625, 12)
    expect(materialFactor(1, 6)).toBeCloseTo(0.421875, 12)
  })

  it("floors at 0.1 from a gap of 11", () => {
    expect(materialFactor(1, 12)).toBe(0.1)
    expect(materialFactor(1, 51)).toBe(0.1)
  })

  it("is 1 for a stage above the highest unlocked", () => {
    expect(materialFactor(4, 2)).toBe(1)
  })

  it("finds the highest unlocked stage", () => {
    expect(highestUnlockedStageNumber([])).toBe(1)
    expect(highestUnlockedStageNumber(["stage_1", "stage_3"])).toBe(3)
    expect(highestUnlockedStageNumber(["stage_3", "stage_1", "stage_2"])).toBe(3)
  })

  it("skips an unknown stage id instead of throwing (a removed stage must not break a run start)", () => {
    expect(highestUnlockedStageNumber(["stage_2", "stage_removed"])).toBe(2)
    expect(highestUnlockedStageNumber(["stage_removed"])).toBe(1)
  })
})

describe("SC-002 simulation (one fixed seed per stage, not tuned)", () => {
  interface StageCase {
    stage: number
    table: WaveDefinition[]
    runs: number
    seed: string
  }

  const seedFor = (stage: number): string => stage.toString(16).padStart(8, "0").repeat(4)

  const cases: StageCase[] = [
    ...[1, 2, 3, 4, 5].map((stage) => ({
      stage,
      table: stageWaveTable(stageId(stage), "normal"),
      runs: stage === 1 ? 5000 : 2000,
      seed: seedFor(stage),
    })),
    ...[50, 100, 200].map((stage) => ({
      stage,
      table: syntheticTable(30),
      runs: 1000,
      seed: seedFor(stage),
    })),
  ]

  const MIN_RANK_DRAWS = 5000

  for (const { stage, table, runs, seed } of cases) {
    it(`stage ${stage}: mean drops per run within the budget, rank shares within 2 points`, () => {
      const rng = createRng(seed).next
      const scales = materialDropScales(stage, table, "normal", 1)
      const totals: Record<DropMaterialKind, number> = { scroll: 0, stone: 0, purity: 0 }
      const rankCounts: Record<ScrollRank, number> = { low: 0, medium: 0, high: 0, highest: 0 }
      let rankDraws = 0

      for (let run = 0; run < runs; run++) {
        for (const definition of table) {
          const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
          for (let enemy = 0; enemy < definition.quantity; enemy++) {
            let pick = rng() * totalWeight
            let archetype = definition.composition[definition.composition.length - 1].archetype
            for (const entry of definition.composition) {
              if (pick < entry.weight) {
                archetype = entry.archetype
                break
              }
              pick -= entry.weight
            }
            for (const kind of KINDS) {
              if (rng() < materialDropChance(scales, kind, archetype, definition.wave)) {
                totals[kind]++
                if (kind === "scroll") {
                  rankCounts[rollScrollRank(rng, stage)]++
                  rankDraws++
                }
              }
            }
          }
        }
      }
      while (rankDraws < MIN_RANK_DRAWS) {
        rankCounts[rollScrollRank(rng, stage)]++
        rankDraws++
      }

      for (const kind of KINDS) {
        const tolerance = kind === "purity" && stage <= 2 ? 0.15 : 0.1
        const budget = materialBudget(kind, stage, "normal")
        expect(Math.abs(totals[kind] / runs - budget) / budget).toBeLessThan(tolerance)
      }
      const odds = scrollRankOdds(stage)
      for (const rank of RANKS) {
        expect(Math.abs(rankCounts[rank] / rankDraws - odds[rank])).toBeLessThan(0.02)
      }
    })
  }

  for (const stage of [1, 5]) {
    it(`stage ${stage}: boss-chest scroll hits are within 2 points of the derived chance`, () => {
      const table = stageWaveTable(stageId(stage), "normal")
      const scales = materialDropScales(stage, table, "normal", 1)
      const chance = materialDropChance(scales, "scroll", "boss", 10)
      const rng = createRng(seedFor(stage + 1000)).next
      const chests = 20_000
      let hits = 0
      for (let chest = 0; chest < chests; chest++) {
        if (rng() < chance) hits++
      }
      expect(Math.abs(hits / chests - chance)).toBeLessThan(0.02)
    })
  }

  it("keeps the budget per minute rising over stages 1-5, 50, 100 and 200", () => {
    const stages = [1, 2, 3, 4, 5, 50, 100, 200]
    const waveCountOf = (stage: number): number =>
      stage <= STAGES.length ? STAGES[stage - 1].waveCount : 30
    const perMinute = (stage: number, difficulty: Difficulty): number => {
      const minutes = waveCountOf(stage) * 0.5 * (difficulty === "hard" ? HARD_DURATION_FACTOR : 1)
      return materialBudget("scroll", stage, difficulty) / minutes
    }
    for (let index = 1; index < stages.length; index++) {
      expect(perMinute(stages[index], "normal")).toBeGreaterThan(
        perMinute(stages[index - 1], "normal")
      )
    }
    for (let index = 0; index < stages.length; index++) {
      const stage = stages[index]
      const next = stage < STAGES.length ? stages[index + 1] : stage
      expect(perMinute(stage, "hard")).toBeLessThan(perMinute(next, "normal"))
    }
  })
})
