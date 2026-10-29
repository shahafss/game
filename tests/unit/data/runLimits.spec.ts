import { describe, expect, it } from "vitest"
import {
  maxBossChests,
  maxGearDrops,
  maxKillGold,
  maxMiniChests,
  maxPurityDrops,
  maxRegularKillsBy,
  maxScrollDrops,
  maxStageTimeFor,
  maxStoneDrops,
} from "@/data/runLimits"
import { gearDropChance, goldForKill } from "@/data/loot.rules"
import { createRunRandom } from "@/data/runRandom"
import { materialDropChance, materialDropScales } from "@/data/materialDrops.rules"
import { bossTimesMs, stageLengthMs, stageNumberOf } from "@/data/stages.config"
import { ENEMY_ARCHETYPE_STATS } from "@/data/enemies.config"
import type { EnemyArchetype, RegularArchetype } from "@/data/enemies.config"
import { compositionAt, pickArchetype, scheduledSpawnsBy } from "@/data/spawnSchedule.rules"
import type { CompositionEntry } from "@/data/spawnSchedule.rules"
import { eventEnemiesBy, miniBossesBy, stageTimeline } from "@/data/timeline.rules"
import { toStageId } from "@/types/ids"
import type { StageId } from "@/types/ids"
import type { DropMaterialKind } from "@/types/material"
import type { Difficulty } from "@/types/stages"

// Feature 015 T011 (research R7; FR-035-FR-038): "feature 015: waves replaced by stage time". This
// file replaces the wave-based run limits tests (reason, FR-049): spawnTimeMs, minMsToReachWave,
// minMsForVictory, maxEliteDrops, isEliteClaimWave, bossesInWave and bossesUpToWave are removed
// with their subjects. Their successors: maxStageTimeFor (the duration rule), maxRegularKillsBy
// (spawnTimeMs / minMsToReachWave), maxMiniChests (maxEliteDrops / isEliteClaimWave) and
// maxBossChests (bossesInWave / bossesUpToWave). The maxKillGold, gear and material limit cases
// are rewritten on stage time, and the SC-003 property test plays timed runs.

const STAGE_1 = toStageId("stage_1")
const STAGE_20 = toStageId("stage_20")
const STAGE_50 = toStageId("stage_50")
const KINDS: DropMaterialKind[] = ["scroll", "stone", "purity"]
const DIFFICULTIES: Difficulty[] = ["normal", "hard"]
const FULL_RUN_CONFIGS: [StageId, Difficulty][] = [STAGE_1, STAGE_20, STAGE_50].flatMap((stageId) =>
  DIFFICULTIES.map((difficulty): [StageId, Difficulty] => [stageId, difficulty])
)
const LENGTH = stageLengthMs(1)

const materialLimit = {
  scroll: maxScrollDrops,
  stone: maxStoneDrops,
  purity: maxPurityDrops,
} as const

describe("maxStageTimeFor", () => {
  it("is elapsed x 1.02 + 3 s", () => {
    expect(maxStageTimeFor(60_000)).toBe(64_200)
    expect(maxStageTimeFor(0)).toBe(3_000)
    expect(maxStageTimeFor(900_000)).toBeCloseTo(921_000, 6)
  })

  it("is strictly increasing in the elapsed time", () => {
    expect(maxStageTimeFor(1_001)).toBeGreaterThan(maxStageTimeFor(1_000))
  })
})

describe("maxRegularKillsBy", () => {
  it("is the scheduled spawns plus the events' enemies", () => {
    expect(maxRegularKillsBy(1, "normal", 75_000)).toBe(scheduledSpawnsBy(1, "normal", 75_000) + 24)
    for (const difficulty of DIFFICULTIES) {
      for (const t of [0, 60_000, 450_000, LENGTH]) {
        expect(maxRegularKillsBy(20, difficulty, t)).toBe(
          scheduledSpawnsBy(20, difficulty, t) + eventEnemiesBy(20, difficulty, t)
        )
      }
    }
  })

  it("never falls with time and is 0 at the start", () => {
    expect(maxRegularKillsBy(1, "normal", 0)).toBe(0)
    let previous = 0
    for (let t = 0; t <= LENGTH; t += 1_000) {
      const kills = maxRegularKillsBy(50, "hard", t)
      expect(kills).toBeGreaterThanOrEqual(previous)
      previous = kills
    }
  })
})

