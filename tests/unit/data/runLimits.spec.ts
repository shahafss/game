import { describe, expect, it } from "vitest"
import {
  bossesInWave,
  bossesUpToWave,
  isEliteClaimWave,
  maxEliteDrops,
  maxGearDrops,
  maxPurityDrops,
  maxScrollDrops,
  maxStoneDrops,
  maxKillGold,
  minMsForVictory,
  minMsToReachWave,
  spawnTimeMs,
} from "@/data/runLimits"
import { gearDropChance, goldForKill, hardGearChanceFactor } from "@/data/loot.rules"
import { createRunRandom } from "@/data/runRandom"
import { materialDropChance, materialDropScales, stageWaveTable } from "@/data/materialDrops.rules"
import { STAGES, stageNumberOf } from "@/data/stages.config"
import {
  BREAK_DURATION_MS,
  ENEMY_ARCHETYPE_STATS,
  MAX_BATCH,
  effectiveWaveDefinition,
} from "@/data/waves.config"
import type { EnemyArchetype, WaveComposition } from "@/data/waves.config"
import { toStageId } from "@/types/ids"
import type { StageId } from "@/types/ids"
import type { DropMaterialKind } from "@/types/material"
import type { Difficulty } from "@/types/stages"

// Feature 007 T010 (research R5): the plausibility limits the server checks claims and end reports
// against. The exact values below were derived by hand from the wave rules (a separate script
// re-deriving the formulas, not this module).

const STAGE_1 = toStageId("stage_1")
const STAGE_11 = toStageId("stage_11")
const STAGE_21 = toStageId("stage_21")
const STAGE_41 = toStageId("stage_41")

// feature 013: every function reads the run's stage; a boss wave now has company, so it has a spawn
// time (stage 1 wave 10: round(80 * 0.5) = 40 enemies = 8 ticks at 550 ms).
describe("spawnTimeMs", () => {
  it.each<[number, number, Difficulty, number]>([
    // stage, wave, difficulty, ms. Wave 1: 26 enemies in batches of 5 = 6 ticks at 775 ms
    [1, 1, "normal", 4650],
    [1, 5, "normal", 6075],
    [1, 10, "normal", 4400],
    // hard wave 1: 130 enemies = 26 ticks at 310 ms
    [1, 1, "hard", 8060],
    [1, 5, "hard", 11070],
    // hard boss wave: 200 enemies = 40 ticks at 220 ms
    [1, 10, "hard", 8800],
  ])("stage %i wave %i on %s takes %i ms", (stageNumber, wave, difficulty, expected) => {
    expect(spawnTimeMs(stageNumber, wave, difficulty)).toBe(expected)
  })

  it("is positive on a boss wave", () => {
    expect(spawnTimeMs(1, 10, "normal")).toBeGreaterThan(0)
    expect(spawnTimeMs(41, 30, "hard")).toBeGreaterThan(0)
  })

  it("is ceil(quantity / batch) times the interval, from the effective definition", () => {
    for (const stageNumber of [1, 11, 41]) {
      for (const difficulty of ["normal", "hard"] as const) {
        for (let wave = 1; wave <= 30; wave++) {
          const definition = effectiveWaveDefinition(stageNumber, wave, difficulty)
          expect(spawnTimeMs(stageNumber, wave, difficulty)).toBe(
            Math.ceil(definition.quantity / MAX_BATCH) * definition.spawnIntervalMs
          )
        }
      }
    }
  })
})

describe("minMsToReachWave", () => {
  it("is 0 on wave 1", () => {
    expect(minMsToReachWave(STAGE_1, "normal", 1)).toBe(0)
    expect(minMsToReachWave(STAGE_1, "hard", 1)).toBe(0)
  })

  it.each<[StageId, Difficulty, number, number]>([
    // 0.8 * (spawn time of every earlier wave + a 3 s break each)
    [STAGE_1, "normal", 2, 6120],
    [STAGE_1, "normal", 5, 27200],
    [STAGE_1, "normal", 10, 70420],
    [STAGE_1, "hard", 2, 8848],
    [STAGE_1, "hard", 10, 113976],
    // feature 013: stage 3 has 10 waves and its own counts; the long-stage pins move to stage 41
    [STAGE_41, "normal", 20, 159936],
    [STAGE_41, "hard", 20, 273708.8],
  ])("%s %s wave %i: %i ms", (stageId, difficulty, wave, expected) => {
    expect(minMsToReachWave(stageId, difficulty, wave)).toBeCloseTo(expected, 6)
  })

  it("equals 0.8 times the sum of earlier waves' spawn time and break", () => {
    let sum = 0
    for (let wave = 1; wave < 12; wave++) sum += spawnTimeMs(41, wave, "normal") + BREAK_DURATION_MS
    expect(minMsToReachWave(STAGE_41, "normal", 12)).toBeCloseTo(0.8 * sum, 6)
  })
})

