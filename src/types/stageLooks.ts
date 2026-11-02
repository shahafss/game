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