describe("maxKillGold", () => {
  /** The gold of a run that kills every scheduled enemy at its spawn time, with the best value. */
  const honestGold = (stageId: StageId, difficulty: Difficulty, upTo: number): number => {
    const stageNumber = stageNumberOf(stageId)
    let gold = 0
    for (let second = 0; second * 1_000 < upTo; second++) {
      const from = second * 1_000
      const to = Math.min(from + 1_000, upTo)
      const spawned =
        scheduledSpawnsBy(stageNumber, difficulty, to) -
        scheduledSpawnsBy(stageNumber, difficulty, from)
      const best = Math.max(
        ...compositionAt(stageNumber, to).map(
          (entry) => ENEMY_ARCHETYPE_STATS[entry.archetype].goldValue
        )
      )
      gold += spawned * goldForKill(best, stageNumber, to)
    }
    for (const event of stageTimeline(stageNumber, difficulty)) {
      if (event.startMs > upTo) break
      gold +=
        event.kind === "miniBoss"
          ? goldForKill(ENEMY_ARCHETYPE_STATS.elite.goldValue, stageNumber, event.startMs)
          : event.count *
            goldForKill(
              Math.max(
                ...compositionAt(stageNumber, event.startMs).map(
                  (entry) => ENEMY_ARCHETYPE_STATS[entry.archetype].goldValue
                )
              ),
              stageNumber,
              event.startMs
            )
    }
    for (const bossTime of bossTimesMs(stageNumber)) {
      if (bossTime <= upTo) {
        gold += goldForKill(ENEMY_ARCHETYPE_STATS.boss.goldValue, stageNumber, bossTime)
      }
    }
    return gold
  }

  it.each(FULL_RUN_CONFIGS)(
    "%s on %s is at least the honest gold at every minute",
    (stageId, difficulty) => {
      for (let minute = 1; minute <= 15; minute++) {
        expect(maxKillGold(stageId, difficulty, minute * 60_000)).toBeGreaterThanOrEqual(
          honestGold(stageId, difficulty, minute * 60_000)
        )
      }
    }
  )

  it("is monotone in t", () => {
    for (const [stageId, difficulty] of FULL_RUN_CONFIGS) {
      let previous = 0
      for (let t = 0; t <= LENGTH; t += 5_000) {
        const gold = maxKillGold(stageId, difficulty, t)
        expect(gold).toBeGreaterThanOrEqual(previous)
        previous = gold
      }
    }
  })

  it("counts a boss's gold from its boss time and grows with the stage's count multiplier", () => {
    const justBefore = maxKillGold(STAGE_1, "normal", 299_999)
    const atBoss = maxKillGold(STAGE_1, "normal", 300_000)
    expect(atBoss - justBefore).toBeGreaterThan(ENEMY_ARCHETYPE_STATS.boss.goldValue)
    expect(maxKillGold(STAGE_50, "normal", LENGTH)).toBeGreaterThan(
      maxKillGold(STAGE_1, "normal", LENGTH)
    )
    expect(maxKillGold(STAGE_1, "hard", LENGTH)).toBeGreaterThan(
      maxKillGold(STAGE_1, "normal", LENGTH)
    )
  })

  it("throws for an unknown stage", () => {
    expect(() => maxKillGold(toStageId("stage_99"), "normal", 1_000)).toThrow()
  })
})

describe("maxBossChests and maxMiniChests", () => {
  it("opens a boss chest at each boss time", () => {
    expect(maxBossChests(STAGE_1, 0)).toBe(0)
    expect(maxBossChests(STAGE_1, 299_999)).toBe(0)
    expect(maxBossChests(STAGE_1, 300_000)).toBe(1)
    expect(maxBossChests(STAGE_1, 599_999)).toBe(1)
    expect(maxBossChests(STAGE_1, 600_000)).toBe(2)
    expect(maxBossChests(STAGE_1, 900_000)).toBe(3)
    expect(maxBossChests(STAGE_50, 900_000)).toBe(3)
  })

  it("opens a small chest at each mini-boss start", () => {
    expect(maxMiniChests(STAGE_1, "normal", 0)).toBe(0)
    expect(maxMiniChests(STAGE_1, "normal", 59_999)).toBe(0)
    expect(maxMiniChests(STAGE_1, "normal", 60_000)).toBe(1)
    for (const [stageId, difficulty] of FULL_RUN_CONFIGS) {
      const stageNumber = stageNumberOf(stageId)
      expect(maxMiniChests(stageId, difficulty, LENGTH)).toBe(
        miniBossesBy(stageNumber, difficulty, LENGTH)
      )
    }
  })

  it("throws for an unknown stage", () => {
    expect(() => maxBossChests(toStageId("stage_99"), 1_000)).toThrow()
    expect(() => maxMiniChests(toStageId("stage_99"), "normal", 1_000)).toThrow()
  })
})

/**
 * The mean and variance of the drops of an honest full run, from the model itself: every scheduled
 * enemy and event enemy, each at its own spawn second and type.
 */
