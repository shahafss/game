import {
  HARD_MATERIAL_MULTIPLIER,
  MATERIAL_ARCHETYPE_WEIGHT,
  MATERIAL_BUDGET_PER_MINUTE_STAGE_1,
  MATERIAL_CURVE_GAIN,
  MATERIAL_CURVE_LEVELLING,
  MATERIAL_FACTOR_FLOOR,
  MATERIAL_FACTOR_FULL_STAGES,
  MATERIAL_FACTOR_STEP,
  MATERIAL_TIME_RISE,
  SCROLL_RANK_LEVELLING,
  SCROLL_RANK_ODDS_LIMIT,
  SCROLL_RANK_ODDS_STAGE_1,
} from "@/data/materialDrops.config"
import { stageFraction } from "@/data/enemies.config"
import type { EnemyArchetype, RegularArchetype } from "@/data/enemies.config"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { compositionAt, slotsPerDraw, spawnRateAt } from "@/data/spawnSchedule.rules"
import type { CompositionEntry } from "@/data/spawnSchedule.rules"
import { bossTimesMs, getStageById, stageLengthMs, stageNumberOf } from "@/data/stages.config"
import { stageTimeline } from "@/data/timeline.rules"
import type { DropMaterialKind, MaterialDropScales, ScrollRank } from "@/types/material"
import type { Difficulty } from "@/types/stages"

// Stage-based material drop rules (feature 012, research R7, R8, R17). Pure; the client and the
// server both import this file, so a seed gives the same drops on both sides. Feature 015
// (research R9): the budget is per stage minute and every chance is read at stage time.

const DROP_KINDS: readonly DropMaterialKind[] = ["scroll", "stone", "purity"]
const SCROLL_RANKS: readonly ScrollRank[] = ["low", "medium", "high", "highest"]
const MS_PER_MINUTE = 60_000
const MS_PER_SECOND = 1_000

/**
 * 1 on stage 1, rising and levelling off towards 1 + gain (research R6): about 2.47 on stage 5,
 * 6.81 on stage 20 and 11.76 on stage 50 (fitted in T013).
 */
export const materialBudgetCurve = (stageNumber: number): number =>
  1 +
  MATERIAL_CURVE_GAIN * (1 - Math.exp(-(Math.max(1, stageNumber) - 1) / MATERIAL_CURVE_LEVELLING))

/**
 * Expected drops of a kind in one full run of the stage, without the below-frontier factor: the
 * per-minute budget times the curve times the stage's minutes (feature 015, FR-044).
 */
export const materialBudget = (
  kind: DropMaterialKind,
  stageNumber: number,
  difficulty: Difficulty
): number =>
  MATERIAL_BUDGET_PER_MINUTE_STAGE_1[kind] *
  materialBudgetCurve(stageNumber) *
  (stageLengthMs(stageNumber) / MS_PER_MINUTE) *
  (difficulty === "hard" ? HARD_MATERIAL_MULTIPLIER : 1)

/** Weight of one kill (or chest) of the archetype at stage time `stageTimeMs`. */
const killWeight = (archetype: EnemyArchetype, stageTimeMs: number, stageNumber: number): number =>
  MATERIAL_ARCHETYPE_WEIGHT[archetype] *
  Math.pow(MATERIAL_TIME_RISE, stageFraction(stageNumber, stageTimeMs))

/**
 * The mean kill weight of one scheduled enemy drawn from `composition`. A stream draw fills
 * `slotsPerDraw` scheduled slots (a swarmer group is 10), so the stream weighs each entry by
 * `weight x slotsPerDraw` to get its share of the slots; an event places one enemy per draw, so its
 * slot factor is 1 (feature 016, research R5).
 */
const meanKillWeight = (
  composition: readonly CompositionEntry[],
  stageTimeMs: number,
  stageNumber: number,
  isStream: boolean
): number => {
  let totalWeight = 0
  let weighted = 0
  for (const entry of composition) {
    const slotWeight = isStream ? entry.weight * slotsPerDraw(entry.archetype) : entry.weight
    totalWeight += slotWeight
    weighted += slotWeight * killWeight(entry.archetype, stageTimeMs, stageNumber)
  }
  return weighted / totalWeight
}

/** The kill weight the timeline puts on an event of `count` enemies that start at `startMs`. */
const eventWeight = (
  archetype: RegularArchetype | "elite" | "mix",
  count: number,
  startMs: number,
  stageNumber: number
): number =>
  archetype === "mix"
    ? count * meanKillWeight(compositionAt(stageNumber, startMs), startMs, stageNumber, false)
    : count * killWeight(archetype, startMs, stageNumber)

const expectedWeightCache = new Map<number, number>()

/**
 * The expected total kill weight of a full run (feature 015, research R9): the regular stream
 * (a Simpson sum over 1-s cells of `spawnRateAt` x the mix's weights; a cell never straddles a
 * change of the mix, which falls on a whole second), the timeline's events, one elite weight for
 * each mini-boss's small chest and one boss weight for each of the 3 boss chests. Computed once
 * per (stage, difficulty).
 */
