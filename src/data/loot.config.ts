import type { EnemyArchetype } from "@/data/waves.config"

/** Pull speed of loot toward the hero, in px/s (same as XP gems). */
export const LOOT_MAGNET_SPEED = 320

/** Distance from the hero, in px, at which a pulled drop counts as collected (same as XP gems). */
export const LOOT_COLLECT_RADIUS = 18

/** Minimum landing distance of a gear drop spilled from a chest, in px. */
export const CHEST_SPILL_MIN_DISTANCE = 40

/** Maximum landing distance of a gear drop spilled from a chest, in px. */
export const CHEST_SPILL_MAX_DISTANCE = 80

/** Flight time of a spilled gear drop, in ms. */
export const CHEST_SPILL_DURATION_MS = 350

/** Target arrival time of the victory pull, in ms. */
export const VICTORY_PULL_TARGET_MS = 900

/** Hard cap on the victory collection phase, in ms, before loot is force-credited. */
export const VICTORY_COLLECT_MAX_MS = 2500

/**
 * Chance that a boss chest holds one rare scroll, by wave (feature 010). The first entry whose
 * `fromWave` is reached wins; below wave 20 a chest never holds a scroll.
 */
export const RARE_SCROLL_CHEST_CHANCES: readonly { fromWave: number; chance: number }[] = [
  { fromWave: 30, chance: 0.6 },
  { fromWave: 20, chance: 0.3 },
]

/**
 * Chance that one grunt in wave 1 of stage 1 drops an Enhancement Stone (feature 011, research R5).
 * Tuned so a full normal run gives about 0.05 stones on stage 1 and 0.5 on stage 5 (SC-002).
 */
export const STONE_BASE_CHANCE = 0.000046

/** How much likelier each archetype is to drop a stone than a grunt. A boss's is its chest's. */
export const STONE_ARCHETYPE_MULTIPLIER: Record<EnemyArchetype, number> = {
  grunt: 1,
  runner: 1,
  brute: 3,
  caster: 3,
  elite: 20,
  boss: 300,
}

/** The stone chance grows by this factor with each wave... */
export const STONE_WAVE_GROWTH = 1.02

/** ...and by this factor with each stage after the first. */
export const STONE_STAGE_GROWTH = 1.05

/** A Purity Stone is this many times rarer than an Enhancement Stone (FR-007). */
export const PURITY_CHANCE_DIVISOR = 5