const honestMoments = (
  stageId: StageId,
  difficulty: Difficulty,
  chanceOf: (archetype: EnemyArchetype, t: number) => number
): { mean: number; variance: number } => {
  const stageNumber = stageNumberOf(stageId)
  let mean = 0
  let variance = 0
  const add = (
    count: number,
    composition: readonly { archetype: EnemyArchetype; weight: number }[],
    t: number
  ) => {
    const totalWeight = composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of composition) {
      const chance = chanceOf(entry.archetype, t)
      const kills = (count * entry.weight) / totalWeight
      mean += kills * chance
      variance += kills * chance * (1 - chance)
    }
  }
  for (let second = 0; second * 1_000 < LENGTH; second++) {
    const from = second * 1_000
    const to = from + 1_000
    add(
      scheduledSpawnsBy(stageNumber, difficulty, to) -
        scheduledSpawnsBy(stageNumber, difficulty, from),
      compositionAt(stageNumber, from + 500),
      from + 500
    )
  }
  for (const event of stageTimeline(stageNumber, difficulty)) {
    if (event.kind === "miniBoss") continue
    add(
      event.count,
      event.archetype === "mix"
        ? compositionAt(stageNumber, event.startMs)
        : [{ archetype: event.archetype as EnemyArchetype, weight: 1 }],
      event.startMs
    )
  }
  return { mean, variance }
}

