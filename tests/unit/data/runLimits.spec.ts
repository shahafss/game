import { describe, expect, it } from "vitest"
import {
  bossesInWave,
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
import { GEAR_DROP_CHANCE_ELITE, GEAR_DROP_CHANCE_REGULAR, goldForKill } from "@/data/loot.rules"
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
const STAGE_3 = toStageId("stage_3")

describe("spawnTimeMs", () => {
  it.each<[number, Difficulty, number]>([
    // wave 1: 26 enemies in batches of 5 = 6 ticks at 775 ms
    [1, "normal", 4650],
    [5, "normal", 6075],
    // a boss wave has no spawn interval
    [10, "normal", 0],
    // hard wave 1: 130 enemies = 26 ticks at 310 ms
    [1, "hard", 8060],
    [5, "hard", 11070],
    // hard boss wave: 5 bosses in one tick at the 60 ms minimum
    [10, "hard", 60],
  ])("wave %i on %s takes %i ms", (wave, difficulty, expected) => {
    expect(spawnTimeMs(wave, difficulty)).toBe(expected)
  })

  it("is ceil(quantity / batch) times the interval, from the effective definition", () => {
    for (const difficulty of ["normal", "hard"] as const) {
      for (let wave = 1; wave <= 30; wave++) {
        const definition = effectiveWaveDefinition(wave, difficulty)
        expect(spawnTimeMs(wave, difficulty)).toBe(
          Math.ceil(definition.quantity / MAX_BATCH) * definition.spawnIntervalMs
        )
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
    [STAGE_3, "normal", 20, 160340],
    [STAGE_3, "hard", 20, 266928],
  ])("%s %s wave %i: %i ms", (stageId, difficulty, wave, expected) => {
    expect(minMsToReachWave(stageId, difficulty, wave)).toBeCloseTo(expected, 6)
  })

  it("equals 0.8 times the sum of earlier waves' spawn time and break", () => {
    let sum = 0
    for (let wave = 1; wave < 12; wave++) sum += spawnTimeMs(wave, "normal") + BREAK_DURATION_MS
    expect(minMsToReachWave(STAGE_3, "normal", 12)).toBeCloseTo(0.8 * sum, 6)
  })
})

describe("minMsForVictory", () => {
  it.each<[StageId, Difficulty, number]>([
    [STAGE_1, "normal", 70420], // the last wave is a boss wave with no spawn time
    [STAGE_1, "hard", 114024], // + 0.8 * 60
    [STAGE_3, "normal", 160340],
    [STAGE_3, "hard", 266976],
  ])("%s %s: %i ms", (stageId, difficulty, expected) => {
    expect(minMsForVictory(stageId, difficulty)).toBeCloseTo(expected, 6)
  })

  it("is the time to reach the last wave plus 0.8 of its spawn time", () => {
    for (const stage of STAGES) {
      for (const difficulty of ["normal", "hard"] as const) {
        expect(minMsForVictory(stage.id, difficulty)).toBeCloseTo(
          minMsToReachWave(stage.id, difficulty, stage.waveCount) +
            0.8 * spawnTimeMs(stage.waveCount, difficulty),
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
    [STAGE_1, "normal", 10, 4265.5278315820815],
    [STAGE_1, "hard", 1, 162.5],
    [STAGE_1, "hard", 10, 21327.639157910413],
    [STAGE_3, "normal", 20, 25503.736010849843],
    [STAGE_3, "hard", 20, 127518.68005424924],
  ])("%s %s wave %i: %f", (stageId, difficulty, wave, expected) => {
    expect(maxKillGold(stageId, difficulty, wave)).toBeCloseTo(expected, 6)
  })

  it("grows with the wave", () => {
    expect(maxKillGold(STAGE_3, "normal", 11)).toBeGreaterThan(maxKillGold(STAGE_3, "normal", 10))
  })
})

describe("maxGearDrops and maxEliteDrops", () => {
  it.each<[StageId, Difficulty, number, number]>([
    [STAGE_1, "normal", 1, 5.289384143034532],
    [STAGE_1, "normal", 10, 15.767894471695607],
    [STAGE_1, "hard", 1, 8.837840896285368],
    [STAGE_1, "hard", 10, 43.73882018748107],
    [STAGE_3, "normal", 20, 32.04469805650151],
    [STAGE_3, "hard", 20, 106.91736075754636],
  ])("gear %s %s wave %i: %f", (stageId, difficulty, wave, expected) => {
    expect(maxGearDrops(stageId, difficulty, wave)).toBeCloseTo(expected, 6)
  })

  it.each<[StageId, Difficulty, number, number]>([
    // no elite wave yet: only the +3 allowance
    [STAGE_1, "normal", 4, 3],
    [STAGE_1, "normal", 5, 10.632114294781145],
    [STAGE_1, "hard", 5, 25.731987021303937],
    [STAGE_3, "normal", 20, 19.439818911831342],
    [STAGE_3, "hard", 20, 57.72611077089287],
  ])("elite %s %s wave %i: %f", (stageId, difficulty, wave, expected) => {
    expect(maxEliteDrops(stageId, difficulty, wave)).toBeCloseTo(expected, 6)
  })

  it("never counts boss waves as kills for regular drops", () => {
    // wave 10 is a boss wave: no extra non-boss kills over wave 9
    expect(maxGearDrops(STAGE_1, "normal", 10)).toBe(maxGearDrops(STAGE_1, "normal", 9))
  })
})

describe("isEliteClaimWave", () => {
  it.each<[number, boolean]>([
    [1, false],
    [4, false],
    [5, true],
    [10, false], // a boss wave
    [15, true],
    [20, false],
    [25, true],
  ])("wave %i: %s", (wave, expected) => {
    expect(isEliteClaimWave(wave)).toBe(expected)
  })
})

describe("bossesInWave", () => {
  it.each<[number, Difficulty, number]>([
    [10, "normal", 1],
    [10, "hard", 5],
    [20, "normal", 1],
    [9, "normal", 0],
    [9, "hard", 0],
    [5, "hard", 0],
  ])("wave %i on %s has %i bosses", (wave, difficulty, expected) => {
    expect(bossesInWave(wave, difficulty)).toBe(expected)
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
  waveCount: number
  difficulty: Difficulty
}

/** Everything the limits say about one stage and difficulty, computed once for all its runs. */
const buildWaveLimits = ({ stageId, waveCount, difficulty }: Configuration) => ({
  definitions: Array.from({ length: waveCount }, (_, index) =>
    effectiveWaveDefinition(index + 1, difficulty)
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
    effectiveWaveDefinition(index + 1, difficulty).composition.reduce(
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
  bosses: Array.from({ length: waveCount }, (_, index) => bossesInWave(index + 1, difficulty)),
  spawnMs: Array.from({ length: waveCount }, (_, index) => spawnTimeMs(index + 1, difficulty)),
  victoryMs: minMsForVictory(stageId, difficulty),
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
    let bossKills = 0
    for (let kill = 0; kill < definition.quantity; kill++) {
      const archetype = pickArchetype(
        definition.composition,
        limits.totalWeights[index],
        streams.spawn()
      )
      totals.killGold += limits.goldPerKill[index][archetype]
      if (archetype === "boss") {
        bossKills++
      } else if (archetype === "elite") {
        if (streams.dropChance() < GEAR_DROP_CHANCE_ELITE * dropChanceScale) totals.eliteDrops++
      } else if (streams.dropChance() < GEAR_DROP_CHANCE_REGULAR * dropChanceScale) {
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
  const configurations: Configuration[] = STAGES.flatMap((stage) =>
    (["normal", "hard"] as const).map((difficulty) => ({
      stageId: stage.id,
      waveCount: stage.waveCount,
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
    60_000
  )

  it("is sensitive: drops ten times as likely as the game's would break the limits", () => {
    const limits = buildWaveLimits({ stageId: STAGE_3, waveCount: 20, difficulty: "normal" })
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
      if (definition.wave > upToWave || definition.isBossWave) continue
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
    ["stage 1 normal, wave 10", STAGE_1, "normal", 10, 4.4],
    ["stage 5 normal, wave 30", STAGE_5, "normal", 30, 7.8],
    ["stage 5 hard, wave 30", STAGE_5, "hard", 30, 9.1],
  ])("%s: the scroll limit is about %s", (_label, stageId, difficulty, wave, expected) => {
    // feature 012: stage-based model (011's stone numbers 4.3 / 8.2 / 17.4 were for its own model)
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
    for (const wave of [1, 10, 30]) {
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
      for (let wave = 1; wave <= 30; wave++) {
        const value = limit(STAGE_5, "normal", wave, 1)
        expect(value).toBeGreaterThanOrEqual(previous)
        previous = value
      }
      expect(limit(STAGE_5, "normal", 30, 1)).toBeGreaterThan(limit(STAGE_5, "normal", 1, 1))
    }
  })

  it("has a flat allowance even for wave 1", () => {
    for (const [, limit] of limits) {
      expect(limit(STAGE_1, "normal", 1, 1)).toBeGreaterThan(3)
    }
  })
})
