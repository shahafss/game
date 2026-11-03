import type {
  BlockShape,
  LookArt,
  LookId,
  LookTier,
  ObstaclePiece,
  ParticleKind,
  ParticleTuning,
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
// Obstacle shadows, by eye: clearly stronger than the props' baked ones (FR-010). The colour is per
// look (`LookArt.obstacleShadowColor`, feature 022).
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
/** Feature 022: the crypt's wall torches, over the edge band, under the obstacle shadows. */
export const TORCH_DEPTH = -78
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

// Feature 022 (data-model.md "ParticleTuning start values"; research R6): the motion and look of
// each particle kind, by eye. The pollen entry is built from the POLLEN_* constants, so the meadow's
// pollen does not change (FR-013).
export const PARTICLE_TUNING: Readonly<Record<ParticleKind, ParticleTuning>> = {
  pollen: {
    texture: "dot",
    sizePx: POLLEN_SIZE_PX,
    speedMinPxPerS: POLLEN_SPEED_MIN_PX_PER_S,
    speedMaxPxPerS: POLLEN_SPEED_MAX_PX_PER_S,
    headingRad: Math.PI,
    headingSpreadRad: 2 * Math.PI,
    alphaMin: POLLEN_ALPHA_MIN,
    alphaMax: POLLEN_ALPHA_MAX,
    swayAmplitudePx: 0,
    swayPeriodMs: 0,
    tiltRad: 0,
    pulsePeriodMs: 0,
  },
  leaves: {
    texture: "leaf",
    sizePx: 5,
    speedMinPxPerS: 16,
    speedMaxPxPerS: 30,
    headingRad: Math.PI / 2,
    headingSpreadRad: 0.6,
    alphaMin: 0.35,
    alphaMax: 0.6,
    swayAmplitudePx: 10,
    swayPeriodMs: 2400,
    tiltRad: 0.5,
    pulsePeriodMs: 0,
  },
  fireflies: {
    texture: "dot",
    sizePx: 4,
    speedMinPxPerS: 4,
    speedMaxPxPerS: 10,
    headingRad: Math.PI,
    headingSpreadRad: 2 * Math.PI,
    alphaMin: 0.15,
    alphaMax: 0.5,
    swayAmplitudePx: 0,
    swayPeriodMs: 0,
    tiltRad: 0,
    pulsePeriodMs: 2000,
  },
  snow: {
    texture: "dot",
    sizePx: 3,
    speedMinPxPerS: 20,
    speedMaxPxPerS: 40,
    headingRad: Math.PI / 2,
    headingSpreadRad: 0.4,
    alphaMin: 0.15,
    alphaMax: 0.35,
    swayAmplitudePx: 4,
    swayPeriodMs: 3000,
    tiltRad: 0,
    pulsePeriodMs: 0,
  },
  dust: {
    texture: "dot",
    sizePx: 3,
    speedMinPxPerS: 1,
    speedMaxPxPerS: 4,
    headingRad: Math.PI,
    headingSpreadRad: 2 * Math.PI,
    alphaMin: 0.12,
    alphaMax: 0.3,
    swayAmplitudePx: 0,
    swayPeriodMs: 0,
    tiltRad: 0,
    pulsePeriodMs: 0,
  },
}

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

const propPieces = (entries: readonly (readonly [string, number])[]): readonly PropPiece[] =>
  entries.map(([frame, weight]) => ({ frame, weight }))

const MEADOW_PROPS: readonly PropPiece[] = propPieces(MEADOW_FRAME_WEIGHTS)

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
  particleColor: 0xfff3b0,
  particleKind: "pollen",
  obstacleShadowColor: 0x1a2008,
  edgeTorches: null,
}

