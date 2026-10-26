import {
  HARD_MATERIAL_MULTIPLIER,
  MATERIAL_ARCHETYPE_WEIGHT,
  MATERIAL_BUDGET_PER_WAVE_STAGE_1,
  MATERIAL_CURVE_GAIN,
  MATERIAL_CURVE_LEVELLING,
  MATERIAL_FACTOR_FLOOR,
  MATERIAL_FACTOR_FULL_STAGES,
  MATERIAL_FACTOR_STEP,
  MATERIAL_WAVE_GROWTH,
  SCROLL_RANK_LEVELLING,
  SCROLL_RANK_ODDS_LIMIT,
  SCROLL_RANK_ODDS_STAGE_1,
} from "@/data/materialDrops.config"
import type { Rng } from "@/data/rng"
import { getStageById, stageNumberOf, waveCountForStage } from "@/data/stages.config"
import { effectiveWaveDefinition } from "@/data/waves.config"
import type { EnemyArchetype, WaveDefinition } from "@/data/waves.config"
import type { DropMaterialKind, MaterialDropScales, ScrollRank } from "@/types/material"
import type { Difficulty } from "@/types/stages"

// Stage-based material drop rules (feature 012, research R7, R8, R17). Pure; the client and the
// server both import this file, so a seed gives the same drops on both sides.

const DROP_KINDS: readonly DropMaterialKind[] = ["scroll", "stone", "purity"]
const SCROLL_RANKS: readonly ScrollRank[] = ["low", "medium", "high", "highest"]

/**
 * 1 on stage 1, rising and levelling off towards 1 + gain (research R6): about 2.40 on stage 5,
 * 6.79 on stage 20 and 12.53 on stage 50.
 */
export const materialBudgetCurve = (stageNumber: number): number =>
  1 +
  MATERIAL_CURVE_GAIN * (1 - Math.exp(-(Math.max(1, stageNumber) - 1) / MATERIAL_CURVE_LEVELLING))

/**
 * Expected drops of a kind in one full run of the stage, without the below-frontier factor: the
 * per-wave budget times the curve times the stage's wave count (feature 013, FR-013).
 */
export const materialBudget = (
  kind: DropMaterialKind,
  stageNumber: number,
  difficulty: Difficulty
): number =>
  MATERIAL_BUDGET_PER_WAVE_STAGE_1[kind] *
  materialBudgetCurve(stageNumber) *
  waveCountForStage(stageNumber) *
  (difficulty === "hard" ? HARD_MATERIAL_MULTIPLIER : 1)

/** The stage's own waves as they are played, waves 1..waveCount (feature 013). */
export const stageWaveTable = (stageId: string, difficulty: Difficulty): WaveDefinition[] => {
  const stage = getStageById(stageId)
  if (!stage) throw new Error(`Unknown stage ${stageId}`)
  return Array.from({ length: stage.waveCount }, (_, index) =>
    effectiveWaveDefinition(stage.stageNumber, index + 1, difficulty)
  )
}

const killWeight = (archetype: EnemyArchetype, wave: number): number =>
  MATERIAL_ARCHETYPE_WEIGHT[archetype] * Math.pow(MATERIAL_WAVE_GROWTH, wave - 1)

/**
 * Σ quantity × share × weight over the table, plus one boss weight per boss wave (feature 013,
 * research R6): the chests of a boss wave together weigh one boss weight, shared by its bosses.
 */
const expectedWeight = (waves: readonly WaveDefinition[]): number => {
  let total = 0
  for (const definition of waves) {
    if (definition.bossCount > 0) total += killWeight("boss", definition.wave)
    const compositionWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of definition.composition) {
      total +=
        definition.quantity *
        (entry.weight / compositionWeight) *
        killWeight(entry.archetype, definition.wave)
    }
  }
  return total
}

/**
 * Chance scales of one run: budget × factor ÷ expected weight of the table, so the expected drops
 * of a full run equal the budget whatever the wave table (SC-002). Build once per run.
 */
export const materialDropScales = (
  stageNumber: number,
  waves: readonly WaveDefinition[],
  difficulty: Difficulty,
  factor: number
): MaterialDropScales => {
  const weight = expectedWeight(waves)
  const scales = { scroll: 0, stone: 0, purity: 0 }
  for (const kind of DROP_KINDS) {
    scales[kind] = (materialBudget(kind, stageNumber, difficulty) * factor) / weight
  }
  return scales
}

/** Chance of a drop per non-boss kill (feature 013: a boss chest uses `chestMaterialChance`). */
export const materialDropChance = (
  scales: MaterialDropScales,
  kind: DropMaterialKind,
  archetype: EnemyArchetype,
  wave: number
): number => Math.min(1, scales[kind] * killWeight(archetype, wave))

/**
 * Chance of a material in one boss chest (feature 013, research R6): the wave's boss weight shared
 * by its bosses. A chest on a wave without a boss (a dev chest) uses divisor 1.
 */
export const chestMaterialChance = (
  scales: MaterialDropScales,
  kind: DropMaterialKind,
  wave: number,
  bossCount: number
): number => Math.min(1, (scales[kind] * killWeight("boss", wave)) / Math.max(1, bossCount))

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