describe("minMsForVictory", () => {
  it.each<[StageId, Difficulty, number]>([
    // feature 013: the last wave is a boss wave with company, so it has a spawn time
    [STAGE_1, "normal", 73940], // 70420 + 0.8 * 4400
    [STAGE_1, "hard", 121016], // 113976 + 0.8 * 8800
    [STAGE_11, "normal", 120953.6],
    [STAGE_41, "normal", 231718.4],
    [STAGE_41, "hard", 399267.2],
  ])("%s %s: %i ms", (stageId, difficulty, expected) => {
    expect(minMsForVictory(stageId, difficulty)).toBeCloseTo(expected, 6)
  })

  it("uses the stage's wave count and quantities (stage 11 is longer than stage 10)", () => {
    expect(minMsForVictory(STAGE_11, "normal")).toBeGreaterThan(
      minMsForVictory(toStageId("stage_10"), "normal")
    )
  })

  it("is the time to reach the last wave plus 0.8 of its spawn time", () => {
    for (const stage of STAGES) {
      for (const difficulty of ["normal", "hard"] as const) {
        expect(minMsForVictory(stage.id, difficulty)).toBeCloseTo(
          minMsToReachWave(stage.id, difficulty, stage.waveCount) +
            0.8 * spawnTimeMs(stage.stageNumber, stage.waveCount, difficulty),
          6
        )
      }
    }
  })

  it("throws for an unknown stage", () => {
    expect(() => minMsForVictory(toStageId("stage_99"), "normal")).toThrow()
  })
})

describe("maxKillGold", () => {
  it.each<[StageId, Difficulty, number, number]>([
    [STAGE_1, "normal", 1, 32.5], // 26 * 1 * 1.25
    [STAGE_1, "normal", 5, 1594.889344],
    // feature 013: wave 10 adds 40 brutes' company and the boss's own 200 gold (it left the composition)
    [STAGE_1, "normal", 10, 4665.32875700297],
    [STAGE_1, "hard", 1, 162.5],
    [STAGE_1, "hard", 10, 23326.64378501485],
    [STAGE_21, "normal", 20, 49042.867299938625],
    [STAGE_41, "normal", 20, 66005.90303816287],
    [STAGE_41, "hard", 20, 330029.51519081433],
  ])("%s %s wave %i: %f", (stageId, difficulty, wave, expected) => {
    expect(maxKillGold(stageId, difficulty, wave)).toBeCloseTo(expected, 6)
  })

  it("grows with the wave", () => {
    expect(maxKillGold(STAGE_41, "normal", 11)).toBeGreaterThan(maxKillGold(STAGE_41, "normal", 10))
  })

  it("grows with the stage's count multiplier and counts every boss's gold", () => {
    expect(maxKillGold(STAGE_21, "normal", 5)).toBeGreaterThan(maxKillGold(STAGE_1, "normal", 5))
    // Boss gold alone, wave 20 on stage 21: two bosses at 200 * 1.08^19
    const withoutSecondBoss = maxKillGold(STAGE_21, "normal", 19)
    const company = effectiveWaveDefinition(21, 20, "normal").quantity * 4 * Math.pow(1.08, 19)
    const bosses = 2 * 200 * Math.pow(1.08, 19)
    expect(maxKillGold(STAGE_21, "normal", 20)).toBeCloseTo(
      withoutSecondBoss + (company + bosses) * 1.25,
      6
    )
  })
})

