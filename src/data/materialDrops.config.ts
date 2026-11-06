import type { KillMaterialArchetype } from "@/data/enemies.config"
import type { DropMaterialKind, ScrollRank } from "@/types/material"

// Stage-based material drop model (feature 012, research R7, R8, R17; user's Phase B answer A:
// boss-chest scrolls are part of the budget; feature 015 research R9: the budget is per stage
// minute). Pure constants; the rules are in materialDrops.rules.

/**
 * Expected drops of one stage minute played on stage 1, kills, mini chests and boss chests
 * together (feature 015, research R9, FR-044). A run's budget is this times the stage curve times
 * the stage's minutes. Refit in feature 015 T013 (research R9): the start values were feature
 * 013's per-round values x 60 / 22 (0.0355 / 0.02172 / 0.004344); with the curve below they put
 * scrolls, stones and purity per hour of the time-based frontier model within 5% of the baseline
 * of T002 on stages 1, 5, 10, 20, 30, 40 and 50 (first Low scroll in about 47 minutes). Stone:
 * scroll x 0.11 / 0.18 (012's ratio). Purity: the stone budget divided by 5 (a Purity Stone is
 * five times rarer, 011).
 *
 * Feature 026 (research R5, FR-010): the scroll budget is unchanged, the stone budget is halved
 * (0.01971 -> 0.009855) and purity stays a fifth of the stones (0.001971).
 */
export const MATERIAL_BUDGET_PER_MINUTE_STAGE_1: Record<DropMaterialKind, number> = {
  scroll: 0.03226,
  stone: 0.009855,
  purity: 0.001971,
}

/** A Purity Stone is this many times rarer than an Enhancement Stone (feature 011, FR-007). */
export const PURITY_CHANCE_DIVISOR = 5

/**
 * Gain of the budget curve: the per-minute budget rises from 1 towards 1 + gain (research R6; fitted
 * with the levelling below to the pacing anchors and to SC-004).
 */
export const MATERIAL_CURVE_GAIN = 15

/**
 * Levelling length of the budget curve, on (stage - 1). Longer than the rank odds' 20 so the
 * budget keeps growing and materials per hour do not drop (research R6). Fitted in T013.
 */
export const MATERIAL_CURVE_LEVELLING = 38.75

/** Hard gives 1.5 times the budget per run (R7, FR-005a). */
export const HARD_MATERIAL_MULTIPLIER = 1.5

/**
 * Share of the kill budget by archetype. Feature 026: the mini-boss and boss entries are gone;
 * their chests roll per slot (`MINI_CHEST_SLOT_WEIGHT`, `BOSS_CHEST_SLOT_WEIGHT`).
 */
export const MATERIAL_ARCHETYPE_WEIGHT: Record<KillMaterialArchetype, number> = {
  grunt: 1,
  runner: 1,
  brute: 3,
  swarmer: 0.25,
  shaman: 3,
  bomber: 3,
  shieldbearer: 3,
  splitter: 3,
  splitterCopy: 1,
}

/**
 * Weight of one extra slot (drop 2 or 3) of a mini-boss chest, in grunt kills (feature 026,
 * research R5): the old per-chest elite weight (20) was too small for a slot.
 */
export const MINI_CHEST_SLOT_WEIGHT = 1200

/** Weight of one extra slot (drop 2 or 3) of a boss chest, in grunt kills (feature 026, R5). */
export const BOSS_CHEST_SLOT_WEIGHT = 1500

/**
 * A kill's weight rises by this factor over the whole stage (research R9): 011's 1.02 per round,
 * applied over nine rounds. The weight at stage time t is `MATERIAL_TIME_RISE ^ f`.
 */
export const MATERIAL_TIME_RISE = 1.02 ** 9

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
