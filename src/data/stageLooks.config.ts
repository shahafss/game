import type { LookArt, LookId, LookTier, PropPiece, StageLook } from "@/types/stageLooks"

// Feature 020 (data-model.md "Look", "LookTier", "LookArt"; research R2, R9, R12): the five stage
// looks and the tuning constants of the stage look system. Start values are tuned by eye with the
// user. Pure data (Principle I): the server receives this file through sync-shared.mjs.

export const LOOK_IDS: readonly LookId[] = [
  "sunlitMeadow",
  "autumnForest",
  "emeraldJungle",
  "frostpeakPass",
  "darkCrypt",
]

/** Fixed seed the prop layout derives from (not the run seed: a stage looks the same every run). */
export const LAYOUT_BASE_SEED = "b6d928c32c649c6f625f0543c045e305"

/** How far a prop may sit from its cell centre, as a share of the cell, per axis. */
export const PROP_JITTER_SHARE = 0.3
/** Props stay this far inside the field edge (at least half the widest prop frame). */
export const PROP_FIELD_MARGIN_PX = 64
/** The tallest a prop may be: half of the hero's 48 px height (FR-007). */
export const PROP_MAX_HEIGHT_PX = 24

// Depths: the ground is at -100 and the actors are at 4 and above.
export const PROP_DEPTH = -90
export const EDGE_DEPTH = -80
export const POLLEN_DEPTH = 20
export const VIGNETTE_DEPTH = 21

/** The most ambient particles any look can ask for. */
export const PARTICLE_POOL_MAX = 48
/** How far past the view a pollen speck may drift before it wraps to the other side. */
export const POLLEN_VIEW_MARGIN_PX = 32
// Pollen values: start values, tuned by eye. Phase D feedback round 2 2026-11-02: small and faint
// again (as the first version), so the specks are not mistaken for projectiles.
export const POLLEN_SIZE_PX = 4
export const POLLEN_SPEED_MIN_PX_PER_S = 6
export const POLLEN_SPEED_MAX_PX_PER_S = 18
export const POLLEN_ALPHA_MIN = 0.2
export const POLLEN_ALPHA_MAX = 0.45

// Sunlit Meadow. Frame names equal the pack's file names without ".png" (research R12). Start
// weights: 1 for tufts, bushes, mushrooms and stones; 0.5 for stumps and puddles.
const MEADOW_FRAME_WEIGHTS: readonly (readonly [string, number])[] = [
  ["greenery_1", 1],
  ["greenery_2", 1],
  ["greenery_3", 1],
  ["greenery_4", 1],
  ["greenery_5", 1],
  ["greenery_6", 1],
  ["greenery_7", 1],
  ["greenery_8", 1],
  ["greenery_9", 1],
  ["greenery_10", 1],
  ["stones_2", 1],
  ["stones_3", 1],
  ["stones_4", 1],
  ["stones_5", 1],
  ["stones_6", 1],
  ["stones_7", 1],
  ["tree_13", 0.5],
  ["tree_14", 0.5],
  ["tree_15", 0.5],
  ["decor_5", 0.5],
  ["decor_6", 0.5],
  ["decor_7", 0.5],
]

const MEADOW_PROPS: readonly PropPiece[] = MEADOW_FRAME_WEIGHTS.map(([frame, weight]) => ({
  frame,
  weight,
}))

const MEADOW_ART: LookArt = {
  groundTint: 0xe2e8d4,
  propTint: 0xffffff,
  edgeWidthPx: 64,
  props: MEADOW_PROPS,
  // Phase D feedback round 2 2026-11-02: 50 props and 24 pollen specks, the same in every tier.
  propCount: 50,
  particleCount: 24,
  vignetteColor: 0x2a3a10,
  pollenColor: 0xfff3b0,
}

// Tier I and tier X of the meadow; the looks without art copy them until their own slice sets them.
// Phase D feedback 2026-11-02: no extra props per tier (the field is the same), a stronger tint shift
// (each channel of tier X stays at or above 65% of tier I) and a stronger vignette.
const MEADOW_TIER_FIRST: LookTier = {
  tint: 0xffffff,
  vignetteAlpha: 0.4,
}
const MEADOW_TIER_LAST: LookTier = {
  tint: 0xd8c4a8,
  vignetteAlpha: 0.55,
}

const lookWithoutArt = (id: LookId): StageLook => ({
  id,
  tierEnds: { first: MEADOW_TIER_FIRST, last: MEADOW_TIER_LAST },
  art: null,
})

export const LOOKS: Readonly<Record<LookId, StageLook>> = {
  sunlitMeadow: {
    id: "sunlitMeadow",
    tierEnds: { first: MEADOW_TIER_FIRST, last: MEADOW_TIER_LAST },
    art: MEADOW_ART,
  },
  autumnForest: lookWithoutArt("autumnForest"),
  emeraldJungle: lookWithoutArt("emeraldJungle"),
  frostpeakPass: lookWithoutArt("frostpeakPass"),
  darkCrypt: lookWithoutArt("darkCrypt"),
}
