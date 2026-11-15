import type { Rng } from "@/data/rng"
import { clampToSpawnArea } from "@/data/spawnPoints.rules"

// Feature 015 T022 (research R4 "Shapes"; FR-018..FR-020): where the enemies of a timeline event
// appear. Pure rules (Principle IX): each function writes into caller-allocated buffers, draws a
// fixed number of rng values per event (whatever the count) and allocates nothing.

export const RING_RADIUS_PX = 360
export const RUSH_SPACING_PX = 40
export const SWARM_RADIUS_PX = 80
/** A rush enemy keeps its heading this long, then chases like the others. */
export const RUSH_CHARGE_MS = 4_000

/** How far outside the view edge a rush line or a swarm cluster starts. */
const OUTSIDE_MARGIN_PX = 60
/** The swarm centre is this far outside the edge, so the whole cluster is outside the view. */
const SWARM_CENTRE_OUTSIDE_PX = SWARM_RADIUS_PX + 20
/** Where along the edge a line or cluster can sit: this share of the edge, centred. */
const EDGE_SPREAD = 0.5
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const SIDE_COUNT = 4

export interface ViewRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** `count` points evenly spaced on a circle around the hero, clamped to the world. No rng. */
export const ringPositions = (
  count: number,
  heroX: number,
  heroY: number,
  worldMin: number,
  worldMax: number,
  outX: Float32Array,
  outY: Float32Array
): void => {
  const step = (2 * Math.PI) / count
  for (let index = 0; index < count; index++) {
    outX[index] = clampToSpawnArea(
      heroX + Math.cos(index * step) * RING_RADIUS_PX,
      worldMin,
      worldMax
    )
    outY[index] = clampToSpawnArea(
      heroY + Math.sin(index * step) * RING_RADIUS_PX,
      worldMin,
      worldMax
    )
  }
}

/**
 * A line of `count` points RUSH_SPACING_PX apart along one side of the view, just outside it.
 * Each point is clamped to `[minCoordinate, maxCoordinate]` per axis (feature 034). `heading` gets
 * the unit vector from the middle of the line, clamped the same way, to the hero. Draws 2 values:
 * the side and the shift along it.
 */
export const rushPositions = (
  count: number,
  heroX: number,
  heroY: number,
  view: ViewRect,
  rng: Rng,
  outX: Float32Array,
  outY: Float32Array,
  heading: { x: number; y: number },
  minCoordinate: number,
  maxCoordinate: number
): void => {
  const side = Math.floor(rng() * SIDE_COUNT)
  const shift = rng() - 0.5
  const horizontal = side === 0 || side === 2
  const edgeLength = horizontal ? view.right - view.left : view.bottom - view.top
  const edgeStart = horizontal ? view.left : view.top
  const middleAlong = edgeStart + edgeLength / 2 + shift * edgeLength * EDGE_SPREAD
  const fixed =
    side === 0
      ? view.top - OUTSIDE_MARGIN_PX
      : side === 1
        ? view.right + OUTSIDE_MARGIN_PX
        : side === 2
          ? view.bottom + OUTSIDE_MARGIN_PX
          : view.left - OUTSIDE_MARGIN_PX
  const firstAlong = middleAlong - ((count - 1) / 2) * RUSH_SPACING_PX
  for (let index = 0; index < count; index++) {
    const along = firstAlong + index * RUSH_SPACING_PX
    outX[index] = clampToSpawnArea(horizontal ? along : fixed, minCoordinate, maxCoordinate)
    outY[index] = clampToSpawnArea(horizontal ? fixed : along, minCoordinate, maxCoordinate)
  }
  const middleX = clampToSpawnArea(horizontal ? middleAlong : fixed, minCoordinate, maxCoordinate)
  const middleY = clampToSpawnArea(horizontal ? fixed : middleAlong, minCoordinate, maxCoordinate)
  const towardsX = heroX - middleX
  const towardsY = heroY - middleY
  const length = Math.hypot(towardsX, towardsY)
  heading.x = length > 0 ? towardsX / length : 0
  heading.y = length > 0 ? towardsY / length : 1
}

/**
 * `count` points in a disc of SWARM_RADIUS_PX whose centre lies outside one view edge (a sunflower
 * pattern, so the spread needs no draw per point). Each point is clamped to
 * `[minCoordinate, maxCoordinate]` per axis (feature 034). Draws 3 values: the side, the shift
 * along it and the pattern's rotation.
 */
export const swarmPositions = (
  count: number,
  view: ViewRect,
  rng: Rng,
  outX: Float32Array,
  outY: Float32Array,
  minCoordinate: number,
  maxCoordinate: number
): void => {
  const side = Math.floor(rng() * SIDE_COUNT)
  const shift = rng() - 0.5
  const rotation = rng() * 2 * Math.PI
  const horizontal = side === 0 || side === 2
  const edgeLength = horizontal ? view.right - view.left : view.bottom - view.top
  const edgeStart = horizontal ? view.left : view.top
  const along = edgeStart + edgeLength / 2 + shift * edgeLength * EDGE_SPREAD
  const fixed =
    side === 0
      ? view.top - SWARM_CENTRE_OUTSIDE_PX
      : side === 1
        ? view.right + SWARM_CENTRE_OUTSIDE_PX
        : side === 2
          ? view.bottom + SWARM_CENTRE_OUTSIDE_PX
          : view.left - SWARM_CENTRE_OUTSIDE_PX
  const centreX = horizontal ? along : fixed
  const centreY = horizontal ? fixed : along
  for (let index = 0; index < count; index++) {
    const radius = SWARM_RADIUS_PX * Math.sqrt((index + 0.5) / count)
    const angle = rotation + index * GOLDEN_ANGLE
    outX[index] = clampToSpawnArea(centreX + Math.cos(angle) * radius, minCoordinate, maxCoordinate)
    outY[index] = clampToSpawnArea(centreY + Math.sin(angle) * radius, minCoordinate, maxCoordinate)
  }
}
