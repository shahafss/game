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
 * Odds of a chest holding 1, 2 or 3 drops (feature 026, research R4, FR-006). A boss chest's row
 * is by its boss (index 0 = boss 1); a boss above the third uses the third row. Each row sums to 1.
 */
export const CHEST_DROP_COUNT_ODDS: {
  readonly mini: readonly [number, number, number]
  readonly boss: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ]
} = {
  mini: [0.7, 0.22, 0.08],
  boss: [
    [0.5, 0.35, 0.15],
    [0.3, 0.45, 0.25],
    [0.15, 0.45, 0.4],
  ],
}
