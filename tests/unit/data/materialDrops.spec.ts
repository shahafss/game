import { describe, expect, it } from "vitest"
import {
  BOSS_CHEST_SLOT_WEIGHT,
  HARD_MATERIAL_MULTIPLIER,
  MATERIAL_ARCHETYPE_WEIGHT,
  MATERIAL_BUDGET_PER_MINUTE_STAGE_1,
  MATERIAL_CURVE_GAIN,
  MATERIAL_CURVE_LEVELLING,
  MATERIAL_FACTOR_FLOOR,
  MATERIAL_FACTOR_FULL_STAGES,
  MATERIAL_FACTOR_STEP,
  MATERIAL_TIME_RISE,
  MINI_CHEST_SLOT_WEIGHT,
  SCROLL_RANK_LEVELLING,
  SCROLL_RANK_ODDS_LIMIT,
  SCROLL_RANK_ODDS_STAGE_1,
} from "@/data/materialDrops.config"
import {
  chestSlotMaterialChances,
  expectedExtraSlots,
  expectedRunMaterials,
  highestUnlockedStageNumber,
  materialBudget,
  materialBudgetCurve,
  materialDropChance,
  materialDropScales,
  materialFactor,
  rollScrollRank,
  scrollRankOfDrop,
  scrollRankOdds,
} from "@/data/materialDrops.rules"
import { CHEST_DROP_COUNT_ODDS } from "@/data/loot.config"
import { rollChestLoot } from "@/data/loot.rules"
import { createRng, deriveSeed } from "@/data/rng"
import { STAGE_COUNT, bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { REGULAR_ARCHETYPES } from "@/data/enemies.config"
import type { KillMaterialArchetype, RegularArchetype } from "@/data/enemies.config"
import {
  compositionAt,
  pickArchetype,
  scheduledSpawnsBy,
  slotsPerDraw,
  spawnRateAt,
  swarmerGroupSize,
} from "@/data/spawnSchedule.rules"
import type { CompositionEntry } from "@/data/spawnSchedule.rules"
import { miniBossesBy, stageTimeline } from "@/data/timeline.rules"
import type { DropMaterialKind, MaterialDropScales, ScrollRank } from "@/types/material"
import type { Difficulty } from "@/types/stages"

// Feature 012 T012 (research R7, R8, R17; FR-005a-c, SC-002): the stage-based drop model.
// Feature 015 T010 (research R9 "Material budget per minute"; FR-044): "feature 015: waves replaced
// by stage time". The budget is per stage minute, the chances are read at stage time, and a full
// run's expected drops (kills of the schedule and the timeline, mini chests and boss chests) equal
// the budget. `stageWaveTable` and the wave tables are gone; their successors are the schedule
// (spawnSchedule.rules) and the timeline (timeline.rules).

const KINDS: DropMaterialKind[] = ["scroll", "stone", "purity"]
const RANKS: ScrollRank[] = ["low", "medium", "high", "highest"]
const DIFFICULTIES: Difficulty[] = ["normal", "hard"]

// feature 026: expected extra slots (drops 2-3) of a chest = p2 + 2 x p3 of CHEST_DROP_COUNT_ODDS
const MINI_EXTRA_SLOTS = 0.22 + 2 * 0.08
const BOSS_EXTRA_SLOTS = [0.35 + 2 * 0.15, 0.45 + 2 * 0.25, 0.45 + 2 * 0.4]

/**
 * The expected drops of a full run of the stage, integrated independently of the rules (0.1-s
 * midpoint steps): the regular stream, the timeline's events, the mini-bosses' small chests and
 * the 3 boss chests.
 */
const expectedKillDropsOfRun = (
  scales: MaterialDropScales,
  kind: DropMaterialKind,
  stageNumber: number,
  difficulty: Difficulty,
  slotsOf: (archetype: RegularArchetype) => number = slotsPerDraw
): number => {
  const length = stageLengthMs(stageNumber)
  const step = 100
  let expected = 0
  for (let t = step / 2; t < length; t += step) {
    // feature 016 (research R5): a stream draw fills `slotsOf` scheduled slots, so the share of a
    // type among the scheduled enemies is weight x slots; events have a factor of 1 (below).
    let perEnemy = 0
    const composition = compositionAt(stageNumber, t)
    const totalSlotWeight = composition.reduce(
      (sum, entry) => sum + entry.weight * slotsOf(entry.archetype),
      0
    )
    for (const entry of composition) {
      perEnemy +=
        ((entry.weight * slotsOf(entry.archetype)) / totalSlotWeight) *
        materialDropChance(scales, kind, entry.archetype, t, stageNumber)
    }
    expected += spawnRateAt(stageNumber, difficulty, t) * (step / 1000) * perEnemy
  }
  for (const event of stageTimeline(stageNumber, difficulty)) {
    if (event.kind === "miniBoss") continue
    const mix =
      event.archetype === "mix"
        ? compositionAt(stageNumber, event.startMs)
        : [{ archetype: event.archetype as KillMaterialArchetype, weight: 1 }]
    const totalWeight = mix.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of mix) {
      expected +=
        event.count *
        (entry.weight / totalWeight) *
        materialDropChance(scales, kind, entry.archetype, event.startMs, stageNumber)
    }
  }
  return expected
}

