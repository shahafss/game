import { describe, expect, it } from "vitest"
import {
  maxBossChests,
  maxGearDrops,
  maxFallbackGold,
  maxKillGold,
  maxMiniChests,
  maxPurityDrops,
  maxRegularKillsBy,
  maxRunLevelUpsBy,
  maxScrollDrops,
  maxStageTimeFor,
  maxStoneDrops,
  skillChestsReachedBy,
} from "@/data/runLimits"
import { gearDropChance, goldForKill, hardGearChanceFactor } from "@/data/loot.rules"
import { FALLBACK_GOLD_BASE } from "@/data/fallbackCards.config"
import { createRunRandom } from "@/data/runRandom"
import {
  chestSlotMaterialChances,
  materialBudget,
  materialDropChance,
  materialDropScales,
} from "@/data/materialDrops.rules"
import { bossTimesMs, stageLengthMs, stageNumberOf } from "@/data/stages.config"
import { ENEMY_ARCHETYPE_STATS, goldTimeScale } from "@/data/enemies.config"
import type { KillMaterialArchetype, RegularArchetype } from "@/data/enemies.config"
import {
  compositionAt,
  pickArchetype,
  scheduledSpawnsBy,
  slotsPerDraw,
  spawnRateAt,
  swarmerGroupSize,
} from "@/data/spawnSchedule.rules"
import { gearChanceShare } from "@/data/enemyBehaviour.rules"
import { SPLITTER_COPIES } from "@/data/enemyTypes.config"
import type { CompositionEntry } from "@/data/spawnSchedule.rules"
import { eventEnemiesBy, miniBossesBy, stageTimeline } from "@/data/timeline.rules"
import { bossesReachedBy } from "@/data/stages.config"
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
const STAGE_15 = toStageId("stage_15")
const STAGE_20 = toStageId("stage_20")
const STAGE_50 = toStageId("stage_50")
const KINDS: DropMaterialKind[] = ["scroll", "stone", "purity"]
const DIFFICULTIES: Difficulty[] = ["normal", "hard"]
// feature 026 T013: stage 15 joins the full-run configs (honest kill drops stay under every limit)
const FULL_RUN_CONFIGS: [StageId, Difficulty][] = [STAGE_1, STAGE_15, STAGE_20, STAGE_50].flatMap(
  (stageId) => DIFFICULTIES.map((difficulty): [StageId, Difficulty] => [stageId, difficulty])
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

/**
 * Feature 016 T014 (research R9, R11): the gold one slot can give at stage time `t`, at best. A
 * splitter slot is a family: the parent gives nothing and its copies give 6 in all (2 each), so the
 * family is worth the sum of its copies' kills. A swarmer slot is a kill of 0 gold.
 */
const goldOfSlot = (archetype: RegularArchetype, stageNumber: number, t: number): number =>
  archetype === "splitter"
    ? SPLITTER_COPIES * goldForKill(ENEMY_ARCHETYPE_STATS.splitterCopy.goldValue, stageNumber, t)
    : goldForKill(ENEMY_ARCHETYPE_STATS[archetype].goldValue, stageNumber, t)

const bestGoldPerSlot = (stageNumber: number, t: number): number =>
  Math.max(
    ...compositionAt(stageNumber, t).map((entry) => goldOfSlot(entry.archetype, stageNumber, t))
  )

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
      gold += spawned * bestGoldPerSlot(stageNumber, to)
    }
    for (const event of stageTimeline(stageNumber, difficulty)) {
      if (event.startMs > upTo) break
      gold +=
        event.kind === "miniBoss"
          ? goldForKill(ENEMY_ARCHETYPE_STATS.elite.goldValue, stageNumber, event.startMs)
          : event.count * bestGoldPerSlot(stageNumber, event.startMs)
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

// Feature 028 T006 (FR-005a, SC-008): the fallback gold cards raise the kill gold limit.
describe("maxRunLevelUpsBy", () => {
  it("is 0 at t 0 and grows with t", () => {
    for (const [stageId, difficulty] of FULL_RUN_CONFIGS) {
      const stageNumber = stageNumberOf(stageId)
      expect(maxRunLevelUpsBy(stageNumber, difficulty, 0)).toBe(0)
      let previous = 0
      for (let t = 0; t <= LENGTH; t += 15_000) {
        const levelUps = maxRunLevelUpsBy(stageNumber, difficulty, t)
        expect(levelUps).toBeGreaterThanOrEqual(previous)
        previous = levelUps
      }
      expect(previous).toBeGreaterThan(0)
    }
  })
})

describe("skillChestsReachedBy", () => {
  it("is 0 before 05:00, 1 from 05:00, 2 from 10:00 and still 2 at 15:00", () => {
    expect(skillChestsReachedBy(1, 299_999)).toBe(0)
    expect(skillChestsReachedBy(1, 300_000)).toBe(1)
    expect(skillChestsReachedBy(1, 599_999)).toBe(1)
    expect(skillChestsReachedBy(1, 600_000)).toBe(2)
    expect(skillChestsReachedBy(1, 900_000)).toBe(2)
  })
})

describe("maxFallbackGold", () => {
  it.each(FULL_RUN_CONFIGS)(
    "%s on %s is the card count x base x the end gold scale",
    (stageId, difficulty) => {
      const stageNumber = stageNumberOf(stageId)
      for (const t of [0, 120_000, 300_000, 600_000, LENGTH]) {
        const cards =
          maxRunLevelUpsBy(stageNumber, difficulty, t) + 3 * skillChestsReachedBy(stageNumber, t)
        expect(maxFallbackGold(stageId, difficulty, t)).toBeCloseTo(
          cards * FALLBACK_GOLD_BASE * goldTimeScale(stageNumber, Number.POSITIVE_INFINITY),
          6
        )
      }
    }
  )

  it("is 0 at t 0", () => {
    expect(maxFallbackGold(STAGE_1, "normal", 0)).toBe(0)
  })
})

describe("maxKillGold with fallback gold (feature 028)", () => {
  it.each(FULL_RUN_CONFIGS)(
    "%s on %s is the old sum plus maxFallbackGold, times the tolerance",
    (stageId, difficulty) => {
      const stageNumber = stageNumberOf(stageId)
      for (const t of [60_000, 300_000, LENGTH]) {
        const goldScale = goldTimeScale(stageNumber, t)
        const best = Math.max(
          ...compositionAt(stageNumber, t).map(
            (entry) => ENEMY_ARCHETYPE_STATS[entry.archetype].goldValue
          )
        )
        const oldSum =
          maxRegularKillsBy(stageNumber, difficulty, t) * best * goldScale +
          miniBossesBy(stageNumber, difficulty, t) *
            ENEMY_ARCHETYPE_STATS.elite.goldValue *
            goldScale +
          bossesReachedBy(stageNumber, t) *
            ENEMY_ARCHETYPE_STATS.boss.goldValue *
            goldTimeScale(stageNumber, Number.POSITIVE_INFINITY)
        expect(maxKillGold(stageId, difficulty, t)).toBeCloseTo(
          (oldSum + maxFallbackGold(stageId, difficulty, t)) * 1.25,
          6
        )
      }
    }
  )

  it("covers a run that takes a gold card on every level-up", () => {
    // Stages 1, 25 and 50: the most gold cards by the end give no more than the limit adds.
    for (const stageId of [STAGE_1, toStageId("stage_25"), STAGE_50]) {
      for (const difficulty of DIFFICULTIES) {
        const stageNumber = stageNumberOf(stageId)
        const cardGold = goldForKill(FALLBACK_GOLD_BASE, stageNumber, LENGTH)
        const cards = maxRunLevelUpsBy(stageNumber, difficulty, LENGTH) + 6
        expect(cards * cardGold).toBeLessThanOrEqual(
          maxFallbackGold(stageId, difficulty, LENGTH) * 1.25 // per-card rounding is covered by the tolerance
        )
      }
    }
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

  // feature 041 T003 (research R5, FR-015): the first mini-boss starts at 3:00, not 1:00
  it("opens a small chest at each mini-boss start", () => {
    expect(maxMiniChests(STAGE_1, "normal", 0)).toBe(0)
    expect(maxMiniChests(STAGE_1, "normal", 179_999)).toBe(0)
    expect(maxMiniChests(STAGE_1, "normal", 180_000)).toBe(1)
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
  chanceOf: (archetype: KillMaterialArchetype, t: number) => number
): { mean: number; variance: number } => {
  const stageNumber = stageNumberOf(stageId)
  let mean = 0
  let variance = 0
  // `isStream`: a stream draw fills `slotsPerDraw` slots, so the slots split by weight x slots;
  // an event draws one enemy at a time. A splitter slot is a family: the parent rolls nothing and
  // its 3 copies roll as splitterCopy (research R9, R10).
  const add = (
    count: number,
    composition: readonly { archetype: KillMaterialArchetype; weight: number }[],
    t: number,
    isStream: boolean
  ) => {
    const slotWeightOf = (entry: { archetype: KillMaterialArchetype; weight: number }): number =>
      isStream ? entry.weight * slotsPerDraw(entry.archetype as RegularArchetype) : entry.weight
    const totalWeight = composition.reduce((sum, entry) => sum + slotWeightOf(entry), 0)
    for (const entry of composition) {
      const isFamily = entry.archetype === "splitter"
      const rollingArchetype: KillMaterialArchetype = isFamily ? "splitterCopy" : entry.archetype
      const chance = chanceOf(rollingArchetype, t)
      const kills = ((count * slotWeightOf(entry)) / totalWeight) * (isFamily ? SPLITTER_COPIES : 1)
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
      from + 500,
      true
    )
  }
  for (const event of stageTimeline(stageNumber, difficulty)) {
    if (event.kind === "miniBoss") continue
    add(
      event.count,
      event.archetype === "mix"
        ? compositionAt(stageNumber, event.startMs)
        : [{ archetype: event.archetype as KillMaterialArchetype, weight: 1 }],
      event.startMs,
      false
    )
  }
  return { mean, variance }
}

describe("maxGearDrops", () => {
  it.each(FULL_RUN_CONFIGS)(
    "%s on %s is at least the honest mean + 4 deviations",
    (stageId, difficulty) => {
      const stageNumber = stageNumberOf(stageId)
      const chance = gearDropChance(difficulty, stageNumber)
      const { mean, variance } = honestMoments(
        stageId,
        difficulty,
        (archetype) => chance * gearChanceShare(archetype)
      )
      expect(maxGearDrops(stageId, difficulty, LENGTH)).toBeGreaterThanOrEqual(
        mean + 4 * Math.sqrt(variance)
      )
    }
  )

  // feature 026 T009 (reason: "the hard factor is derived from the new chest gear"): the limit
  // follows the new factor (0.758 on stage 1 to 0.663 on stage 50, was 0.620 to 0.608), so the
  // hard limits rose; the chance has no elite parameter any more.
  it.each([1, 20, 50])(
    "uses the hard gear chance factor of stage %i and counts the kills of the schedule",
    (stageNumber) => {
      const kills = maxRegularKillsBy(stageNumber, "hard", LENGTH)
      const chance = 0.01 * hardGearChanceFactor(stageNumber)
      expect(gearDropChance("hard", stageNumber)).toBe(chance)
      const expected = kills * chance + 4 * Math.sqrt(kills * chance * (1 - chance)) + 3
      expect(maxGearDrops(toStageId(`stage_${stageNumber}`), "hard", LENGTH)).toBeCloseTo(
        expected,
        9
      )
    }
  )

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
  // feature 026 T013 (reason: "stones halved, kills give less than before, chests per slot"): the
  // limits read the kill scales of the new model, so the stone limit is lower than before: a stone
  // kill scale is the stone budget over the scroll budget (0.009855 / 0.03226 = 0.3055, was 0.611)
  // of the scroll kill scale on normal.
  it("reads the new kill scales: the stone limit follows half of 015's stone budget", () => {
    for (const stageNumber of [1, 15, 50]) {
      const scales = materialDropScales(stageNumber, "normal", 1)
      expect(scales.stone / scales.scroll).toBeCloseTo(0.009855 / 0.03226, 9)
      expect(scales.purity / scales.stone).toBeCloseTo(0.2, 9)
    }
    const stone = maxStoneDrops(STAGE_50, "normal", LENGTH, 1)
    const scroll = maxScrollDrops(STAGE_50, "normal", LENGTH, 1)
    expect(stone).toBeLessThan(scroll)
  })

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

// ─── Worst-case run (feature 016 T018; research R11; FR-018; US3 AS5, AS6; SC-005) ────────────

const WORST_CASE_STAGES = [1, 9, 16, 17, 18, 19, 30, 50]
const RUN_AHEAD_SLOTS = 11
const MS_PER_MINUTE = 60_000
const SIGMA = 4

/**
 * The highest-gold type of the mix at `slotTime`; a splitter family wins a tie with a single type.
 * Returns the type and the gold one slot of it gives, with per-copy rounding.
 */
const bestSlot = (
  stageNumber: number,
  slotTime: number
): { archetype: RegularArchetype; gold: number; hasSplitter: boolean } => {
  const composition = compositionAt(stageNumber, slotTime)
  let best = composition[0].archetype
  let bestGold = goldOfSlot(best, stageNumber, slotTime)
  for (const entry of composition) {
    const gold = goldOfSlot(entry.archetype, stageNumber, slotTime)
    if (gold > bestGold || (gold === bestGold && entry.archetype === "splitter")) {
      best = entry.archetype
      bestGold = gold
    }
  }
  return {
    archetype: best,
    gold: bestGold,
    hasSplitter: composition.some((entry) => entry.archetype === "splitter"),
  }
}

describe("worst-case run: the highest-gold mix stays within the limits (feature 016 T018)", () => {
  const configs = WORST_CASE_STAGES.flatMap((stageNumber) =>
    DIFFICULTIES.map((difficulty): [number, Difficulty] => [stageNumber, difficulty])
  )

  // Two worst cases: every slot is the mix's highest-gold type (rounding can put a shieldbearer
  // above a splitter family, e.g. 7 against 6 on stages 17 and 18), or every slot is a splitter
  // family wherever the splitter is in the mix (US3 AS5: the most drop rolls per slot).
  const scenarios = ["highest-gold", "splitter wherever featured"] as const
  const runs = scenarios.flatMap((scenario) =>
    configs.map(([stageNumber, difficulty]): [string, number, Difficulty] => [
      scenario,
      stageNumber,
      difficulty,
    ])
  )

  it.each(runs)(
    "%s: stage %i on %s, at every whole minute",
    (scenario, stageNumber, difficulty) => {
      const slotArchetype = (slot: ReturnType<typeof bestSlot>): RegularArchetype =>
        scenario === "splitter wherever featured" && slot.hasSplitter ? "splitter" : slot.archetype
      const stageId = toStageId(`stage_${stageNumber}`)
      const scales = materialDropScales(stageNumber, difficulty, 1)
      const gearChance = gearDropChance(difficulty, stageNumber)
      const timeline = stageTimeline(stageNumber, difficulty)
      let gold = 0
      const moments: Record<"gear" | DropMaterialKind, { mean: number; variance: number }> = {
        gear: { mean: 0, variance: 0 },
        scroll: { mean: 0, variance: 0 },
        stone: { mean: 0, variance: 0 },
        purity: { mean: 0, variance: 0 },
      }
      const addKills = (
        kills: number,
        archetype: KillMaterialArchetype,
        stageTimeMs: number,
        into: typeof moments
      ): void => {
        const chances: Record<"gear" | DropMaterialKind, number> = {
          gear: gearChance * gearChanceShare(archetype),
          scroll: materialDropChance(scales, "scroll", archetype, stageTimeMs, stageNumber),
          stone: materialDropChance(scales, "stone", archetype, stageTimeMs, stageNumber),
          purity: materialDropChance(scales, "purity", archetype, stageTimeMs, stageNumber),
        }
        for (const kind of ["gear", ...KINDS] as const) {
          into[kind].mean += kills * chances[kind]
          into[kind].variance += kills * chances[kind] * (1 - chances[kind])
        }
      }
      // A slot of the best type: a splitter slot is a family of 3 copies that all die.
      const addSlots = (slots: number, archetype: RegularArchetype, stageTimeMs: number): void => {
        if (archetype === "splitter") {
          gold += slots * goldOfSlot(archetype, stageNumber, stageTimeMs)
          addKills(slots * SPLITTER_COPIES, "splitterCopy", stageTimeMs, moments)
        } else {
          gold += slots * goldOfSlot(archetype, stageNumber, stageTimeMs)
          addKills(slots, archetype, stageTimeMs, moments)
        }
      }
      let eventIndex = 0
      for (let second = 0; second * 1_000 < LENGTH; second++) {
        const from = second * 1_000
        const to = from + 1_000
        const slotTime = from + 500
        const best = bestSlot(stageNumber, slotTime)
        addSlots(
          scheduledSpawnsBy(stageNumber, difficulty, to) -
            scheduledSpawnsBy(stageNumber, difficulty, from),
          slotArchetype(best),
          slotTime
        )
        while (eventIndex < timeline.length && timeline[eventIndex].startMs < to) {
          const event = timeline[eventIndex++]
          if (event.kind === "miniBoss") {
            gold += goldForKill(ENEMY_ARCHETYPE_STATS.elite.goldValue, stageNumber, event.startMs)
            continue
          }
          const eventBest = bestSlot(stageNumber, event.startMs)
          addSlots(event.count, slotArchetype(eventBest), event.startMs)
        }
        for (const bossTime of bossTimesMs(stageNumber)) {
          if (bossTime > from && bossTime <= to) {
            gold += goldForKill(ENEMY_ARCHETYPE_STATS.boss.goldValue, stageNumber, bossTime)
          }
        }

        if (to % MS_PER_MINUTE !== 0) continue
        // Swarmer run-ahead: up to 11 more kills than the schedule (research R5).
        const withRunAhead = {
          gear: { ...moments.gear },
          scroll: { ...moments.scroll },
          stone: { ...moments.stone },
          purity: { ...moments.purity },
        }
        addKills(RUN_AHEAD_SLOTS, "swarmer", to, withRunAhead)
        expect(gold).toBeLessThanOrEqual(maxKillGold(stageId, difficulty, to))
        expect(
          withRunAhead.gear.mean + SIGMA * Math.sqrt(withRunAhead.gear.variance)
        ).toBeLessThanOrEqual(maxGearDrops(stageId, difficulty, to))
        for (const kind of KINDS) {
          expect(
            withRunAhead[kind].mean + SIGMA * Math.sqrt(withRunAhead[kind].variance)
          ).toBeLessThanOrEqual(materialLimit[kind](stageId, difficulty, to, 1))
        }
      }
    }
  )

  it("the splitter is in the mix on 16 from 06:00, on 17-19, and never on 30 or 50", () => {
    const hasSplitterAt = (stageNumber: number, minute: number): boolean =>
      compositionAt(stageNumber, minute * MS_PER_MINUTE).some(
        (entry) => entry.archetype === "splitter"
      )
    expect(hasSplitterAt(16, 5)).toBe(false)
    expect(hasSplitterAt(16, 6)).toBe(true)
    for (const stageNumber of [17, 18, 19]) {
      expect(hasSplitterAt(stageNumber, 6)).toBe(true)
      // Earlier entry on the later stages: max(2, 6 - (s - 16)) minutes.
      const entryMinute = Math.max(2, 6 - (stageNumber - 16))
      expect(
        compositionAt(stageNumber, entryMinute * MS_PER_MINUTE - 1).some(
          (entry) => entry.archetype === "splitter"
        )
      ).toBe(false)
      expect(hasSplitterAt(stageNumber, entryMinute)).toBe(true)
    }
    for (const stageNumber of [30, 50]) {
      for (let minute = 1; minute <= 15; minute++) {
        expect(hasSplitterAt(stageNumber, minute)).toBe(false)
      }
    }
  })

  // US3 AS6: the only input this feature changes in maxKillGold is the mix's best gold value.
  // Feature 028: the rebuilt sum also adds maxFallbackGold (the gold cards), before the tolerance.
  it.each(configs)(
    "maxKillGold on stage %i, %s is rebuilt from its parts",
    (stageNumber, difficulty) => {
      const stageId = toStageId(`stage_${stageNumber}`)
      for (let minute = 1; minute <= 15; minute++) {
        const t = minute * MS_PER_MINUTE
        const bestGoldValue = Math.max(
          ...compositionAt(stageNumber, t).map(
            (entry) => ENEMY_ARCHETYPE_STATS[entry.archetype].goldValue
          )
        )
        const expected =
          (maxRegularKillsBy(stageNumber, difficulty, t) *
            bestGoldValue *
            goldTimeScale(stageNumber, t) +
            miniBossesBy(stageNumber, difficulty, t) *
              ENEMY_ARCHETYPE_STATS.elite.goldValue *
              goldTimeScale(stageNumber, t) +
            bossesReachedBy(stageNumber, t) *
              ENEMY_ARCHETYPE_STATS.boss.goldValue *
              goldTimeScale(stageNumber, stageLengthMs(stageNumber)) +
            maxFallbackGold(stageId, difficulty, t)) *
          1.25
        expect(maxKillGold(stageId, difficulty, t)).toBeCloseTo(expected, 6)
      }
    }
  )

  // The material limits move only by normalization (research R11): a full run's expected drops
  // (stream, events, chest slots) equal the stage's budget. Feature 026: "chests roll per slot".
  it.each([1, 9, 16, 30, 50])(
    "stage %i: the expected full-run drops equal the budget",
    (stageNumber) => {
      for (const difficulty of DIFFICULTIES) {
        const scales = materialDropScales(stageNumber, difficulty, 1)
        for (const kind of KINDS) {
          const chanceOf = (archetype: KillMaterialArchetype, t: number): number =>
            materialDropChance(scales, kind, archetype, t, stageNumber)
          const meanChance = (
            composition: readonly CompositionEntry[],
            t: number,
            isStream: boolean
          ): number => {
            let totalWeight = 0
            let weighted = 0
            for (const entry of composition) {
              const slotWeight = isStream
                ? entry.weight * slotsPerDraw(entry.archetype)
                : entry.weight
              totalWeight += slotWeight
              weighted += slotWeight * chanceOf(entry.archetype, t)
            }
            return weighted / totalWeight
          }
          const rate = (t: number, composition: readonly CompositionEntry[]): number =>
            spawnRateAt(stageNumber, difficulty, t) * meanChance(composition, t, true)
          let expected = 0
          for (let from = 0; from < LENGTH; from += 1_000) {
            const middle = from + 500
            const composition = compositionAt(stageNumber, middle)
            expected +=
              (rate(from, composition) +
                4 * rate(middle, composition) +
                rate(from + 1_000, composition)) /
              6
          }
          for (const event of stageTimeline(stageNumber, difficulty)) {
            if (event.kind === "miniBoss") {
              // feature 026: chests roll per slot (0.38 extra slots in a mini chest)
              expected += 0.38 * chestSlotMaterialChances("mini", stageNumber, event.startMs)[kind]
            } else {
              expected +=
                event.count *
                (event.archetype === "mix"
                  ? meanChance(compositionAt(stageNumber, event.startMs), event.startMs, false)
                  : chanceOf(event.archetype as KillMaterialArchetype, event.startMs))
            }
          }
          bossTimesMs(stageNumber).forEach((bossTime, index) => {
            expected +=
              [0.65, 0.95, 1.25][index] *
              chestSlotMaterialChances("boss", stageNumber, bossTime)[kind]
          })
          expect(expected).toBeCloseTo(materialBudget(kind, stageNumber, difficulty), 6)
        }
      }
    }
  )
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
  const gearChance = gearDropChance(difficulty, stageNumber) * dropChanceScale
  const timeline = stageTimeline(stageNumber, difficulty)
  let eventIndex = 0
  let killGold = 0
  let gearDrops = 0
  const materials: Record<DropMaterialKind, number> = { scroll: 0, stone: 0, purity: 0 }

  const killOne = (archetype: KillMaterialArchetype, t: number): void => {
    // The parent of a splitter family gives nothing (its copies do, research R9, R10).
    if (archetype === "splitter") return
    killGold += goldForKill(ENEMY_ARCHETYPE_STATS[archetype].goldValue, stageNumber, t)
    if (streams.dropChance() < gearChance * gearChanceShare(archetype)) gearDrops++
    for (const kind of KINDS) {
      if (
        streams.dropChance() <
        materialDropChance(scales, kind, archetype, t, stageNumber) * dropChanceScale
      ) {
        materials[kind]++
      }
    }
  }

  // A splitter slot is a family of 3 copies that all die; any other draw is one kill.
  const kill = (archetype: KillMaterialArchetype, t: number): void => {
    if (archetype !== "splitter") {
      killOne(archetype, t)
      return
    }
    for (let copy = 0; copy < SPLITTER_COPIES; copy++) killOne("splitterCopy", t)
  }

  // The stream spends slots like the director: a swarmer draw fills a whole group and may run
  // ahead of the schedule (research R5).
  let slotsUsed = 0
  for (let second = 0; second * 1_000 < LENGTH; second++) {
    const from = second * 1_000
    const to = from + 1_000
    const middle = from + 500
    const dueSlots = scheduledSpawnsBy(stageNumber, difficulty, to)
    const composition = compositionAt(stageNumber, middle)
    while (slotsUsed < dueSlots) {
      const archetype = pickArchetype(composition, streams.spawn)
      const members = archetype === "swarmer" ? swarmerGroupSize(streams.spawn) : 1
      for (let member = 0; member < members; member++) kill(archetype, middle)
      slotsUsed += members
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