// feature 013 T008: the hard rows are re-pinned. Reason: "feature 013: hard has its own per-stage gear
// chance factor (FR-011)"; the normal rows are unchanged.
describe("maxGearDrops and maxEliteDrops", () => {
  it.each<[StageId, Difficulty, number, number]>([
    [STAGE_1, "normal", 1, 5.289384143034532],
    // feature 013: the boss wave's company counts as kills (was: wave 10 counted none)
    [STAGE_1, "normal", 10, 16.5387112450808],
    [STAGE_1, "hard", 1, 5.692428107028238],
    [STAGE_1, "hard", 10, 19.482661576212728],
    [STAGE_21, "normal", 20, 51.15022825439452],
    [STAGE_41, "normal", 20, 65.49437155158108],
    [STAGE_41, "hard", 20, 88.34560621440868],
  ])("gear %s %s wave %i: %f", (stageId, difficulty, wave, expected) => {
    expect(maxGearDrops(stageId, difficulty, wave)).toBeCloseTo(expected, 6)
  })

  it.each<[StageId, Difficulty, number, number]>([
    // no elite wave yet: only the +3 allowance
    [STAGE_1, "normal", 4, 3],
    [STAGE_1, "normal", 5, 10.632114294781145],
    [STAGE_1, "hard", 5, 12.27772090396681],
    [STAGE_21, "normal", 20, 27.878554138158268],
    [STAGE_41, "normal", 20, 34.743529013620936],
    [STAGE_41, "hard", 20, 45.83725673044152],
  ])("elite %s %s wave %i: %f", (stageId, difficulty, wave, expected) => {
    expect(maxEliteDrops(stageId, difficulty, wave)).toBeCloseTo(expected, 6)
  })

  // Feature 013 T008 (FR-011): on hard the limits use the stage's hard factor (a hard run would
  // otherwise exceed the limits of the normal chance).
  it("uses the hard gear chance factor of the stage on hard", () => {
    for (const [stageId, stageNumber] of [
      [STAGE_1, 1],
      [STAGE_21, 21],
      [STAGE_41, 41],
    ] as const) {
      let regularKills = 0
      let eliteKills = 0
      for (let wave = 1; wave <= 20; wave++) {
        const definition = effectiveWaveDefinition(stageNumber, wave, "hard")
        regularKills += definition.quantity
        if (definition.isEliteWave) eliteKills += definition.quantity
      }
      const limitFor = (kills: number, chance: number): number =>
        kills * chance + 4 * Math.sqrt(kills * chance * (1 - chance)) + 3
      expect(maxGearDrops(stageId, "hard", 20)).toBeCloseTo(
        limitFor(regularKills, 0.01 * hardGearChanceFactor(stageNumber)),
        6
      )
      expect(maxEliteDrops(stageId, "hard", 20)).toBeCloseTo(
        limitFor(eliteKills, 0.05 * hardGearChanceFactor(stageNumber)),
        6
      )
    }
  })

  it("counts a boss wave's regular enemies as kills for regular drops", () => {
    // feature 013: boss waves have company, so wave 10 adds kills over wave 9
    expect(maxGearDrops(STAGE_1, "normal", 10)).toBeGreaterThan(maxGearDrops(STAGE_1, "normal", 9))
  })

  it("does not count a boss wave as an elite wave", () => {
    expect(maxEliteDrops(STAGE_1, "normal", 10)).toBe(maxEliteDrops(STAGE_1, "normal", 9))
  })
})

describe("isEliteClaimWave", () => {
  it.each<[number, boolean]>([
    [1, false],
    [4, false],
    [5, true],
    [10, false], // a boss wave
  ])("stage 1 wave %i: %s", (wave, expected) => {
    expect(isEliteClaimWave(STAGE_1, wave)).toBe(expected)
  })

  // feature 013: the stage's wave count decides which waves exist (stage 1 has only 10)
  it.each<[StageId, number, boolean]>([
    [STAGE_11, 10, false],
    [STAGE_11, 15, true],
    [STAGE_41, 15, true],
    [STAGE_41, 20, false],
    [STAGE_41, 25, true],
    [STAGE_41, 30, false],
  ])("%s wave %i: %s", (stageId, wave, expected) => {
    expect(isEliteClaimWave(stageId, wave)).toBe(expected)
  })
})

describe("bossesInWave", () => {
  it.each<[StageId, number, Difficulty, number]>([
    [STAGE_1, 10, "normal", 1],
    [STAGE_1, 10, "hard", 5],
    [STAGE_21, 10, "normal", 1],
    [STAGE_21, 20, "normal", 2],
    [STAGE_41, 30, "normal", 3],
    [STAGE_41, 30, "hard", 5],
    [STAGE_11, 15, "normal", 0],
    [STAGE_1, 9, "normal", 0],
    [STAGE_1, 9, "hard", 0],
    [STAGE_1, 5, "hard", 0],
  ])("%s wave %i on %s has %i bosses", (stageId, wave, difficulty, expected) => {
    expect(bossesInWave(stageId, wave, difficulty)).toBe(expected)
  })
})

