// Part composition (feature 017, research R19.2, contracts/hero-art-module.md "compose.ts").
// Only `import type` from the types file, by relative path with the `.ts` extension, so the
// build script can import this file under Node's type stripping and the client imports it
// normally: one formula, no drift.

import type { BoneFrame, PartPlacement, PartTransform } from "../types/heroArt.ts"

/**
 * A part's world transform (of its pivot point) from its bone frame and its placement in the
 * bone. Spriter's object composition, in screen convention (y down, angle clockwise):
 * position = bone position + rotate(bone angle)(bone scale * local position); angle = bone angle
 * + local angle (minus it when the bone's scale signs multiply to a negative number, i.e. the
 * bone is mirrored); scale = bone scale * local scale. Writes x, y, angle, scaleX and scaleY into
 * `out` and leaves `alpha` to the caller. No allocation.
 */
export function composePart(bone: BoneFrame, placement: PartPlacement, out: PartTransform): void {
  const scaledX = placement.x * bone.scaleX
  const scaledY = placement.y * bone.scaleY
  const cosine = Math.cos(bone.angle)
  const sine = Math.sin(bone.angle)
  const mirrored = bone.scaleX * bone.scaleY < 0
  out.x = bone.x + scaledX * cosine - scaledY * sine
  out.y = bone.y + scaledX * sine + scaledY * cosine
  out.angle = mirrored ? bone.angle - placement.angle : bone.angle + placement.angle
  out.scaleX = bone.scaleX * placement.scaleX
  out.scaleY = bone.scaleY * placement.scaleY
}
