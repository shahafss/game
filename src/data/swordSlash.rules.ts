// Where and how big the sword's fire slash is drawn (feature 023, data-model "Slash placement",
// research R4). A pure rule: it turns the art to the aim, mirrors it with the hero's facing and
// fits it to the attack's range and arc. No Phaser, no allocation.

import type { Facing } from "@/types/heroArt"
import {
  SLASH_ART_ARC_DEG,
  SLASH_FORWARD_ANGLE_RAD,
  SLASH_REACH_FRACTION,
} from "@/data/effectArt.config"

// The sprite transform of one slash. Filled by writeSlashPlacement.
export interface SlashPlacement {
  rotation: number
  scaleX: number
  scaleY: number
}

// Writes the sprite rotation and scale for one slash into `out`.
// - The art's forward direction (SLASH_FORWARD_ANGLE_RAD) is turned onto the aim.
// - The art sweeps counter-clockwise on screen, the sword clockwise when the hero faces right, so
//   facing right mirrors the art across its forward axis (negative scaleY).
// - The art's measured reach (a share of the frame width) is scaled to `range`, and its measured
//   body (SLASH_ART_ARC_DEG) to `arcDeg` across the sweep.
// `sourceWidth` is the slash frame's source width in texture pixels.
export function writeSlashPlacement(
  aimX: number,
  aimY: number,
  facing: Facing,
  range: number,
  arcDeg: number,
  sourceWidth: number,
  out: SlashPlacement
): void {
  const aimAngle = Math.atan2(aimY, aimX)
  const reachScale = range / (SLASH_REACH_FRACTION * sourceWidth)
  const acrossScale = reachScale * (arcDeg / SLASH_ART_ARC_DEG)
  out.scaleX = reachScale
  if (facing === 1) {
    out.rotation = aimAngle + SLASH_FORWARD_ANGLE_RAD
    out.scaleY = -acrossScale
  } else {
    out.rotation = aimAngle - SLASH_FORWARD_ANGLE_RAD
    out.scaleY = acrossScale
  }
}
