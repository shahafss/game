import {
  HEAL_ARROW_BOTTOM_MARGIN_PX,
  HEAL_ARROW_ICON_GAP_PX,
  HEAL_ARROW_SIDE_MARGIN_PX,
  HEAL_ARROW_TOP_MARGIN_PX,
} from "@/data/healing.config"

// Feature 043 Revision 3 (FR-032, contracts/rules.md "healArrow.rules.ts"): where the edge arrow of an
// off-screen healing pickup sits on the screen. Pure and screen-space; no Phaser import, no allocation.

export interface HealArrowPlacement {
  /** Arrow centre. */
  x: number
  y: number
  /** Direction from the hero to the pickup, radians (the arrow texture points right at 0). */
  angle: number
  /** Icon centre, HEAL_ARROW_ICON_GAP_PX back from the arrow towards the hero. */
  iconX: number
  iconY: number
}

const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value

/**
 * Places the arrow for a pickup at screen point (targetX, targetY) seen from the hero at screen point
 * (originX, originY) on a width x height screen. Returns false, leaving `out` untouched, when the target
 * lies inside the screen (edges inclusive, like `isInView`). Otherwise writes the point where the ray from
 * the origin to the target leaves the inner rectangle (margins applied) into `out` and returns true. An
 * origin outside the inner rectangle is clamped into it first, and `angle` is measured from that clamped
 * origin so the arrow always points along the line it sits on. A screen smaller than the margins collapses
 * the rectangle to its centre.
 */
export const healArrowPlacement = (
  originX: number,
  originY: number,
  targetX: number,
  targetY: number,
  width: number,
  height: number,
  out: HealArrowPlacement
): boolean => {
  if (targetX >= 0 && targetX <= width && targetY >= 0 && targetY <= height) return false

  let minX = HEAL_ARROW_SIDE_MARGIN_PX
  let maxX = width - HEAL_ARROW_SIDE_MARGIN_PX
  let minY = HEAL_ARROW_TOP_MARGIN_PX
  let maxY = height - HEAL_ARROW_BOTTOM_MARGIN_PX
  if (minX > maxX) {
    minX = width / 2
    maxX = minX
  }
  if (minY > maxY) {
    minY = height / 2
    maxY = minY
  }

  const startX = clamp(originX, minX, maxX)
  const startY = clamp(originY, minY, maxY)
  const deltaX = targetX - startX
  const deltaY = targetY - startY

  // Largest fraction of the way to the target that still lies inside the inner rectangle.
  let fraction = 1
  if (deltaX > 0) fraction = Math.min(fraction, (maxX - startX) / deltaX)
  else if (deltaX < 0) fraction = Math.min(fraction, (minX - startX) / deltaX)
  if (deltaY > 0) fraction = Math.min(fraction, (maxY - startY) / deltaY)
  else if (deltaY < 0) fraction = Math.min(fraction, (minY - startY) / deltaY)

  const angle = Math.atan2(deltaY, deltaX)
  out.x = startX + deltaX * fraction
  out.y = startY + deltaY * fraction
  out.angle = angle
  out.iconX = out.x - Math.cos(angle) * HEAL_ARROW_ICON_GAP_PX
  out.iconY = out.y - Math.sin(angle) * HEAL_ARROW_ICON_GAP_PX
  return true
}
