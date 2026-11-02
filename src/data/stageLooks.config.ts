import type {
  BlockShape,
  LookArt,
  LookId,
  LookTier,
  ObstaclePiece,
  PropPiece,
  StageLook,
} from "@/types/stageLooks"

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

// Feature 021 (data-model.md "Constants"): the blocking obstacles. Values marked "by eye" are start
// values tuned with the user (T020); the rest are rules proven by tests/unit/data/stageLooks.spec.ts.
/** Every shape is at least this thick on its short side (no tunnelling, research R4). */
export const OBSTACLE_MIN_HALF_THICKNESS_PX = 10
/** The tallest an obstacle frame may be (FR-002). */
export const OBSTACLE_MAX_HEIGHT_PX = 32
/** The obstacle grid is inset from the field edge by this much. */
export const OBSTACLE_FIELD_MARGIN_PX = 96
/** How far an obstacle may sit from its cell centre, as a share of the cell, per axis. */
export const OBSTACLE_JITTER_SHARE = 0.3
/** Grid cells per obstacle (room for rejected cells). */
export const OBSTACLE_CELL_SPARE = 2
/** Gap between shapes and from a shape to the field edge; wider than two elite bodies. */
export const OBSTACLE_MIN_GAP_PX = 96
/** Size of a collision lookup cell. */
export const OBSTACLE_GRID_CELL_PX = 128
/** At least the largest collider radius that queries the field (elite body, hero, drop clearance). */
export const OBSTACLE_QUERY_MARGIN_PX = 48
/** A drop's centre stays this far outside a shape; at least the hero's body radius. */
export const DROP_CLEARANCE_PX = 16
/** Prop grid cells per prop. */
export const PROP_CELL_SPARE = 2
/** Extra room between a prop's frame and an obstacle's frame (FR-018). */
export const PROP_OBSTACLE_CLEARANCE_PX = 8
// Obstacle looks, by eye: the shadow is clearly stronger than the props' baked ones (FR-010).
export const OBSTACLE_SHADOW_COLOR = 0x1a2008
export const OBSTACLE_SHADOW_ALPHA = 0.45
/** Shadow width divided by shape width. */
export const OBSTACLE_SHADOW_WIDTH_SHARE = 1.25
/** Shadow height divided by shape width (a flat ellipse). */
export const OBSTACLE_SHADOW_HEIGHT_SHARE = 0.45
/** Arena fade out and in (FR-012). */
export const OBSTACLE_FADE_MS = 400

// Depths: the ground is at -100 and the actors are at 4 and above.
export const PROP_DEPTH = -90
export const EDGE_DEPTH = -80
/** Over the props and the edge, under the drops and actors (FR-009). */
export const OBSTACLE_SHADOW_DEPTH = -75
export const OBSTACLE_DEPTH = -70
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

const blockShape = (
  offsetX: number,
  offsetY: number,
  halfWidth: number,
  halfHeight: number,
  cornerRadius: number
): BlockShape => ({ offsetX, offsetY, halfWidth, halfHeight, cornerRadius })

// Sunlit Meadow. Frame names equal the pack's file names without ".png" (research R12). Start
// weights: 1 for tufts, bushes and mushrooms; 0.5 for puddles. Feature 021 FR-010: the stones and the
// stumps are blocking obstacles now (see MEADOW_OBSTACLES), so they are no longer walk-over props.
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
  ["decor_5", 0.5],
  ["decor_6", 0.5],
  ["decor_7", 0.5],
]

const MEADOW_PROPS: readonly PropPiece[] = MEADOW_FRAME_WEIGHTS.map(([frame, weight]) => ({
  frame,
  weight,
}))

// Feature 021: the blocking pieces (research R1, R8). Shapes follow the data-model start rules from
// the built frame sizes (T003): about w/2 - 2 wide and 20 px thick for the boulders, a box for the
// barrel and the stumps; tuned by eye with the DEV outline (T020). Weights: 1 for boulders and
// stumps, 0.6 for the rock pile and the barrel.
const MEADOW_OBSTACLES: readonly ObstaclePiece[] = [
  { frame: "stones_2", weight: 0.6, shape: blockShape(0, 4, 28, 11, 11) },
  { frame: "stones_3", weight: 1, shape: blockShape(0, 3, 20, 10, 10) },
  { frame: "stones_4", weight: 1, shape: blockShape(0, 3, 17, 10, 10) },
  { frame: "stones_5", weight: 1, shape: blockShape(0, 3, 22, 10, 10) },
  { frame: "stones_6", weight: 1, shape: blockShape(0, 3, 28, 10, 10) },
  { frame: "stones_7", weight: 1, shape: blockShape(0, 3, 24, 10, 10) },
  { frame: "decor_10", weight: 0.6, shape: blockShape(0, 5, 12, 10, 4) },
  { frame: "tree_13", weight: 1, shape: blockShape(0, 5, 17, 10, 5) },
  { frame: "tree_14", weight: 1, shape: blockShape(0, 5, 20, 10, 5) },
  { frame: "tree_15", weight: 1, shape: blockShape(0, 5, 14, 10, 5) },
]

const MEADOW_ART: LookArt = {
  groundTint: 0xe2e8d4,
  propTint: 0xffffff,
  edgeWidthPx: 64,
  props: MEADOW_PROPS,
  obstacles: MEADOW_OBSTACLES,
  obstacleCount: 32,
  startClearRadiusPx: 240,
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
