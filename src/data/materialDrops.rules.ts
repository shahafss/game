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
import { stageFraction } from "@/data/enemies.config"
import type { KillMaterialArchetype } from "@/data/enemies.config"
import { CHEST_DROP_COUNT_ODDS } from "@/data/loot.config"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { compositionAt, slotsPerDraw, spawnRateAt } from "@/data/spawnSchedule.rules"
import type { CompositionEntry } from "@/data/spawnSchedule.rules"
import {
  BOSS_COUNT,
  bossTimesMs,
  getStageById,
  stageLengthMs,
  stageNumberOf,
} from "@/data/stages.config"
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

/** A chest of a full run: a mini-boss's small chest or the chest of boss `bossIndex` (1-based). */
export type ChestKey = { kind: "mini" } | { kind: "boss"; bossIndex: number }

/**
 * The expected number of extra slots (drops 2 and 3) of a chest, `p2 + 2 x p3` of its drop-count
 * odds (feature 026, research R4): 0.38 for a mini chest, 0.65 / 0.95 / 1.25 for boss 1 / 2 / 3.
 * A boss above the third uses the third row.
 */
export const expectedExtraSlots = (chest: ChestKey): number => {
  const row =
    chest.kind === "mini"
      ? CHEST_DROP_COUNT_ODDS.mini
      : CHEST_DROP_COUNT_ODDS.boss[Math.min(Math.max(chest.bossIndex, 1), BOSS_COUNT) - 1]
  return row[1] + 2 * row[2]
}

/** The time rise of a weight at stage time `stageTimeMs`: `MATERIAL_TIME_RISE ^ stageFraction`. */
const timeRise = (stageNumber: number, stageTimeMs: number): number =>
  Math.pow(MATERIAL_TIME_RISE, stageFraction(stageNumber, stageTimeMs))

/** Weight of one kill of the archetype at stage time `stageTimeMs`. */
const killWeight = (
  archetype: KillMaterialArchetype,
  stageTimeMs: number,
  stageNumber: number
): number => MATERIAL_ARCHETYPE_WEIGHT[archetype] * timeRise(stageNumber, stageTimeMs)

/**
 * The mean of `valueOf` over one scheduled enemy drawn from `composition`. A stream draw fills
 * `slotsPerDraw` scheduled slots (a swarmer group is 10), so the stream weighs each entry by
 * `weight x slotsPerDraw` to get its share of the slots; an event places one enemy per draw, so its
 * slot factor is 1 (feature 016, research R5).
 */
const meanKillValue = (
  composition: readonly CompositionEntry[],
  stageTimeMs: number,
  isStream: boolean,
  valueOf: (archetype: KillMaterialArchetype, stageTimeMs: number) => number
): number => {
  let totalWeight = 0
  let weighted = 0
  for (const entry of composition) {
    const slotWeight = isStream ? entry.weight * slotsPerDraw(entry.archetype) : entry.weight
    totalWeight += slotWeight
    weighted += slotWeight * valueOf(entry.archetype, stageTimeMs)
  }
  return weighted / totalWeight
}

/**
 * The sum of `valueOf` over every scheduled kill of a full run: the regular stream (a Simpson sum
 * over 1-s cells of `spawnRateAt` x the mix's mean value; a cell never straddles a change of the
 * mix nor a knot of the piecewise-linear rate (feature 041), which fall on whole seconds) and the
 * timeline's events. Mini-bosses and bosses are not
 * kills here: their chests roll per slot (feature 026).
 */
const sumOverKills = (
  stageNumber: number,
  difficulty: Difficulty,
  valueOf: (archetype: KillMaterialArchetype, stageTimeMs: number) => number
): number => {
  const length = stageLengthMs(stageNumber)
  const density = (timeMs: number, composition: readonly CompositionEntry[]): number =>
    spawnRateAt(stageNumber, difficulty, timeMs) * meanKillValue(composition, timeMs, true, valueOf)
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
    if (event.kind === "miniBoss" || event.archetype === "elite") continue
    total +=
      event.count *
      (event.archetype === "mix"
        ? meanKillValue(compositionAt(stageNumber, event.startMs), event.startMs, false, valueOf)
        : valueOf(event.archetype, event.startMs))
  }
  return total
}

const killWeightCache = new Map<number, number>()

/**
 * The expected total kill weight of a full run (feature 015, research R9; feature 026: without
 * the elite and boss terms, which became chest slots). Computed once per (stage, difficulty).
 */
const expectedKillWeight = (stageNumber: number, difficulty: Difficulty): number => {
  const key = stageNumber * 2 + (difficulty === "hard" ? 1 : 0)
  const cached = killWeightCache.get(key)
  if (cached !== undefined) return cached
  const total = sumOverKills(stageNumber, difficulty, (archetype, stageTimeMs) =>
    killWeight(archetype, stageTimeMs, stageNumber)
  )
  killWeightCache.set(key, total)
  return total
}

/** The start times of the mini-bosses of a full run (one small chest each). */
const miniChestTimes = (stageNumber: number, difficulty: Difficulty): number[] =>
  stageTimeline(stageNumber, difficulty)
    .filter((event) => event.kind === "miniBoss")
    .map((event) => event.startMs)

/** The slot weight of a chest kind (research R5). */
const slotWeightOf = (chest: "mini" | "boss"): number =>
  chest === "mini" ? MINI_CHEST_SLOT_WEIGHT : BOSS_CHEST_SLOT_WEIGHT