// Feature 022 (research R2; data-model.md "Looks"): the other four looks. Frame names equal the
// pack's file names without ".png" (the crypt's Skull and Bone icons are `bone_<n>`). Weights: 1 by
// default, 0.5 for puddles, 0.6 for rock piles, barrels and bowls, 0.3 for the jungle skull.
// Obstacle shapes follow the 021 data-model start rules on the built frame sizes (T004 build): rocks
// are round (about 0, 3, w/2 - 2, 10, min of the halves), rock piles a wide pill (0, 4, w/2 - 2, 11,
// 11), barrels, crates, blocks and stumps boxes (0, 5, w/2 - 3, 10, corner 4 or 5). A frame narrower
// than 24 px gets the 10 px half thickness on both sides; the Emerald Jungle stump is 28 px tall, so
// its shape sits 4 px low to stay inside the frame. Tuned by eye with the DEV outline (T014).

// Autumn Forest (pack 611011).
const AUTUMN_PROPS: readonly PropPiece[] = propPieces([
  ["greenery_1", 1],
  ["greenery_2", 1],
  ["greenery_3", 1],
  ["greenery_4", 1],
  ["greenery_5", 1],
  ["greenery_6", 1],
  ["greenery_7", 1],
  ["greenery_8", 1],
  ["greenery_9", 1],
  ["decor_5", 0.5],
  ["decor_6", 0.5],
  ["decor_7", 0.5],
])

const AUTUMN_OBSTACLES: readonly ObstaclePiece[] = [
  { frame: "stones_2", weight: 0.6, shape: blockShape(0, 4, 27, 11, 11) },
  { frame: "stones_3", weight: 1, shape: blockShape(0, 3, 20, 10, 10) },
  { frame: "stones_4", weight: 0.6, shape: blockShape(0, 4, 24, 11, 11) },
  { frame: "stones_5", weight: 1, shape: blockShape(0, 3, 21, 10, 10) },
  { frame: "stones_6", weight: 1, shape: blockShape(0, 3, 17, 10, 10) },
  { frame: "decor_1", weight: 0.6, shape: blockShape(0, 5, 10, 10, 4) },
  { frame: "tree_13", weight: 1, shape: blockShape(0, 5, 16, 10, 5) },
  { frame: "tree_14", weight: 1, shape: blockShape(0, 5, 20, 10, 5) },
  { frame: "tree_15", weight: 1, shape: blockShape(0, 5, 14, 10, 5) },
]

const AUTUMN_ART: LookArt = {
  groundTint: 0xe4dcc8,
  propTint: 0xffffff,
  edgeWidthPx: 64,
  props: AUTUMN_PROPS,
  obstacles: AUTUMN_OBSTACLES,
  obstacleCount: 32,
  startClearRadiusPx: 240,
  propCount: 50,
  particleCount: 24,
  vignetteColor: 0x3a2008,
  particleColor: 0xd9822b,
  particleKind: "leaves",
  obstacleShadowColor: 0x2a1a08,
  edgeTorches: null,
}

// Emerald Jungle (pack 781551).
const JUNGLE_PROPS: readonly PropPiece[] = propPieces([
  ["greenery_1", 1],
  ["greenery_2", 1],
  ["greenery_3", 1],
  ["greenery_4", 1],
  ["greenery_5", 1],
  ["greenery_7", 1],
  ["greenery_8", 1],
  ["greenery_9", 1],
  ["greenery_10", 1],
  ["decor_5", 0.3],
])

const JUNGLE_OBSTACLES: readonly ObstaclePiece[] = [
  { frame: "stones_4", weight: 1, shape: blockShape(0, 3, 22, 10, 10) },
  { frame: "stones_5", weight: 1, shape: blockShape(0, 3, 12, 10, 10) },
  { frame: "stones_6", weight: 1, shape: blockShape(0, 3, 13, 10, 10) },
  { frame: "stones_7", weight: 1, shape: blockShape(0, 3, 13, 10, 10) },
  { frame: "stones_8", weight: 1, shape: blockShape(0, 3, 15, 10, 10) },
  { frame: "stones_9", weight: 1, shape: blockShape(0, 3, 10, 10, 10) },
  { frame: "stones_10", weight: 1, shape: blockShape(0, 3, 11, 10, 10) },
  { frame: "tree_11", weight: 1, shape: blockShape(0, 4, 10, 10, 5) },
  { frame: "tree_13", weight: 1, shape: blockShape(0, 5, 17, 10, 5) },
  { frame: "decor_1", weight: 0.6, shape: blockShape(0, 5, 14, 10, 4) },
]