describe("bossesUpToWave", () => {
  it.each<[StageId, number, Difficulty, number]>([
    [STAGE_1, 9, "normal", 0],
    [STAGE_1, 10, "normal", 1],
    [STAGE_21, 20, "normal", 3],
    [STAGE_41, 30, "normal", 5],
    [STAGE_41, 30, "hard", 15],
    [STAGE_11, 15, "normal", 1],
  ])("%s up to wave %i on %s: %i", (stageId, wave, difficulty, expected) => {
    expect(bossesUpToWave(stageId, wave, difficulty)).toBe(expected)
  })
})

// ─── Property test (SC-003) ──────────────────────────────────────────────────────────────────

const RUNS_PER_CONFIG = 1_000
const MAX_EXTRA_KILL_MS = 30_000
const MAX_FRAME_MS = 16

const seedForRun = (runIndex: number): string => (runIndex + 1).toString(16).padStart(32, "0")

/** Picks an archetype by the wave composition's real weights. */
const pickArchetype = (
  composition: WaveComposition[],
  totalWeight: number,
  draw: number
): EnemyArchetype => {
  let roll = draw * totalWeight
  for (const entry of composition) {
    roll -= entry.weight
    if (roll <= 0) return entry.archetype
  }
  return composition[composition.length - 1].archetype
}

interface RunTotals {
  killGold: number
  gearDrops: number
  eliteDrops: number
}

interface Configuration {
  stageId: StageId
  stageNumber: number
  waveCount: number
  difficulty: Difficulty
}

/** Everything the limits say about one stage and difficulty, computed once for all its runs. */
const buildWaveLimits = ({ stageId, stageNumber, waveCount, difficulty }: Configuration) => ({
  definitions: Array.from({ length: waveCount }, (_, index) =>
    effectiveWaveDefinition(stageNumber, index + 1, difficulty)
  ),
  reachMs: Array.from({ length: waveCount }, (_, index) =>
    minMsToReachWave(stageId, difficulty, index + 1)
  ),
  killGold: Array.from({ length: waveCount }, (_, index) =>
    maxKillGold(stageId, difficulty, index + 1)
  ),
  gearDrops: Array.from({ length: waveCount }, (_, index) =>
    maxGearDrops(stageId, difficulty, index + 1)
  ),
  eliteDrops: Array.from({ length: waveCount }, (_, index) =>
    maxEliteDrops(stageId, difficulty, index + 1)
  ),
  totalWeights: Array.from({ length: waveCount }, (_, index) =>
    effectiveWaveDefinition(stageNumber, index + 1, difficulty).composition.reduce(
      (sum, entry) => sum + entry.weight,
      0
    )
  ),
  // The gold one kill of each archetype adds on each wave (rounded per kill, as in the game).
  goldPerKill: Array.from(
    { length: waveCount },
    (_, index) =>
      Object.fromEntries(
        Object.entries(ENEMY_ARCHETYPE_STATS).map(([archetype, stats]) => [
          archetype,
          goldForKill(stats.goldValue, index + 1),
        ])
      ) as Record<EnemyArchetype, number>
  ),
  bosses: Array.from({ length: waveCount }, (_, index) =>
    bossesInWave(stageId, index + 1, difficulty)
  ),
  spawnMs: Array.from({ length: waveCount }, (_, index) =>
    spawnTimeMs(stageNumber, index + 1, difficulty)
  ),
  victoryMs: minMsForVictory(stageId, difficulty),
  // feature 013: the per-kill gear chances follow the run's stage and difficulty (hard has its own).
  regularDropChance: gearDropChance(false, difficulty, stageNumber),
  eliteDropChance: gearDropChance(true, difficulty, stageNumber),
})

/**
 * Plays one normal run to victory with the real spawn timing, composition and drop chances, and
 * returns the first limit it broke (or null). `dropChanceScale` only exists to prove the check can
 * fail.
 */
