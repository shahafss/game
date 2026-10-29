// Feature 015 T006 (research R5; FR-011): the boss arena as pure geometry. Every function writes
// into a caller-owned `out` object, so the frame loop allocates nothing.

/** Radius of the arena wall: about one portrait screen height at the current zoom. */
export const ARENA_RADIUS_PX = 400

/** Where the boss stands, as a share of the radius, measured from the hero towards the arena centre. */
const BOSS_DISTANCE_SHARE = 0.7

interface Point {
  x: number
  y: number
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

/**
 * The arena centre for a boss that starts while the hero stands at (heroX, heroY): the hero's
 * position, moved inward so the whole circle fits in [worldMin, worldMax].
 */
export const arenaCentre = (
  heroX: number,
  heroY: number,
  worldMin: number,
  worldMax: number,
  radius: number,
  out: Point
): void => {
  out.x = clamp(heroX, worldMin + radius, worldMax - radius)
  out.y = clamp(heroY, worldMin + radius, worldMax - radius)
}

/**
 * Writes the point of the circle (centre cx, cy, radius maxDist) nearest to (x, y) into `out`, or
 * (x, y) itself when it is inside. Returns true when the point was moved.
 */
export const clampToCircle = (
  x: number,
  y: number,
  cx: number,
  cy: number,
  maxDist: number,
  out: Point
): boolean => {
  const offsetX = x - cx
  const offsetY = y - cy
  const distance = Math.hypot(offsetX, offsetY)
  if (distance <= maxDist) {
    out.x = x
    out.y = y
    return false
  }
  const scale = maxDist / distance
  out.x = cx + offsetX * scale
  out.y = cy + offsetY * scale
  return true
}

/**
 * Where the boss appears: 0.7 x radius from the hero, on the side of the arena centre away from
 * the hero. When the hero stands exactly on the centre it is placed to the right, so the result
 * never depends on anything but the arguments.
 */
export const bossSpawnPoint = (
  heroX: number,
  heroY: number,
  cx: number,
  cy: number,
  radius: number,
  out: Point
): void => {
  const towardsCentreX = cx - heroX
  const towardsCentreY = cy - heroY
  const length = Math.hypot(towardsCentreX, towardsCentreY)
  const directionX = length > 0 ? towardsCentreX / length : 1
  const directionY = length > 0 ? towardsCentreY / length : 0
  out.x = heroX + directionX * radius * BOSS_DISTANCE_SHARE
  out.y = heroY + directionY * radius * BOSS_DISTANCE_SHARE
}
