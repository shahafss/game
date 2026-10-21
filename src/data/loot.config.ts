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