const expectedWeight = (stageNumber: number, difficulty: Difficulty): number => {
  const key = stageNumber * 2 + (difficulty === "hard" ? 1 : 0)
  const cached = expectedWeightCache.get(key)
  if (cached !== undefined) return cached

  const length = stageLengthMs(stageNumber)
  const density = (timeMs: number, composition: readonly CompositionEntry[]): number =>
    spawnRateAt(stageNumber, difficulty, timeMs) *
    meanKillWeight(composition, timeMs, stageNumber, true)
  let total = 0
  for (let from = 0; from < length; from += MS_PER_SECOND) {
    const to = Math.min(from + MS_PER_SECOND, length)
    const middle = (from + to) / 2
    const composition = compositionAt(stageNumber, middle)
    const cellSeconds = (to - from) / MS_PER_SECOND
    total +=
      ((density(from, composition) + 4 * density(middle, composition) + density(to, composition)) /
        6) *
      cellSeconds
  }
  for (const event of stageTimeline(stageNumber, difficulty)) {
    total +=
      event.kind === "miniBoss"
        ? killWeight("elite", event.startMs, stageNumber)
        : eventWeight(event.archetype, event.count, event.startMs, stageNumber)
  }
  for (const bossTime of bossTimesMs(stageNumber))
    total += killWeight("boss", bossTime, stageNumber)

  expectedWeightCache.set(key, total)
  return total
}

/**
 * Chance scales of one run: budget x factor / expected weight of the run, so the expected drops
 * of a full run equal the budget whatever the schedule (SC-002). Build once per run.
 */
export const materialDropScales = (
  stageNumber: number,
  difficulty: Difficulty,
  factor: number
): MaterialDropScales => {
  const weight = expectedWeight(stageNumber, difficulty)
  const scales = { scroll: 0, stone: 0, purity: 0 }
  for (const kind of DROP_KINDS) {
    scales[kind] = (materialBudget(kind, stageNumber, difficulty) * factor) / weight
  }
  return scales
}

/** Chance of a drop per regular kill at stage time `stageTimeMs` (chests have their own rules). */
export const materialDropChance = (
  scales: MaterialDropScales,
  kind: DropMaterialKind,
  archetype: EnemyArchetype,
  stageTimeMs: number,
  stageNumber: number
): number => Math.min(1, scales[kind] * killWeight(archetype, stageTimeMs, stageNumber))

/**
 * Chance of a material in one boss chest, read at the time of its boss (feature 015, research R6):
 * one boss per boss minute, so the weight is not shared.
 */
export const chestMaterialChance = (
  scales: MaterialDropScales,
  kind: DropMaterialKind,
  stageTimeMs: number,
  stageNumber: number
): number => Math.min(1, scales[kind] * killWeight("boss", stageTimeMs, stageNumber))

/** Chance of a material (of one kind) in the small chest of a mini-boss that starts at `stageTimeMs`. */
export const miniChestMaterialChance = (
  scales: MaterialDropScales,
  kind: DropMaterialKind,
  stageTimeMs: number,
  stageNumber: number
): number => Math.min(1, scales[kind] * killWeight("elite", stageTimeMs, stageNumber))

/** Rank odds of the stage: from the stage-1 odds towards the limit odds; sums to 1 (R8). */
export const scrollRankOdds = (stageNumber: number): Record<ScrollRank, number> => {
  const progress = 1 - Math.exp(-(Math.max(1, stageNumber) - 1) / SCROLL_RANK_LEVELLING)
  const odds = { low: 0, medium: 0, high: 0, highest: 0 }
  for (const rank of SCROLL_RANKS) {
    odds[rank] =
      SCROLL_RANK_ODDS_STAGE_1[rank] +
      (SCROLL_RANK_ODDS_LIMIT[rank] - SCROLL_RANK_ODDS_STAGE_1[rank]) * progress
  }
  return odds
}

/** Draws exactly one number against the cumulative odds, Low first. */
export const rollScrollRank = (rng: Rng, stageNumber: number): ScrollRank => {
  const odds = scrollRankOdds(stageNumber)
  const draw = rng()
  let cumulative = 0
  for (const rank of SCROLL_RANKS) {
    cumulative += odds[rank]
    if (draw < cumulative) return rank
  }
  return "highest"
}

/**
 * The rank of the scroll drop with index `dropIndex` of the run: the same roll the claim makes on
 * the server, from the run seed, the index and the stage number alone, so a drop shows its rank
 * from the moment it spawns (feature 025, research R8).
 */
export const scrollRankOfDrop = (
  runSeed: string,
  dropIndex: number,
  stageNumber: number
): ScrollRank =>
  rollScrollRank(createRng(deriveSeed(runSeed, "scroll:" + dropIndex)).next, stageNumber)

/** Share of the drops kept on a stage below the best unlocked one (R17, FR-005c). */
export const materialFactor = (stageNumber: number, highestUnlockedStage: number): number =>
  Math.max(
    MATERIAL_FACTOR_FLOOR,
    Math.pow(
      MATERIAL_FACTOR_STEP,
      Math.max(0, highestUnlockedStage - stageNumber - MATERIAL_FACTOR_FULL_STAGES)
    )
  )

/** The largest stage number in the unlocked list; 1 for an empty list. Unknown stage ids are skipped. */
export const highestUnlockedStageNumber = (unlockedStages: readonly string[]): number =>
  unlockedStages.reduce(
    (highest, stageId) =>
      getStageById(stageId) ? Math.max(highest, stageNumberOf(stageId)) : highest,
    1
  )