const JUNGLE_ART: LookArt = {
  groundTint: 0xdce0d0,
  propTint: 0xffffff,
  edgeWidthPx: 64,
  props: JUNGLE_PROPS,
  obstacles: JUNGLE_OBSTACLES,
  obstacleCount: 32,
  startClearRadiusPx: 240,
  propCount: 50,
  particleCount: 20,
  vignetteColor: 0x0a2a10,
  particleColor: 0xfff0c8,
  particleKind: "fireflies",
  obstacleShadowColor: 0x0a1a08,
  edgeTorches: null,
}

// Frostpeak Pass (pack 891123).
const FROST_PROPS: readonly PropPiece[] = propPieces([
  ["greenery_1", 1],
  ["greenery_2", 1],
  ["greenery_3", 1],
  ["greenery_4", 1],
  ["greenery_5", 1],
  ["greenery_6", 1],
  ["greenery_7", 1],
  ["greenery_8", 1],
  ["greenery_9", 1],
])

const FROST_OBSTACLES: readonly ObstaclePiece[] = [
  { frame: "stones_2", weight: 0.6, shape: blockShape(0, 4, 26, 11, 11) },
  { frame: "stones_3", weight: 1, shape: blockShape(0, 3, 18, 10, 10) },
  { frame: "stones_4", weight: 1, shape: blockShape(0, 3, 17, 10, 10) },
  { frame: "stones_5", weight: 1, shape: blockShape(0, 3, 21, 10, 10) },
  { frame: "stones_6", weight: 1, shape: blockShape(0, 3, 26, 10, 10) },
  { frame: "stones_7", weight: 1, shape: blockShape(0, 3, 23, 10, 10) },
  { frame: "decor_9", weight: 0.6, shape: blockShape(0, 5, 10, 10, 4) },
  { frame: "tree_13", weight: 1, shape: blockShape(0, 5, 17, 10, 5) },
  { frame: "tree_14", weight: 1, shape: blockShape(0, 5, 20, 10, 5) },
  { frame: "tree_15", weight: 1, shape: blockShape(0, 5, 14, 10, 5) },
]

const FROST_ART: LookArt = {
  groundTint: 0xb4bccc,
  propTint: 0xffffff,
  edgeWidthPx: 64,
  props: FROST_PROPS,
  obstacles: FROST_OBSTACLES,
  obstacleCount: 32,
  startClearRadiusPx: 240,
  propCount: 50,
  particleCount: 28,
  vignetteColor: 0x1a2a40,
  particleColor: 0xffffff,
  particleKind: "snow",
  obstacleShadowColor: 0x283850,
  edgeTorches: null,
}

// Dark Crypt (packs 891134 and 101210).
const CRYPT_PROPS: readonly PropPiece[] = propPieces([
  ["greenery_1", 1],
  ["greenery_3", 1],
  ["greenery_4", 1],
  ["greenery_6", 1],
  ["greenery_7", 1],
  ["decor_14", 1],
  ["decor_15", 1],
  ["decor_31", 1],
  ["bone_1", 1],
  ["bone_3", 1],
  ["bone_15", 1],
  ["bone_17", 1],
  ["bone_21", 1],
  ["bone_41", 1],
])

