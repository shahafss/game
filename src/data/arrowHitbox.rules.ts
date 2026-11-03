// Feature 019 T006 (research R4; spec FR-010a): the narrow phase of an arrow hit. Arcade bodies
// cannot rotate, so an arrow's body is a circle that encloses the drawn arrow (broad phase) and
// this rule decides whether the oriented rectangle of the drawn arrow really touches the enemy's
// circle. No imports and no allocation: the contact point is written into a caller-owned object.

interface Point {
  x: number
  y: number
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

/**
 * True when the arrow (an oriented rectangle centred on (arrowX, arrowY), along the unit direction
 * (dirX, dirY), `halfLength` along it and `halfWidth` across it) overlaps the circle. On a hit,
 * `contact` is set to the point of the rectangle closest to the circle centre (the arrow's tip for
 * a head-on touch, the circle centre itself when it lies inside the rectangle). On a miss,
 * `contact` is left alone.
 */
export const arrowTouchesCircle = (
  arrowX: number,
  arrowY: number,
  dirX: number,
  dirY: number,
  halfLength: number,
  halfWidth: number,
  circleX: number,
  circleY: number,
  radius: number,
  contact: Point
): boolean => {
  const offsetX = circleX - arrowX
  const offsetY = circleY - arrowY
  const along = offsetX * dirX + offsetY * dirY
  const across = -offsetX * dirY + offsetY * dirX
  const clampedAlong = clamp(along, -halfLength, halfLength)
  const clampedAcross = clamp(across, -halfWidth, halfWidth)
  const gapAlong = along - clampedAlong
  const gapAcross = across - clampedAcross
  if (gapAlong * gapAlong + gapAcross * gapAcross > radius * radius) return false
  contact.x = arrowX + clampedAlong * dirX - clampedAcross * dirY
  contact.y = arrowY + clampedAlong * dirY + clampedAcross * dirX
  return true
}