/** Feature 026: the extra slots of the full run's chests, each at its slot chance and the factor. */
const expectedChestDropsOfRun = (
  kind: DropMaterialKind,
  stageNumber: number,
  difficulty: Difficulty,
  factor: number
): number => {
  let expected = 0
  for (const event of stageTimeline(stageNumber, difficulty)) {
    if (event.kind !== "miniBoss") continue
    expected +=
      MINI_EXTRA_SLOTS * factor * chestSlotMaterialChances("mini", stageNumber, event.startMs)[kind]
  }
  bossTimesMs(stageNumber).forEach((bossTime, index) => {
    expected +=
      BOSS_EXTRA_SLOTS[index] *
      factor *
      chestSlotMaterialChances("boss", stageNumber, bossTime)[kind]
  })
  return expected
}

const expectedDropsOfRun = (
  scales: MaterialDropScales,
  kind: DropMaterialKind,
  stageNumber: number,
  difficulty: Difficulty,
  factor = 1,
  slotsOf: (archetype: RegularArchetype) => number = slotsPerDraw
): number =>
  expectedKillDropsOfRun(scales, kind, stageNumber, difficulty, slotsOf) +
  expectedChestDropsOfRun(kind, stageNumber, difficulty, factor)

describe("constants (data-model.md)", () => {
  it("match the approved model", () => {
    // feature 015: budget per stage minute, fitted in T013 (the start values were the per-wave values x 60 / 22)
    // feature 026: stones halved, purity a fifth of stones (research R5)
    expect(MATERIAL_BUDGET_PER_MINUTE_STAGE_1).toEqual({
      scroll: 0.03226,
      stone: 0.009855,
      purity: 0.001971,
    })
    expect(MINI_CHEST_SLOT_WEIGHT).toBe(1200)
    expect(BOSS_CHEST_SLOT_WEIGHT).toBe(1500)
    expect(MATERIAL_CURVE_GAIN).toBe(15)
    expect(MATERIAL_CURVE_LEVELLING).toBe(38.75)
    expect(HARD_MATERIAL_MULTIPLIER).toBe(1.5)
    expect(MATERIAL_ARCHETYPE_WEIGHT).toEqual({
      grunt: 1,
      runner: 1,
      brute: 3,
      // feature 016: the caster is replaced by the Shaman (same weight 3); new types per research R1
      swarmer: 0.25,
      shaman: 3,
      bomber: 3,
      shieldbearer: 3,
      splitter: 3,
      splitterCopy: 1,
    })
    expect(MATERIAL_TIME_RISE).toBe(1.02 ** 9)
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

describe("materialBudgetCurve", () => {
  // Refit in feature 015 T013 (reason: "feature 015: waves replaced by stage time"; was 2.401 /
  // 6.789 / 12.53): the old curve absorbed the growing wave length.
  it("is 1 on stage 1 and rises to about 2.471 / 6.814 / 11.76 on stages 5 / 20 / 50", () => {
    expect(materialBudgetCurve(1)).toBe(1)
    expect(Math.abs(materialBudgetCurve(5) - 2.471)).toBeLessThan(0.01)
    expect(Math.abs(materialBudgetCurve(20) - 6.814)).toBeLessThan(0.01)
    expect(Math.abs(materialBudgetCurve(50) - 11.764)).toBeLessThan(0.01)
  })

  it("is strictly rising over stages 1-200 and treats stages below 1 as stage 1", () => {
    for (let stage = 1; stage < 200; stage++) {
      expect(materialBudgetCurve(stage + 1)).toBeGreaterThan(materialBudgetCurve(stage))
    }
    expect(materialBudgetCurve(0)).toBe(1)
  })
})

describe("materialBudget", () => {
  it("is the per-minute budget times the curve times the stage minutes (normal)", () => {
    const minutes = stageLengthMs(1) / 60_000
    expect(minutes).toBe(15)
    expect(Math.abs(materialBudget("scroll", 1, "normal") - 0.03226 * 15)).toBeLessThan(1e-9)
    for (const stage of [1, 5, 11, 21, 41, 50]) {
      expect(
        Math.abs(
          materialBudget("scroll", stage, "normal") -
            MATERIAL_BUDGET_PER_MINUTE_STAGE_1.scroll * materialBudgetCurve(stage) * minutes
        )
      ).toBeLessThan(1e-9)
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

  // The per-minute constants are rounded to 3-4 significant digits (research R6, T010 start values;
  // T013 refits them), so the ratios hold to a relative 2e-3, not to floating point.
  // feature 026: stones halved, so a stone is 0.11 / 0.18 / 2 of a scroll (was 0.11 / 0.18)
  it("makes a stone 0.11 / 0.18 / 2 of a scroll and a Purity Stone a fifth of a stone on every stage", () => {
    for (let stage = 1; stage <= 50; stage++) {
      const scroll = materialBudget("scroll", stage, "normal")
      const stone = materialBudget("stone", stage, "normal")
      const purity = materialBudget("purity", stage, "normal")
      expect(Math.abs(stone / ((scroll * 0.11) / 0.18 / 2) - 1)).toBeLessThan(2e-3)
      expect(Math.abs(purity / (stone / 5) - 1)).toBeLessThan(2e-3)
    }
  })
})

describe("materialDropScales and materialDropChance", () => {
  // feature 016 T014 (FR-014): the SC-002 identity holds with featured types in the mix.
  it("the expected drops of a full run equal the budget on stages 1, 3, 9, 16, 30 and 50", () => {
    for (const stage of [1, 3, 9, 16, 30, 50]) {
      for (const difficulty of DIFFICULTIES) {
        const scales = materialDropScales(stage, difficulty, 1)
        for (const kind of KINDS) {
          const expected = expectedDropsOfRun(scales, kind, stage, difficulty)
          const budget = materialBudget(kind, stage, difficulty)
          expect(Math.abs(expected / budget - 1), `${kind} s${stage} ${difficulty}`).toBeLessThan(
            1e-6
          )
        }
      }
    }
  })

  // Hand-built: stage 3 holds a swarmer (weight 1.5) from 06:00, so from then on a swarmer draw is
  // 10 of the slots. Weighing it as one slot would break the budget, so the control must miss it.
  it("weighs each swarmer draw as 10 slots (one slot per draw misses the budget)", () => {
    const scales = materialDropScales(3, "normal", 1)
    const budget = materialBudget("scroll", 3, "normal")
    const withSlots = expectedDropsOfRun(scales, "scroll", 3, "normal")
    const oneSlot = expectedDropsOfRun(scales, "scroll", 3, "normal", 1, () => 1)
    expect(Math.abs(withSlots / budget - 1)).toBeLessThan(1e-6)
    expect(Math.abs(oneSlot / budget - 1)).toBeGreaterThan(0.005)
    // 1.5 x 10 = 15 swarmer slot weight against 90 for the others at 06:00.
    const mix = compositionAt(3, 400_000)
    const slotWeight = mix.reduce(
      (sum, entry) => sum + entry.weight * slotsPerDraw(entry.archetype),
      0
    )
    expect(slotWeight).toBeCloseTo(105, 12)
  })

  it("the expected drops of a full run equal the budget times the factor (stages 1, 5, 20, 50; both difficulties)", () => {
    for (const stage of [1, 5, 20, 50]) {
      for (const difficulty of DIFFICULTIES) {
        for (const factor of [1, 0.5625]) {
          const scales = materialDropScales(stage, difficulty, factor)
          for (const kind of KINDS) {
            const expected = expectedDropsOfRun(scales, kind, stage, difficulty, factor)
            const budget = materialBudget(kind, stage, difficulty) * factor
            expect(Math.abs(expected / budget - 1), `${kind} s${stage} ${difficulty}`).toBeLessThan(
              1e-6
            )
          }
        }
      }
    }
  })

  it("rises with stage time by MATERIAL_TIME_RISE^f", () => {
    const scales = materialDropScales(2, "normal", 1)
    for (const kind of KINDS) {
      const start = materialDropChance(scales, kind, "grunt", 0, 2)
      expect(materialDropChance(scales, kind, "grunt", 450_000, 2) / start).toBeCloseTo(
        MATERIAL_TIME_RISE ** 0.5,
        12
      )
      expect(materialDropChance(scales, kind, "grunt", 900_000, 2) / start).toBeCloseTo(
        MATERIAL_TIME_RISE,
        12
      )
    }
  })

  it("gives a grunt at the start of stage 1 a small chance above zero for scrolls", () => {
    const chance = materialDropChance(materialDropScales(1, "normal", 1), "scroll", "grunt", 0, 1)
    expect(chance).toBeGreaterThan(0)
    expect(chance).toBeLessThan(0.001)
  })

  it("multiplies by the archetype weight", () => {
    const scales = materialDropScales(2, "normal", 1)
    expect(materialDropChance(scales, "scroll", "brute", 1_000, 2)).toBeCloseTo(
      3 * materialDropChance(scales, "scroll", "grunt", 1_000, 2),
      12
    )
    expect(materialDropChance(scales, "stone", "splitterCopy", 1_000, 2)).toBeCloseTo(
      materialDropChance(scales, "stone", "grunt", 1_000, 2),
      12
    )
  })

  // feature 026: chests roll per slot (research R5); the slot chance is chestScale x W x rise(t)
  it("reads a chest slot at its slot weight, at the chest's stage time, from the normal chest scale", () => {
    for (const stage of [1, 7, 30]) {
      const normalScales = materialDropScales(stage, "normal", 1)
      for (const kind of KINDS) {
        // on normal the kill scale at full factor is the chest scale
        const chestScale = normalScales[kind]
        for (const time of [0, 300_000, 900_000]) {
          const rise = MATERIAL_TIME_RISE ** (time / 900_000)
          expect(chestSlotMaterialChances("mini", stage, time)[kind]).toBeCloseTo(
            chestScale * MINI_CHEST_SLOT_WEIGHT * rise,
            12
          )
          expect(chestSlotMaterialChances("boss", stage, time)[kind]).toBeCloseTo(
            chestScale * BOSS_CHEST_SLOT_WEIGHT * rise,
            12
          )
        }
      }
    }
  })

  it("expects 0.38 extra slots in a mini chest and 0.65 / 0.95 / 1.25 in boss chests 1 / 2 / 3", () => {
    expect(expectedExtraSlots({ kind: "mini" })).toBeCloseTo(0.38, 12)
    expect(expectedExtraSlots({ kind: "boss", bossIndex: 1 })).toBeCloseTo(0.65, 12)
    expect(expectedExtraSlots({ kind: "boss", bossIndex: 2 })).toBeCloseTo(0.95, 12)
    expect(expectedExtraSlots({ kind: "boss", bossIndex: 3 })).toBeCloseTo(1.25, 12)
    expect(expectedExtraSlots({ kind: "boss", bossIndex: 7 })).toBeCloseTo(1.25, 12)
  })

  it("gives the same chest slot chances whatever the difficulty or factor of the run (chests are identical on hard)", () => {
    const stageTimeMs = 600_000
    const rise = MATERIAL_TIME_RISE ** (stageTimeMs / 900_000)
    const normalKills = materialDropScales(12, "normal", 1)
    const hardKills = materialDropScales(12, "hard", 1)
    const lowFactorKills = materialDropScales(12, "normal", 0.3)
    const hardLowFactorKills = materialDropScales(12, "hard", 0.3)
    // the scale the slot chance implies is the normal full-factor kill scale, not a hard or reduced one
    const impliedScale =
      chestSlotMaterialChances("boss", 12, stageTimeMs).scroll / (BOSS_CHEST_SLOT_WEIGHT * rise)
    expect(impliedScale).toBeCloseTo(normalKills.scroll, 12)
    expect(Math.abs(impliedScale / hardKills.scroll - 1)).toBeGreaterThan(0.01)
    expect(Math.abs(impliedScale / lowFactorKills.scroll - 1)).toBeGreaterThan(0.01)
    expect(Math.abs(impliedScale / hardLowFactorKills.scroll - 1)).toBeGreaterThan(0.01)
  })

  // feature 041 T003 (research R5): re-recorded after the first mini-boss moved to 3:00 (0.0165,
  // 0.0193, 0.116, 0.135 and 0.616 before): fewer mini chests share the material budget, so the
  // chest scale (and the per-kill scale on normal) rises 3-8%, and the first mini chest opens at
  // 3:00 instead of 1:00 (stage 1) or 0:40 (stage 50), later on the time rise
  it("fits the research R5 spot values (within 2%)", () => {
    const near = (actual: number, expected: number): void => {
      expect(Math.abs(actual / expected - 1)).toBeLessThan(0.02)
    }
    // the scroll chance per mini chest = 0.38 x the slot chance
    const stage1Minis = stageTimeline(1, "normal").filter((event) => event.kind === "miniBoss")
    near(0.38 * chestSlotMaterialChances("mini", 1, stage1Minis[0].startMs).scroll, 0.0182)
    near(
      0.38 *
        chestSlotMaterialChances("mini", 1, stage1Minis[stage1Minis.length - 1].startMs).scroll,
      0.0206
    )
    const stage50Minis = stageTimeline(50, "normal").filter((event) => event.kind === "miniBoss")
    near(0.38 * chestSlotMaterialChances("mini", 50, stage50Minis[0].startMs).scroll, 0.124)
    near(
      0.38 *
        chestSlotMaterialChances("mini", 50, stage50Minis[stage50Minis.length - 1].startMs).scroll,
      0.141
    )
    const slot = chestSlotMaterialChances("boss", 50, bossTimesMs(50)[2])
    near(slot.scroll + slot.stone + slot.purity, 0.643)
  })

  it("orders scroll > stone > purity in every slot", () => {
    for (let stage = 1; stage <= STAGE_COUNT; stage++) {
      for (const chest of ["mini", "boss"] as const) {
        for (const time of [0, 450_000, 900_000]) {
          const slot = chestSlotMaterialChances(chest, stage, time)
          expect(slot.scroll).toBeGreaterThan(slot.stone)
          expect(slot.stone).toBeGreaterThan(slot.purity)
        }
      }
    }
  })

  it("keeps the summed slot chance of every mini and boss chest of a full run at or below 0.7 on stages 1-50", () => {
    for (let stage = 1; stage <= STAGE_COUNT; stage++) {
      const totalAt = (chest: "mini" | "boss", time: number): number => {
        const slot = chestSlotMaterialChances(chest, stage, time)
        return slot.scroll + slot.stone + slot.purity
      }
      for (const event of stageTimeline(stage, "normal")) {
        if (event.kind === "miniBoss")
          expect(totalAt("mini", event.startMs)).toBeLessThanOrEqual(0.7)
      }
      for (const bossTime of bossTimesMs(stage)) {
        expect(totalAt("boss", bossTime), `stage ${stage}`).toBeLessThanOrEqual(0.7)
      }
    }
  })

  // SC-004: the budget per full run holds on both difficulties, kills and chest slots together
  it("expectedRunMaterials equals factor x budget on stages 1-50 samples, both difficulties, factors 1 and 0.3", () => {
    for (const stage of [1, 5, 10, 15, 20, 30, 40, 50]) {
      for (const difficulty of DIFFICULTIES) {
        for (const factor of [1, 0.3]) {
          for (const kind of KINDS) {
            const expected = expectedRunMaterials(kind, stage, difficulty, factor)
            const budget = factor * materialBudget(kind, stage, difficulty)
            expect(
              Math.abs(expected / budget - 1),
              `${kind} s${stage} ${difficulty} f${factor}`
            ).toBeLessThan(0.001)
          }
        }
      }
    }
  })

  it("kill scales are positive on hard on stages 1-50 and equal factor x the chest scale on normal", () => {
    for (let stage = 1; stage <= STAGE_COUNT; stage++) {
      const hard = materialDropScales(stage, "hard", 1)
      for (const kind of KINDS) expect(hard[kind]).toBeGreaterThan(0)
    }
    const normal = materialDropScales(20, "normal", 0.5)
    const full = materialDropScales(20, "normal", 1)
    for (const kind of KINDS) expect(normal[kind]).toBeCloseTo(full[kind] * 0.5, 14)
    // the normal kill scale is the chest scale: the chest slot chance divides back to it
    const slot = chestSlotMaterialChances("boss", 20, 0)
    expect(slot.scroll / (BOSS_CHEST_SLOT_WEIGHT * 1)).toBeCloseTo(full.scroll, 12)
  })

  it("the kills' share of the scroll budget on normal is below the 015 share on stages 1-50 samples", () => {
    // today's (before feature 026) shares as a fixed table
    const before: Record<number, number> = {
      1: 0.345,
      5: 0.357,
      10: 0.439,
      15: 0.47,
      20: 0.505,
      30: 0.56,
      40: 0.605,
      50: 0.604,
    }
    for (const [stage, share] of Object.entries(before)) {
      const stageNumber = Number(stage)
      const scales = materialDropScales(stageNumber, "normal", 1)
      const kills = expectedKillDropsOfRun(scales, "scroll", stageNumber, "normal")
      const killShare = kills / materialBudget("scroll", stageNumber, "normal")
      expect(killShare, `stage ${stage}`).toBeLessThan(share)
    }
  })

  // feature 015: replaces "shares a boss wave's one boss weight between its chests", "uses divisor
  // 1 for a chest on a wave without a boss" and "weighs stage 21's wave 20 as ..." (there are no
  // boss waves any more: one boss per boss minute).
  it("gives zero chances for zero scales", () => {
    const none = { scroll: 0, stone: 0, purity: 0 }
    for (const kind of KINDS) {
      expect(materialDropChance(none, kind, "grunt", 300_000, 1)).toBe(0)
    }
  })

  it("is the same for every call of a stage (the expected weight is computed once)", () => {
    expect(materialDropScales(9, "hard", 1)).toEqual(materialDropScales(9, "hard", 1))
    const half = materialDropScales(9, "hard", 0.5)
    const full = materialDropScales(9, "hard", 1)
    for (const kind of KINDS) expect(half[kind]).toBeCloseTo(full[kind] * 0.5, 14)
  })

  it("keeps every chance at or below 1 up to stage 50 on hard (kills; chest slots have their own q_total check)", () => {
    const archetypes = Object.keys(MATERIAL_ARCHETYPE_WEIGHT) as KillMaterialArchetype[]
    for (let stage = 1; stage <= STAGE_COUNT; stage++) {
      const scales = materialDropScales(stage, "hard", 1)
      for (const kind of KINDS) {
        for (const t of [0, 300_000, 600_000, 900_000]) {
          for (const archetype of archetypes) {
            const raw =
              scales[kind] *
              MATERIAL_ARCHETYPE_WEIGHT[archetype] *
              MATERIAL_TIME_RISE ** (t / 900_000)
            expect(raw).toBeLessThanOrEqual(1)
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
    runs: number
    seed: string
  }

  const seedFor = (stage: number): string => stage.toString(16).padStart(8, "0").repeat(4)

  const cases: StageCase[] = [
    ...[1, 3, 5].map((stage) => ({
      stage,
      // Small purity budgets (about 0.07 per run on stage 1) need many runs for a sample mean
      // inside the tolerance.
      // feature 026: the purity budget is halved (0.03 per run on stage 1), so stage 1 needs 4x the runs
      runs: stage === 1 ? 20000 : 6000,
      seed: seedFor(stage),
    })),
    { stage: 50, runs: 1000, seed: seedFor(50) },
  ]

  const MIN_RANK_DRAWS = 5000

  for (const { stage, runs, seed } of cases) {
    it(`stage ${stage}: mean drops per run within the budget, rank shares within 2 points`, () => {
      const rng = createRng(seed).next
      const scales = materialDropScales(stage, "normal", 1)
      const totals: Record<DropMaterialKind, number> = { scroll: 0, stone: 0, purity: 0 }
      const rankCounts: Record<ScrollRank, number> = { low: 0, medium: 0, high: 0, highest: 0 }
      let rankDraws = 0
      const length = stageLengthMs(stage)
      const timeline = stageTimeline(stage, "normal")

      // The chance of each regular type in each second, looked up in the run loop.
      // feature 016: every regular type (featured types join the mix); the old fixed list threw
      // for a drawn swarmer, bomber, shieldbearer or splitter
      const REGULAR: readonly KillMaterialArchetype[] = REGULAR_ARCHETYPES
      const seconds = Math.ceil(length / 1000)
      const streamChance = KINDS.map((kind) =>
        REGULAR.map((archetype) =>
          Float64Array.from({ length: seconds }, (_, second) =>
            materialDropChance(scales, kind, archetype, second * 1000 + 500, stage)
          )
        )
      )
      const record = (kindIndex: number): void => {
        const kind = KINDS[kindIndex]
        totals[kind]++
        if (kind === "scroll") {
          rankCounts[rollScrollRank(rng, stage)]++
          rankDraws++
        }
      }
      const killInStream = (archetype: KillMaterialArchetype, second: number): void => {
        const archetypeIndex = REGULAR.indexOf(archetype)
        for (let kindIndex = 0; kindIndex < KINDS.length; kindIndex++) {
          if (rng() < streamChance[kindIndex][archetypeIndex][second]) record(kindIndex)
        }
      }
      const killAt = (archetype: KillMaterialArchetype, t: number): void => {
        for (let kindIndex = 0; kindIndex < KINDS.length; kindIndex++) {
          if (rng() < materialDropChance(scales, KINDS[kindIndex], archetype, t, stage)) {
            record(kindIndex)
          }
        }
      }
      // feature 026: a chest draws its drop count, then one slot draw for each of drops 2-3
      const chestAt = (t: number, oddsRow: readonly number[], chest: "mini" | "boss"): void => {
        const countDraw = rng()
        const dropCount = countDraw < oddsRow[0] ? 1 : countDraw < oddsRow[0] + oddsRow[1] ? 2 : 3
        const slot = chestSlotMaterialChances(chest, stage, t)
        for (let drop = 2; drop <= dropCount; drop++) {
          const slotDraw = rng()
          if (slotDraw < slot.scroll) {
            totals.scroll++
            rankCounts[rollScrollRank(rng, stage)]++
            rankDraws++
          } else if (slotDraw < slot.scroll + slot.stone) {
            totals.stone++
          } else if (slotDraw < slot.scroll + slot.stone + slot.purity) {
            totals.purity++
          }
        }
      }

      for (let run = 0; run < runs; run++) {
        // feature 016: the stream consumes slots like the director: a draw takes one slot, a
        // swarmer draw a whole group, and the stream waits when it is ahead of the schedule.
        let slotsUsed = 0
        for (let second = 0; second * 1000 < length; second++) {
          const t = second * 1000 + 500
          const dueSlots = scheduledSpawnsBy(stage, "normal", (second + 1) * 1000)
          const composition = compositionAt(stage, t)
          while (slotsUsed < dueSlots) {
            const archetype = pickArchetype(composition, rng)
            const kills = archetype === "swarmer" ? swarmerGroupSize(rng) : 1
            for (let kill = 0; kill < kills; kill++) killInStream(archetype, second)
            slotsUsed += kills
          }
        }
        for (const event of timeline) {
          if (event.kind === "miniBoss") {
            chestAt(event.startMs, CHEST_DROP_COUNT_ODDS.mini, "mini")
            continue
          }
          const composition: readonly CompositionEntry[] =
            event.archetype === "mix"
              ? compositionAt(stage, event.startMs)
              : [{ archetype: event.archetype as RegularArchetype, weight: 1 }]
          for (let enemy = 0; enemy < event.count; enemy++) {
            killAt(pickArchetype(composition, rng), event.startMs)
          }
        }
        bossTimesMs(stage).forEach((bossTime, index) =>
          chestAt(bossTime, CHEST_DROP_COUNT_ODDS.boss[index], "boss")
        )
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
    }, 120_000)
  }

  for (const stage of [1, 5]) {
    it(`stage ${stage}: boss-chest slot scroll hits (drops 2-3, rolled through rollChestLoot) are within 2 points of the derived chance`, () => {
      const chance = chestSlotMaterialChances("boss", stage, bossTimesMs(stage)[0]).scroll
      const rng = createRng(seedFor(stage + 1000)).next
      const chests = 20_000
      let slots = 0
      let hits = 0
      for (let chest = 0; chest < chests; chest++) {
        const { drops } = rollChestLoot(1, rng, 1, stage)
        // drop 1 is gear; drops 2-3 are the slots
        for (const drop of drops.slice(1)) {
          slots++
          if (drop.kind === "material" && drop.material.startsWith("scroll_")) hits++
        }
      }
      expect(slots).toBeGreaterThan(5_000)
      expect(Math.abs(hits / slots - chance)).toBeLessThan(0.02)
    })
  }

  // Replaces "keeps the budget per minute rising over stages ..." (it divided the per-wave budget
  // by an assumed wave length): the budget is per stage minute now.
  it("keeps the budget per stage minute rising over stages 1-5, 50, 100 and 200", () => {
    const stages = [1, 2, 3, 4, 5, 50, 100, 200]
    const perMinute = (stage: number, difficulty: Difficulty): number =>
      materialBudget("scroll", stage, difficulty) / (stageLengthMs(stage) / 60_000)
    for (let index = 1; index < stages.length; index++) {
      expect(perMinute(stages[index], "normal")).toBeGreaterThan(
        perMinute(stages[index - 1], "normal")
      )
    }
    for (const stage of stages) {
      expect(perMinute(stage, "hard")).toBeCloseTo(perMinute(stage, "normal") * 1.5, 12)
    }
  })

  it("has the same number of mini-bosses on both difficulties (a chest per mini-boss)", () => {
    expect(miniBossesBy(1, "hard", 900_000)).toBe(miniBossesBy(1, "normal", 900_000))
  })
})

describe("scrollRankOfDrop (feature 025, R8)", () => {
  const seeds = [
    "00000000000000000000000000000001",
    "0123456789abcdef0123456789abcdef",
    "ffffffffffffffffffffffffffffffff",
  ]
  const stages = [1, 10, 25, 50]

  it("equals the roll the pickup used to make", () => {
    for (const seed of seeds) {
      for (let index = 0; index < 200; index++) {
        for (const stage of stages) {
          expect(scrollRankOfDrop(seed, index, stage)).toBe(
            rollScrollRank(createRng(deriveSeed(seed, "scroll:" + index)).next, stage)
          )
        }
      }
    }
  })

  it("is pure: the same inputs give the same rank", () => {
    for (let index = 0; index < 50; index++) {
      expect(scrollRankOfDrop(seeds[1], index, 25)).toBe(scrollRankOfDrop(seeds[1], index, 25))
    }
  })
})