const CRYPT_OBSTACLES: readonly ObstaclePiece[] = [
  { frame: "decor_2", weight: 0.6, shape: blockShape(0, 5, 10, 10, 4) },
  { frame: "decor_17", weight: 0.6, shape: blockShape(0, 5, 14, 10, 4) },
  { frame: "decor_20", weight: 1, shape: blockShape(0, 5, 19, 10, 4) },
  { frame: "decor_21", weight: 1, shape: blockShape(0, 5, 11, 10, 4) },
  { frame: "bricks_3", weight: 1, shape: blockShape(0, 5, 24, 10, 4) },
  { frame: "bricks_5", weight: 1, shape: blockShape(0, 5, 14, 10, 4) },
  { frame: "bricks_7", weight: 1, shape: blockShape(0, 5, 25, 10, 4) },
  { frame: "bricks_9", weight: 1, shape: blockShape(0, 5, 13, 10, 5) },
  { frame: "bricks_10", weight: 1, shape: blockShape(0, 5, 13, 10, 5) },
  { frame: "stones_4", weight: 1, shape: blockShape(0, 3, 18, 10, 10) },
  { frame: "stones_6", weight: 1, shape: blockShape(0, 3, 16, 10, 10) },
  { frame: "stones_7", weight: 1, shape: blockShape(0, 3, 16, 10, 10) },
]

const CRYPT_ART: LookArt = {
  groundTint: 0xffffff,
  propTint: 0xffffff,
  edgeWidthPx: 64,
  props: CRYPT_PROPS,
  obstacles: CRYPT_OBSTACLES,
  obstacleCount: 32,
  startClearRadiusPx: 240,
  propCount: 50,
  particleCount: 24,
  vignetteColor: 0x000000,
  particleColor: 0xb8b0a0,
  particleKind: "dust",
  obstacleShadowColor: 0x000000,
  // Research R5: 32 torches (spacing 375 px), the fire frames played at the pack's 50 ms per frame
  edgeTorches: {
    handleFrame: "torch",
    fireFrames: ["fire_1", "fire_2", "fire_3", "fire_4", "fire_5", "fire_6", "fire_7"],
    frameMs: 50,
    spacingPx: 375,
  },
}

// Tier I and tier X per look (research R8). Phase D feedback 2026-11-02 (meadow): no extra props per
// tier (the field is the same), a stronger tint shift (each channel of tier X stays at or above 65%
// of tier I) and a stronger vignette. Autumn and jungle copy the meadow's endpoints; the frost look
// ends in a colder dusk, the crypt in a darker, stronger one.
const MEADOW_TIER_FIRST: LookTier = {
  tint: 0xffffff,
  vignetteAlpha: 0.4,
}
const MEADOW_TIER_LAST: LookTier = {
  tint: 0xd8c4a8,
  vignetteAlpha: 0.55,
}
const FROST_TIER_LAST: LookTier = {
  tint: 0xc4c8d8,
  vignetteAlpha: 0.55,
}
const CRYPT_TIER_FIRST: LookTier = {
  tint: 0xffffff,
  vignetteAlpha: 0.5,
}
const CRYPT_TIER_LAST: LookTier = {
  tint: 0xc8c0c8,
  vignetteAlpha: 0.7,
}

export const LOOKS: Readonly<Record<LookId, StageLook>> = {
  sunlitMeadow: {
    id: "sunlitMeadow",
    tierEnds: { first: MEADOW_TIER_FIRST, last: MEADOW_TIER_LAST },
    art: MEADOW_ART,
  },
  autumnForest: {
    id: "autumnForest",
    tierEnds: { first: MEADOW_TIER_FIRST, last: MEADOW_TIER_LAST },
    art: AUTUMN_ART,
  },
  emeraldJungle: {
    id: "emeraldJungle",
    tierEnds: { first: MEADOW_TIER_FIRST, last: MEADOW_TIER_LAST },
    art: JUNGLE_ART,
  },
  frostpeakPass: {
    id: "frostpeakPass",
    tierEnds: { first: MEADOW_TIER_FIRST, last: FROST_TIER_LAST },
    art: FROST_ART,
  },
  darkCrypt: {
    id: "darkCrypt",
    tierEnds: { first: CRYPT_TIER_FIRST, last: CRYPT_TIER_LAST },
    art: CRYPT_ART,
  },
}
