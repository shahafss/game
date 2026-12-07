import { standInView } from "@/data/spawnPoints.rules"
import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"

// Feature 015 T006 (research R5; FR-011): the boss arena as pure geometry. Every function writes
// into a caller-owned `out` object, so the frame loop allocates nothing.
// Feature 043 T012 (research R8; contracts/rules.md "Boss"; FR-024): the boss starts inside the
// visible view.

/** Radius of the arena wall: about one portrait screen height at the current zoom. */
export const ARENA_RADIUS_PX = 400
/** The boss starts at least this far inside the visible view's edge. */
export const BOSS_VIEW_INSET_PX = 48

/** Where the boss stands, as a share of the radius, measured from the hero towards the arena centre. */
const BOSS_DISTANCE_SHARE = 0.7
/** A boss start candidate must lie at most radius minus this from the arena centre. */
const BOSS_ARENA_MARGIN_PX = 60
/** The candidate directions after today's one: up, down, left (x, y pairs). */
const FALLBACK_DIRECTIONS = [0, -1, 0, 1, -1, 0] as const

// Scratch views (no allocation per boss start).
const standInScratch: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
const insetScratch: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }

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

/** Whether (x, y) is a usable boss start: inside `view` and within the arena's inner circle. */
const bossCandidateFits = (
  x: number,
  y: number,
  view: ViewRect,
  cx: number,
  cy: number,
  maxFromCentre: number
): boolean => isInView(x, y, view) && Math.hypot(x - cx, y - cy) <= maxFromCentre

/**
 * Where the boss appears: 0.7 x radius from the hero, inside the visible `view` shrunk by
 * BOSS_VIEW_INSET_PX (a view with no size stands in as the phone view centred on the hero). The
 * first of these directions whose point lies in the shrunk view and within radius - 60 of the arena
 * centre wins: today's (towards the arena centre, or right when the hero stands on it), up, down,
 * left. If none fits, today's point is clamped into the shrunk view; if the shrunk view is empty
 * or inverted, today's point is kept. The result depends on nothing but the arguments.
 */
export const bossSpawnPoint = (
  heroX: number,
  heroY: number,
  cx: number,
  cy: number,
  radius: number,
  view: ViewRect,
  out: Point
): void => {
  const towardsCentreX = cx - heroX
  const towardsCentreY = cy - heroY
  const length = Math.hypot(towardsCentreX, towardsCentreY)
  const directionX = length > 0 ? towardsCentreX / length : 1
  const directionY = length > 0 ? towardsCentreY / length : 0
  const distance = radius * BOSS_DISTANCE_SHARE
  const todayX = heroX + directionX * distance
  const todayY = heroY + directionY * distance
  out.x = todayX
  out.y = todayY

  const visible = standInView(view, heroX, heroY, standInScratch)
  insetScratch.left = visible.left + BOSS_VIEW_INSET_PX
  insetScratch.top = visible.top + BOSS_VIEW_INSET_PX
  insetScratch.right = visible.right - BOSS_VIEW_INSET_PX
  insetScratch.bottom = visible.bottom - BOSS_VIEW_INSET_PX
  if (insetScratch.right <= insetScratch.left || insetScratch.bottom <= insetScratch.top) return

  const maxFromCentre = radius - BOSS_ARENA_MARGIN_PX
  if (bossCandidateFits(todayX, todayY, insetScratch, cx, cy, maxFromCentre)) return
  for (let index = 0; index < FALLBACK_DIRECTIONS.length; index += 2) {
    const candidateX = heroX + FALLBACK_DIRECTIONS[index] * distance
    const candidateY = heroY + FALLBACK_DIRECTIONS[index + 1] * distance
    if (bossCandidateFits(candidateX, candidateY, insetScratch, cx, cy, maxFromCentre)) {
      out.x = candidateX
      out.y = candidateY
      return
    }
  }
  out.x = clamp(todayX, insetScratch.left, insetScratch.right)
  out.y = clamp(todayY, insetScratch.top, insetScratch.bottom)
}