/**
 * The expected slot weight of all chests of a full run: each chest's expected extra slots times
 * its slot weight and the time rise at its stage time.
 */
const expectedChestWeight = (stageNumber: number, difficulty: Difficulty): number => {
  let total = 0
  for (const startMs of miniChestTimes(stageNumber, difficulty)) {
    total +=
      expectedExtraSlots({ kind: "mini" }) * MINI_CHEST_SLOT_WEIGHT * timeRise(stageNumber, startMs)
  }
  bossTimesMs(stageNumber).forEach((bossTime, index) => {
    total +=
      expectedExtraSlots({ kind: "boss", bossIndex: index + 1 }) *
      BOSS_CHEST_SLOT_WEIGHT *
      timeRise(stageNumber, bossTime)
  })
  return total
}

const chestScaleCache = new Map<number, MaterialDropScales>()

/**
 * The chest scale of the stage, per kind (feature 026, research R5): the normal budget divided
 * by the expected kill weight plus the expected chest slot weight of a full normal run, so the
 * chests of a stage are the same on every difficulty and every factor. Computed once per stage.
 */
const chestScales = (stageNumber: number): MaterialDropScales => {
  const cached = chestScaleCache.get(stageNumber)
  if (cached !== undefined) return cached
  const weight =
    expectedKillWeight(stageNumber, "normal") + expectedChestWeight(stageNumber, "normal")
  const scales = { scroll: 0, stone: 0, purity: 0 }
  for (const kind of DROP_KINDS) scales[kind] = materialBudget(kind, stageNumber, "normal") / weight
  chestScaleCache.set(stageNumber, scales)
  return scales
}

/**
 * Chances of one chest slot (drop 2 or 3) of a mini or boss chest opened at stage time
 * `stageTimeMs`, at full factor and the normal chest scale, so a hard run and a replay open the
 * same chests (feature 026, research R4, R5). The run's material factor only cuts the slot (see
 * `rollChestLoot`). Scroll, stone and purity chances are exclusive segments of one draw.
 */
export const chestSlotMaterialChances = (
  chest: "mini" | "boss",
  stageNumber: number,
  stageTimeMs: number
): Readonly<Record<DropMaterialKind, number>> => {
  const scales = chestScales(stageNumber)
  const weight = slotWeightOf(chest) * timeRise(stageNumber, stageTimeMs)
  return {
    scroll: scales.scroll * weight,
    stone: scales.stone * weight,
    purity: scales.purity * weight,
  }
}

const chestExpectedCache = new Map<number, MaterialDropScales>()

/** The expected materials of the chests of a full run on `difficulty`, at full factor, per kind. */
const expectedChestMaterials = (
  stageNumber: number,
  difficulty: Difficulty
): MaterialDropScales => {
  const key = stageNumber * 2 + (difficulty === "hard" ? 1 : 0)
  const cached = chestExpectedCache.get(key)
  if (cached !== undefined) return cached
  const expected = { scroll: 0, stone: 0, purity: 0 }
  const add = (chest: ChestKey, stageTimeMs: number): void => {
    const slot = chestSlotMaterialChances(chest.kind, stageNumber, stageTimeMs)
    const extraSlots = expectedExtraSlots(chest)
    for (const kind of DROP_KINDS) expected[kind] += extraSlots * slot[kind]
  }
  for (const startMs of miniChestTimes(stageNumber, difficulty)) add({ kind: "mini" }, startMs)
  bossTimesMs(stageNumber).forEach((bossTime, index) =>
    add({ kind: "boss", bossIndex: index + 1 }, bossTime)
  )
  chestExpectedCache.set(key, expected)
  return expected
}

/**
 * Kill chance scales of one run: the budget the chests do not give, times the factor, divided by
 * the expected kill weight of the run, so the expected drops of a full run (kills and chest slots)
 * equal the budget whatever the schedule (SC-002, SC-004). On normal this is the factor times the
 * chest scale. Build once per run.
 */
export const materialDropScales = (
  stageNumber: number,
  difficulty: Difficulty,
  factor: number
): MaterialDropScales => {
  const weight = expectedKillWeight(stageNumber, difficulty)
  const chestExpected = expectedChestMaterials(stageNumber, difficulty)
  const scales = { scroll: 0, stone: 0, purity: 0 }
  for (const kind of DROP_KINDS) {
    scales[kind] =
      (factor * (materialBudget(kind, stageNumber, difficulty) - chestExpected[kind])) / weight
  }
  return scales
}

/**
 * The expected drops of a kind in a full run, kills and chest slots together, at the run's
 * factor; equals `factor x materialBudget(...)` (SC-004).
 */
export const expectedRunMaterials = (
  kind: DropMaterialKind,
  stageNumber: number,
  difficulty: Difficulty,
  factor: number
): number => {
  const scales = materialDropScales(stageNumber, difficulty, factor)
  const kills = sumOverKills(stageNumber, difficulty, (archetype, stageTimeMs) =>
    materialDropChance(scales, kind, archetype, stageTimeMs, stageNumber)
  )
  return kills + factor * expectedChestMaterials(stageNumber, difficulty)[kind]
}

/** Chance of a drop per kill at stage time `stageTimeMs` (chests have their own rules). */
export const materialDropChance = (
  scales: MaterialDropScales,
  kind: DropMaterialKind,
  archetype: KillMaterialArchetype,
  stageTimeMs: number,
  stageNumber: number
): number => Math.min(1, scales[kind] * killWeight(archetype, stageTimeMs, stageNumber))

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
