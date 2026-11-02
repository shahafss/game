// Feature 020 (data-model.md "LookId", "Look"): the shapes of a stage look, the visual style a stage
// is drawn with. Pure types, shared with the server through `sync-shared.mjs` (Principle I).

/** The five looks, one per theme of the stage arc. */
export type LookId =
  | "sunlitMeadow"
  | "autumnForest"
  | "emeraldJungle"
  | "frostpeakPass"
  | "darkCrypt"

/** The mood of one tier (I..X) of a look; the ten entries are interpolated from two endpoints. */
export interface LookTier {
  /** 0xRRGGBB multiplied into the ground and the props. */
  tint: number
  /** 0..1, the vignette's opacity. */
  vignetteAlpha: number
}

/** One decoration piece of a look: a frame of its props atlas and how often it is picked. */
export interface PropPiece {
  /** A frame name in the look's props atlas. */
  frame: string
  /** Relative pick weight, above 0. */
  weight: number
}

/**
 * Feature 021 (data-model.md "BlockShape"): the blocking shape of an obstacle piece, an axis-aligned
 * rounded rectangle in drawn px, relative to the frame's centre. `cornerRadius` equal to both halves
 * is a circle; a small one is a box.
 */
export interface BlockShape {
  /** Shape centre minus frame centre, x (mirrored for a flipped placement). */
  offsetX: number
  /** The same, y; positive is lower (the footprint is the picture's lower part). */
  offsetY: number
  /** Above 0. */
  halfWidth: number
  /** Above 0. */
  halfHeight: number
  /** Above 0 and at most min(halfWidth, halfHeight). */
  cornerRadius: number
}

/** One obstacle piece of a look: a frame of its props atlas, its pick weight and its blocking shape. */
export interface ObstaclePiece {
  /** A frame name in the look's props atlas. */
  frame: string
  /** Relative pick weight, above 0. */
  weight: number
  /** What blocks, set by eye per piece. */
  shape: BlockShape
}

/** What a look with built art draws. */
export interface LookArt {
  /** 0xRRGGBB multiplied into the ground (and the edge) to mute it for readability. */
  groundTint: number
  /** 0xRRGGBB multiplied into the props. */
  propTint: number
  /** Width of the edge strip outside the field, and of the camera margin. */
  edgeWidthPx: number
  /** At least one piece. */
  props: readonly PropPiece[]
  /** Props over the whole field at tier I. */
  propCount: number
  /** Feature 021: the solid pieces; empty for a look with art but no obstacles. */
  obstacles: readonly ObstaclePiece[]
  /** Feature 021: obstacles per stage, the same on every stage and tier of the look. */
  obstacleCount: number
  /** Feature 021: no obstacle shape lies within this distance of the start point (0, 0). */
  startClearRadiusPx: number
  /** Ambient particles at tier I. */
  particleCount: number
  /** 0xRRGGBB of the vignette. */
  vignetteColor: number
  /** 0xRRGGBB of the ambient particles. */
  pollenColor: number
}

/** One look: its tier endpoints and its art, or null when it has none yet (the fallback look). */
export interface StageLook {
  id: LookId
  /** Tier I and tier X; the tiers between are interpolated. */
  tierEnds: { first: LookTier; last: LookTier }
  art: LookArt | null
}
