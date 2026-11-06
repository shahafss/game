// Ground loot display tuning (feature 025, specs/025-item-art/data-model.md "Config").

/** Longest side of a drop on the ground, in game px (FR-011). */
export const LOOT_DISPLAY_PX = 28

/** Loot atlas cell size: twice the display size. */
export const LOOT_TEXTURE_PX = 56

/** Glow distance in texture px (fixed when the filter is created). */
export const AURA_DISTANCE = 4

/**
 * Glow scale, tuned by the user's play-test (T025): 4 x 4 = 16 texture px = 8 game px thick at the
 * display ratio (the first value, 0.75, gave 1.5 game px).
 */
export const AURA_SCALE = 4

/** Glow outer strength (constant, no pulse); tuned by the user's play-test (T025), first value 2. */
export const AURA_STRENGTH = 4

/** Glow quality (fixed when the filter is created). */
export const AURA_QUALITY = 6

/** Drops further than this outside the camera view are hidden. */
export const LOOT_CULL_MARGIN_PX = 32

/** Click reach around a drop's centre, a little more than the picture's half size (FR-019). */
export const CLICK_HIT_RADIUS_PX = 18

/** The label's bottom sits this far above the drop's centre. */
export const TOOLTIP_OFFSET_PX = 22

/**
 * A chest spill rests on the ground this long after landing before the pickup radius or the magnet
 * can take it (user's play-test 2026-11-04, FR-015). Game time, so it pauses with the run.
 */
export const CHEST_SPILL_REST_MS = 1000