const findLimitBreach = (
  limits: ReturnType<typeof buildWaveLimits>,
  runIndex: number,
  dropChanceScale = 1
): string | null => {
  const { streams } = createRunRandom(seedForRun(runIndex))
  const totals: RunTotals = { killGold: 0, gearDrops: 0, eliteDrops: 0 }
  let elapsedMs = 0
  const waveCount = limits.definitions.length

  for (let wave = 1; wave <= waveCount; wave++) {
    const index = wave - 1
    if (elapsedMs < limits.reachMs[index]) {
      return `reached wave ${wave} in ${elapsedMs} ms, under ${limits.reachMs[index]}`
    }

    const definition = limits.definitions[index]
    // feature 013: bosses are no longer drawn from the composition; the wave spawns `bossCount`
    // of them next to its regular enemies.
    const bossKills = definition.bossCount
    totals.killGold += bossKills * limits.goldPerKill[index].boss
    for (let kill = 0; kill < definition.quantity; kill++) {
      const archetype = pickArchetype(
        definition.composition,
        limits.totalWeights[index],
        streams.spawn()
      )
      totals.killGold += limits.goldPerKill[index][archetype]
      if (archetype === "elite") {
        if (streams.dropChance() < limits.eliteDropChance * dropChanceScale) totals.eliteDrops++
      } else if (streams.dropChance() < limits.regularDropChance * dropChanceScale) {
        totals.gearDrops++
      }
    }

    if (bossKills > limits.bosses[index]) return `wave ${wave}: ${bossKills} chests`
    if (totals.killGold > limits.killGold[index]) {
      return `wave ${wave}: kill gold ${totals.killGold} over ${limits.killGold[index]}`
    }
    if (totals.gearDrops > limits.gearDrops[index]) {
      return `wave ${wave}: ${totals.gearDrops} gear drops over ${limits.gearDrops[index]}`
    }
    if (totals.eliteDrops > limits.eliteDrops[index]) {
      return `wave ${wave}: ${totals.eliteDrops} elite drops over ${limits.eliteDrops[index]}`
    }

    // The wave lasts its spawn time (plus a frame of rounding per batch) plus the time the player
    // needs to finish the enemies, then the break. The extra time is never negative.
    const batches = Math.ceil(definition.quantity / MAX_BATCH)
    elapsedMs += limits.spawnMs[index] + streams.combat() * MAX_FRAME_MS * batches
    if (wave === waveCount && elapsedMs < limits.victoryMs) {
      return `won in ${elapsedMs} ms, under ${limits.victoryMs}`
    }
    elapsedMs += streams.combat() * MAX_EXTRA_KILL_MS + BREAK_DURATION_MS
  }
  return null
}

describe("run limits hold for simulated normal runs (SC-003)", () => {
  // feature 013: all 50 stages x 1,000 runs (up to ~42,000 kills per hard stage-50 run) would add
  // minutes to `npm test`, so the simulation covers the stage-shape representatives.
  const SIMULATED_STAGE_NUMBERS = [1, 10, 11, 21, 31, 41, 50]
  const configurations: Configuration[] = SIMULATED_STAGE_NUMBERS.flatMap((stageNumber) =>
    (["normal", "hard"] as const).map((difficulty) => ({
      stageId: STAGES[stageNumber - 1].id,
      stageNumber,
      waveCount: STAGES[stageNumber - 1].waveCount,
      difficulty,
    }))
  )

  it.each(configurations)(
    "$stageId on $difficulty: $waveCount waves, 1,000 fixed-seed runs stay within every limit",
    (configuration) => {
      const limits = buildWaveLimits(configuration)
      const breaches: string[] = []
      for (let runIndex = 0; runIndex < RUNS_PER_CONFIG; runIndex++) {
        const breach = findLimitBreach(limits, runIndex)
        if (breach !== null) breaches.push(`run ${runIndex}: ${breach}`)
      }
      expect(breaches).toEqual([])
    },
    120_000
  )

  it("is sensitive: drops ten times as likely as the game's would break the limits", () => {
    const limits = buildWaveLimits({
      stageId: STAGE_21,
      stageNumber: 21,
      waveCount: 20,
      difficulty: "normal",
    })
    const breaches = Array.from({ length: 50 }, (_, runIndex) =>
      findLimitBreach(limits, runIndex, 10)
    ).filter((breach) => breach !== null)

    expect(breaches.length).toBeGreaterThan(0)
  })
})