describe("maxGearDrops", () => {
  it.each(FULL_RUN_CONFIGS)(
    "%s on %s is at least the honest mean + 4 deviations",
    (stageId, difficulty) => {
      const stageNumber = stageNumberOf(stageId)
      const chance = gearDropChance(false, difficulty, stageNumber)
      const { mean, variance } = honestMoments(stageId, difficulty, () => chance)
      expect(maxGearDrops(stageId, difficulty, LENGTH)).toBeGreaterThanOrEqual(
        mean + 4 * Math.sqrt(variance)
      )
    }
  )

  it("uses the hard gear chance factor of the stage and counts the kills of the schedule", () => {
    const kills = maxRegularKillsBy(20, "hard", LENGTH)
    const chance = gearDropChance(false, "hard", 20)
    const expected = kills * chance + 4 * Math.sqrt(kills * chance * (1 - chance)) + 3
    expect(maxGearDrops(STAGE_20, "hard", LENGTH)).toBeCloseTo(expected, 9)
  })

  it("has a flat allowance at the start and never falls with time", () => {
    expect(maxGearDrops(STAGE_1, "normal", 0)).toBe(3)
    let previous = 0
    for (let t = 0; t <= LENGTH; t += 30_000) {
      const value = maxGearDrops(STAGE_50, "normal", t)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
  })
})

describe("maxScrollDrops, maxStoneDrops and maxPurityDrops", () => {
  for (const kind of KINDS) {
    it.each(FULL_RUN_CONFIGS)(
      `${kind}, %s on %s: at least the honest mean + 4 deviations`,
      (stageId, difficulty) => {
        const stageNumber = stageNumberOf(stageId)
        const scales = materialDropScales(stageNumber, difficulty, 1)
        const { mean, variance } = honestMoments(stageId, difficulty, (archetype, t) =>
          materialDropChance(scales, kind, archetype, t, stageNumber)
        )
        expect(materialLimit[kind](stageId, difficulty, LENGTH, 1)).toBeGreaterThanOrEqual(
          mean + 4 * Math.sqrt(variance)
        )
      }
    )

    it(`${kind}: factor 0.1 lowers the mean part tenfold`, () => {
      const full = materialLimit[kind](STAGE_20, "normal", LENGTH, 1)
      const tenth = materialLimit[kind](STAGE_20, "normal", LENGTH, 0.1)
      expect(tenth).toBeLessThan(full)
      // The deviation part falls with the square root, so the part above the allowance falls by
      // at most 1 / sqrt(10).
      expect(tenth - 3).toBeLessThanOrEqual((full - 3) * 0.32)
    })
  }

  it("has a Purity limit lower than the stone limit, and a stone limit lower than the scroll limit", () => {
    for (const t of [60_000, 450_000, LENGTH]) {
      expect(maxPurityDrops(STAGE_20, "normal", t, 1)).toBeLessThan(
        maxStoneDrops(STAGE_20, "normal", t, 1)
      )
      expect(maxStoneDrops(STAGE_20, "normal", t, 1)).toBeLessThan(
        maxScrollDrops(STAGE_20, "normal", t, 1)
      )
    }
  })

  it("grows with time and has a flat allowance at the start", () => {
    for (const kind of KINDS) {
      let previous = 0
      for (let t = 0; t <= LENGTH; t += 30_000) {
        const value = materialLimit[kind](STAGE_20, "normal", t, 1)
        expect(value).toBeGreaterThanOrEqual(previous)
        previous = value
      }
      expect(materialLimit[kind](STAGE_1, "normal", 0, 1)).toBe(3)
    }
  })
})

// ─── Property test (SC-003) ──────────────────────────────────────────────────────────────────

const RUNS_PER_CONFIG = 300
const CHECK_EVERY_MS = 15_000

const seedForRun = (runIndex: number): string => (runIndex + 1).toString(16).padStart(32, "0")

/**
 * Plays one honest run with the real schedule, mix and chances (every scheduled enemy dies at its
 * spawn second) and returns the first limit it broke at a checkpoint (or null).
 * `dropChanceScale` only exists to prove the check can fail.
 */
const findLimitBreach = (
  stageId: StageId,
  difficulty: Difficulty,
  runIndex: number,
  dropChanceScale = 1
): string | null => {
  const stageNumber = stageNumberOf(stageId)
  const { streams } = createRunRandom(seedForRun(runIndex))
  const scales = materialDropScales(stageNumber, difficulty, 1)
  const gearChance = gearDropChance(false, difficulty, stageNumber) * dropChanceScale
  const timeline = stageTimeline(stageNumber, difficulty)
  let eventIndex = 0
  let killGold = 0
  let gearDrops = 0
  const materials: Record<DropMaterialKind, number> = { scroll: 0, stone: 0, purity: 0 }

  const kill = (archetype: EnemyArchetype, t: number): void => {
    killGold += goldForKill(ENEMY_ARCHETYPE_STATS[archetype].goldValue, stageNumber, t)
    if (streams.dropChance() < gearChance) gearDrops++
    for (const kind of KINDS) {
      if (
        streams.dropChance() <
        materialDropChance(scales, kind, archetype, t, stageNumber) * dropChanceScale
      ) {
        materials[kind]++
      }
    }
  }

  for (let second = 0; second * 1_000 < LENGTH; second++) {
    const from = second * 1_000
    const to = from + 1_000
    const middle = from + 500
    const spawned =
      scheduledSpawnsBy(stageNumber, difficulty, to) -
      scheduledSpawnsBy(stageNumber, difficulty, from)
    const composition = compositionAt(stageNumber, middle)
    for (let enemy = 0; enemy < spawned; enemy++) {
      kill(pickArchetype(composition, streams.spawn), middle)
    }
    while (eventIndex < timeline.length && timeline[eventIndex].startMs < to) {
      const event = timeline[eventIndex++]
      if (event.kind === "miniBoss") {
        killGold += goldForKill(ENEMY_ARCHETYPE_STATS.elite.goldValue, stageNumber, event.startMs)
        continue
      }
      const eventMix: readonly CompositionEntry[] =
        event.archetype === "mix"
          ? compositionAt(stageNumber, event.startMs)
          : [{ archetype: event.archetype as RegularArchetype, weight: 1 }]
      for (let enemy = 0; enemy < event.count; enemy++) {
        kill(pickArchetype(eventMix, streams.spawn), event.startMs)
      }
    }
    for (const bossTime of bossTimesMs(stageNumber)) {
      if (bossTime > from && bossTime <= to) {
        killGold += goldForKill(ENEMY_ARCHETYPE_STATS.boss.goldValue, stageNumber, bossTime)
      }
    }

    if (to % CHECK_EVERY_MS !== 0) continue
    if (killGold > maxKillGold(stageId, difficulty, to)) {
      return `t=${to}: kill gold ${killGold} over ${maxKillGold(stageId, difficulty, to)}`
    }
    if (gearDrops > maxGearDrops(stageId, difficulty, to)) {
      return `t=${to}: ${gearDrops} gear drops over ${maxGearDrops(stageId, difficulty, to)}`
    }
    for (const kind of KINDS) {
      const limit = materialLimit[kind](stageId, difficulty, to, 1)
      if (materials[kind] > limit) return `t=${to}: ${materials[kind]} ${kind} drops over ${limit}`
    }
  }
  return null
}

describe("run limits hold for simulated honest runs (SC-003)", () => {
  it.each(FULL_RUN_CONFIGS)(
    "%s on %s: 300 fixed-seed runs stay within every limit",
    (stageId, difficulty) => {
      const breaches: string[] = []
      for (let runIndex = 0; runIndex < RUNS_PER_CONFIG; runIndex++) {
        const breach = findLimitBreach(stageId, difficulty, runIndex)
        if (breach !== null) breaches.push(`run ${runIndex}: ${breach}`)
      }
      expect(breaches).toEqual([])
    },
    120_000
  )

  it("is sensitive: drops ten times as likely as the game's would break the limits", () => {
    const breaches = Array.from({ length: 20 }, (_, runIndex) =>
      findLimitBreach(STAGE_20, "normal", runIndex, 10)
    ).filter((breach) => breach !== null)
    expect(breaches.length).toBeGreaterThan(0)
  })
})
