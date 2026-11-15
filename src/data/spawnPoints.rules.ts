import type { Rng } from "@/data/rng"
import type { ViewRect } from "@/data/eventShapes.rules"

// Feature 034 (research R5; contract C2): where an enemy may start. Pure rules (Principle IX): the
// edge spawn point of the stage director's regular stream, mini-boss and DEV spawns, and the clamp
// every spawn kind shares. Nothing here allocates; the result is written into a caller-owned point.

/** Enemies start at least this far inside the world border. */
export const SPAWN_WORLD_PAD_PX = 48
/** How far outside the camera view the edge spawn line lies. */
export const SPAWN_VIEW_MARGIN_PX = 60
/** An edge spawn point is pushed at least this far from the hero. */
export const MIN_SPAWN_DIST_PX = 220

const EDGE_COUNT = 4

/** `value` moved into `[minCoordinate, maxCoordinate]`. */
export const clampToSpawnArea = (
  value: number,
  minCoordinate: number,
  maxCoordinate: number
): number => Math.min(Math.max(value, minCoordinate), maxCoordinate)

/**
 * A point just outside `view` (grown by SPAWN_VIEW_MARGIN_PX) on a random edge, kept inside
 * `[minCoordinate, maxCoordinate]` and at least MIN_SPAWN_DIST_PX from the hero. Draws 2 values:
 * the edge, then the position along it. Order: clamp, push away from the hero, clamp again, so a
 * point that is already inside the area after today's push is unchanged and one the push sent out
 * ends on the margin.
 */
export const edgeSpawnPoint = (
  view: ViewRect,
  rng: Rng,
  heroX: number,
  heroY: number,
  minCoordinate: number,
  maxCoordinate: number,
  out: { x: number; y: number }
): void => {
  const left = view.left - SPAWN_VIEW_MARGIN_PX
  const right = view.right + SPAWN_VIEW_MARGIN_PX
  const top = view.top - SPAWN_VIEW_MARGIN_PX
  const bottom = view.bottom + SPAWN_VIEW_MARGIN_PX

  const edge = Math.floor(rng() * EDGE_COUNT)
  let x: number
  let y: number
  switch (edge) {
    case 0:
      x = left + rng() * (right - left)
      y = top
      break
    case 1:
      x = right
      y = top + rng() * (bottom - top)
      break
    case 2:
      x = left + rng() * (right - left)
      y = bottom
      break
    default:
      x = left
      y = top + rng() * (bottom - top)
  }

  x = clampToSpawnArea(x, minCoordinate, maxCoordinate)
  y = clampToSpawnArea(y, minCoordinate, maxCoordinate)

  const offsetX = x - heroX
  const offsetY = y - heroY
  const distSq = offsetX * offsetX + offsetY * offsetY
  if (distSq < MIN_SPAWN_DIST_PX * MIN_SPAWN_DIST_PX) {
    const length = Math.max(1, Math.sqrt(distSq))
    x = heroX + (offsetX / length) * MIN_SPAWN_DIST_PX
    y = heroY + (offsetY / length) * MIN_SPAWN_DIST_PX
    x = clampToSpawnArea(x, minCoordinate, maxCoordinate)
    y = clampToSpawnArea(y, minCoordinate, maxCoordinate)
  }
  out.x = x
  out.y = y
}