// Feature 011 T015 (research R6), moved to the stage scales by feature 012 T014 (research R9; reason:
// "feature 012: stage-based model"): the material limits use the gear limit's formula (mean + 4
// deviations + 3), with each non-boss wave's enemies counted at the wave's highest chance of the
// run's scales (stage, difficulty and the run's stored factor).
describe("maxScrollDrops, maxStoneDrops and maxPurityDrops", () => {
  const STAGE_5 = toStageId("stage_5")
  const limits = [
    ["scroll", maxScrollDrops],
    ["stone", maxStoneDrops],
    ["purity", maxPurityDrops],
  ] as const

  /** Σ quantity × share × chance over the non-boss waves up to `upToWave`, from the model itself. */
  const analyticMean = (
    kind: DropMaterialKind,
    stageId: StageId,
    difficulty: Difficulty,
    upToWave: number,
    factor: number
  ): number => {
    const scales = materialDropScales(
      stageNumberOf(stageId),
      stageWaveTable(stageId, difficulty),
      difficulty,
      factor
    )
    let mean = 0
    for (const definition of stageWaveTable(stageId, difficulty)) {
      // feature 013: boss waves' regular enemies count too
      if (definition.wave > upToWave) continue
      const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
      for (const entry of definition.composition) {
        mean +=
          definition.quantity *
          (entry.weight / totalWeight) *
          materialDropChance(scales, kind, entry.archetype, definition.wave)
      }
    }
    return mean
  }

  it.each<[string, StageId, Difficulty, number, number]>([
    ["stage 1 normal, wave 10", STAGE_1, "normal", 10, 4.25],
    ["stage 5 normal, wave 10", STAGE_5, "normal", 10, 5.13],
    ["stage 5 hard, wave 10", STAGE_5, "hard", 10, 7.42],
  ])("%s: the scroll limit is about %s", (_label, stageId, difficulty, wave, expected) => {
    // feature 012: stage-based model (011's stone numbers 4.3 / 8.2 / 17.4 were for its own model).
    // feature 013: stage 5 has 10 waves and its boss wave has company; re-pinned (T004).
    // feature 013: budget per wave played, FR-013; re-pinned again (T014: 4.4 / 6.66 / 7.65 before).
    expect(Math.abs(maxScrollDrops(stageId, difficulty, wave, 1) - expected)).toBeLessThan(0.1)
  })

  for (const [kind, limit] of limits) {
    for (const stageId of [STAGE_1, STAGE_5]) {
      for (const difficulty of ["normal", "hard"] as const) {
        const waveCount = stageWaveTable(stageId, difficulty).length
        it(`${kind}, ${stageId} ${difficulty}: at least the analytic mean of non-boss kills + 3`, () => {
          const mean = analyticMean(kind, stageId, difficulty, waveCount, 1)
          expect(limit(stageId, difficulty, waveCount, 1)).toBeGreaterThanOrEqual(mean + 3)
        })

        it(`${kind}, ${stageId} ${difficulty}: factor 0.1 lowers the mean part tenfold`, () => {
          const full = limit(stageId, difficulty, waveCount, 1)
          const tenth = limit(stageId, difficulty, waveCount, 0.1)
          const mean = analyticMean(kind, stageId, difficulty, waveCount, 0.1)
          expect(analyticMean(kind, stageId, difficulty, waveCount, 1) / mean).toBeCloseTo(10, 6)
          expect(tenth).toBeGreaterThanOrEqual(mean + 3)
          expect(tenth).toBeLessThan(full)
          // The deviation part falls with the square root, so the part above the allowance falls
          // by at most 1 / sqrt(10).
          expect(tenth - 3).toBeLessThanOrEqual((full - 3) * 0.32)
        })
      }
    }
  }

  it("has a Purity limit lower than the stone limit, and a stone limit lower than the scroll limit", () => {
    for (const wave of [1, 5, 10]) {
      expect(maxPurityDrops(STAGE_5, "normal", wave, 1)).toBeLessThan(
        maxStoneDrops(STAGE_5, "normal", wave, 1)
      )
      expect(maxStoneDrops(STAGE_5, "normal", wave, 1)).toBeLessThan(
        maxScrollDrops(STAGE_5, "normal", wave, 1)
      )
    }
  })

  it("grows with the wave", () => {
    for (const [, limit] of limits) {
      let previous = 0
      for (let wave = 1; wave <= 10; wave++) {
        const value = limit(STAGE_5, "normal", wave, 1)
        expect(value).toBeGreaterThanOrEqual(previous)
        previous = value
      }
      expect(limit(STAGE_5, "normal", 10, 1)).toBeGreaterThan(limit(STAGE_5, "normal", 1, 1))
    }
  })

  it("has a flat allowance even for wave 1", () => {
    for (const [, limit] of limits) {
      expect(limit(STAGE_1, "normal", 1, 1)).toBeGreaterThan(3)
    }
  })
})
