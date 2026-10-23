import type { EnemyArchetype } from "@/data/waves.config"
import type { DropMaterialKind, ScrollRank } from "@/types/material"

// Stage-based material drop model (feature 012, research R7, R8, R17; user's Phase B answer A:
// boss-chest scrolls are part of the budget). Pure constants; the rules are in materialDrops.rules.

/**
 * Expected drops of one full normal stage-1 run, kills and boss chests together (R7).
 * Scroll: tuned to the pacing target (R18). Stone: 011's stage-5 value of 0.5 per run, reached by
 * the stage curve. Purity: the stone budget divided by 5 (a Purity Stone is five times rarer, 011).
 */
export const MATERIAL_BUDGET_STAGE_1: Record<DropMaterialKind, number> = {
  scroll: 0.18,
  stone: 0.11,
  purity: 0.022,
}

/** A Purity Stone is this many times rarer than an Enhancement Stone (feature 011, FR-007). */
export const PURITY_CHANCE_DIVISOR = 5

/** Levelling length of the stage curve: stage 5 gives 4.54 times stage 1, the ceiling is about 20.5 (R7). */
export const MATERIAL_CURVE_LEVELLING = 20

/** Hard gives 1.5 times the budget per run; hard waves take about twice as long (R7, FR-005a). */
export const HARD_MATERIAL_MULTIPLIER = 1.5

/** Share of a wave's budget by archetype; the boss weight is its chest's share (answer A). */
export const MATERIAL_ARCHETYPE_WEIGHT: Record<EnemyArchetype, number> = {
  grunt: 1,
  runner: 1,
  brute: 3,
  caster: 3,
  elite: 20,
  boss: 2000,
}

/** Growth of a kill's weight per wave (011's value). */
export const MATERIAL_WAVE_GROWTH = 1.02

/** Scroll rank odds on stage 1 (R8, FR-005b). Sums to 1. */
export const SCROLL_RANK_ODDS_STAGE_1: Record<ScrollRank, number> = {
  low: 0.85,
  medium: 0.11,
  high: 0.035,
  highest: 0.005,
}

/** Scroll rank odds the stages level off to (R8). Sums to 1. */
export const SCROLL_RANK_ODDS_LIMIT: Record<ScrollRank, number> = {
  low: 0.4,
  medium: 0.3,
  high: 0.2,
  highest: 0.1,
}

/** Levelling length of the move from the stage-1 odds to the limit odds (R8). */
export const SCROLL_RANK_LEVELLING = 20

/** Stages below the best unlocked stage that still drop at full rate (R17, FR-005c). */
export const MATERIAL_FACTOR_FULL_STAGES = 2

/** Factor per further stage below that window (R17). */
export const MATERIAL_FACTOR_STEP = 0.75

/** Lowest factor; the database check on `runs.material_factor` uses the same bound (R17). */
export const MATERIAL_FACTOR_FLOOR = 0.1
