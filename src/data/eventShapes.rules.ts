import type { Rng } from "@/data/rng"
import type { ViewRect } from "@/data/visibleView.rules"
import {
  MIN_SPAWN_DIST_PX,
  SPAWN_OUTER_MARGIN_PX,
  clampToSpawnArea,
  standInView,
} from "@/data/spawnPoints.rules"

// Feature 015 T022 (research R4 "Shapes"; FR-018..FR-020): where the enemies of a timeline event
// appear. Pure rules (Principle IX): each function writes into caller-allocated buffers, draws a
// fixed number of rng values per event (whatever the count) and allocates nothing.
// Feature 043 T011 (research R8; contracts/rules.md "Spawns", "Spawn details"; FR-022, FR-023):
// every point starts inside the view grown by SPAWN_OUTER_MARGIN_PX and at least
// MIN_SPAWN_DIST_PX from the hero: the ring is an oval following the view, a rush too long for one
// line is packed in rows, and the swarm sits 20 px outside the edge, slid clear of the hero. A
// view with no size stands in as the phone view centred on the hero (standInView).

export const RUSH_SPACING_PX = 40
export const SWARM_RADIUS_PX = 80
/** A rush enemy keeps its heading this long, then chases like the others. */
export const RUSH_CHARGE_MS = 4_000
/** The ring oval lies this far beyond half the view's width and height (replaces RING_RADIUS_PX). */
export const RING_VIEW_MARGIN_PX = 40
/** Spacing along and across the rows of a rush that does not fit one line. */
export const RUSH_PACKED_SPACING_PX = 28
/** The swarm centre is this far outside the edge: the disc spans 60 px in to 100 px out. */
export const SWARM_CENTRE_OUTSIDE_PX = 20

/** How far outside the view edge a one-line rush starts. */
const RUSH_LINE_OUTSIDE_PX = 60
/** Where along the edge a line or cluster can sit: this share of the edge, centred. */
const EDGE_SPREAD = 0.5
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const SIDE_COUNT = 4
/** A swarm centre at least this far from the hero keeps every point MIN_SPAWN_DIST_PX away. */
const SWARM_CLEAR_DIST_PX = MIN_SPAWN_DIST_PX + SWARM_RADIUS_PX

// Scratch for the stand-in view and the guard's output (no allocation per event).
const standInScratch: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
const guardScratch = { x: 0, y: 0 }

/**
 * Writes (x, y) into `out`, pushed out radially to MIN_SPAWN_DIST_PX from the hero when it is
 * closer, then clamped per axis to `[minCoordinate, maxCoordinate]` (the world wins near the
 * border, feature 034).
 */
const guardAndClamp = (
  x: number,
  y: number,
  heroX: number,
  heroY: number,
  minCoordinate: number,
  maxCoordinate: number,
  out: { x: number; y: number }
): void => {
  const offsetX = x - heroX
  const offsetY = y - heroY
  const distSq = offsetX * offsetX + offsetY * offsetY
  let guardedX = x
  let guardedY = y
  if (distSq < MIN_SPAWN_DIST_PX * MIN_SPAWN_DIST_PX) {
    const length = Math.max(1, Math.sqrt(distSq))
    guardedX = heroX + (offsetX / length) * MIN_SPAWN_DIST_PX
    guardedY = heroY + (offsetY / length) * MIN_SPAWN_DIST_PX
  }
  out.x = clampToSpawnArea(guardedX, minCoordinate, maxCoordinate)
  out.y = clampToSpawnArea(guardedY, minCoordinate, maxCoordinate)
}

/**
 * `count` points evenly spaced in angle on an oval around the hero, clamped to the world. The
 * semi-axes are max(MIN_SPAWN_DIST_PX, half the view's width or height + RING_VIEW_MARGIN_PX), so
 * the ring follows the view (an oval on a phone). No rng.
 */
export const ringPositions = (
  count: number,
  heroX: number,
  heroY: number,
  view: ViewRect,
  minCoordinate: number,
  maxCoordinate: number,
  outX: Float32Array,
  outY: Float32Array
): void => {
  const area = standInView(view, heroX, heroY, standInScratch)
  const semiAxisX = Math.max(MIN_SPAWN_DIST_PX, (area.right - area.left) / 2 + RING_VIEW_MARGIN_PX)
  const semiAxisY = Math.max(MIN_SPAWN_DIST_PX, (area.bottom - area.top) / 2 + RING_VIEW_MARGIN_PX)
  const step = (2 * Math.PI) / count
  for (let index = 0; index < count; index++) {
    outX[index] = clampToSpawnArea(
      heroX + Math.cos(index * step) * semiAxisX,
      minCoordinate,
      maxCoordinate
    )
    outY[index] = clampToSpawnArea(
      heroY + Math.sin(index * step) * semiAxisY,
      minCoordinate,
      maxCoordinate
    )
  }
}

/** `centre` moved so a row of `length` centred on it stays within `[spanStart, spanEnd]`. */
const centreInSpan = (centre: number, length: number, spanStart: number, spanEnd: number): number =>
  Math.min(Math.max(centre, spanStart + length / 2), spanEnd - length / 2)

/**
 * A rush from one side of the view. When `count` fits one line RUSH_SPACING_PX apart along the
 * grown edge, it is a line RUSH_LINE_OUTSIDE_PX outside the edge; otherwise rows of
 * floor(span / RUSH_PACKED_SPACING_PX) + 1, the first SPAWN_OUTER_MARGIN_PX beyond the edge and
 * each next one RUSH_PACKED_SPACING_PX nearer the hero. Every row is centred on the line centre
 * (the drawn shift), kept inside the grown span. A point nearer the hero than MIN_SPAWN_DIST_PX is
 * pushed out to it; each point is clamped to `[minCoordinate, maxCoordinate]` per axis (feature
 * 034). `heading` gets the unit vector from the middle of the formation, clamped the same way, to
 * the hero. Draws 2 values: the side and the shift along it.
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
  const area = standInView(view, heroX, heroY, standInScratch)
  const side = Math.floor(rng() * SIDE_COUNT)
  const shift = rng() - 0.5
  const horizontal = side === 0 || side === 2
  const edgeLength = horizontal ? area.right - area.left : area.bottom - area.top
  const edgeStart = horizontal ? area.left : area.top
  const middleAlong = edgeStart + edgeLength / 2 + shift * edgeLength * EDGE_SPREAD
  const edge =
    side === 0 ? area.top : side === 1 ? area.right : side === 2 ? area.bottom : area.left
  // +1 when "beyond the edge" is towards larger coordinates (right, bottom), else -1.
  const outward = side === 1 || side === 2 ? 1 : -1
  const spanStart = edgeStart - SPAWN_OUTER_MARGIN_PX
  const spanEnd = edgeStart + edgeLength + SPAWN_OUTER_MARGIN_PX
  const span = spanEnd - spanStart

  const oneLine = (count - 1) * RUSH_SPACING_PX <= span
  const spacing = oneLine ? RUSH_SPACING_PX : RUSH_PACKED_SPACING_PX
  const perRow = oneLine ? count : Math.floor(span / RUSH_PACKED_SPACING_PX) + 1
  const firstRowBeyond = oneLine ? RUSH_LINE_OUTSIDE_PX : SPAWN_OUTER_MARGIN_PX
  const rowCount = Math.ceil(count / perRow)

  let index = 0
  for (let row = 0; row < rowCount; row++) {
    const inRow = Math.min(perRow, count - index)
    const rowLength = (inRow - 1) * spacing
    const rowCentre = centreInSpan(middleAlong, rowLength, spanStart, spanEnd)
    const firstAlong = rowCentre - ((inRow - 1) / 2) * spacing
    const fixed = edge + outward * (firstRowBeyond - row * RUSH_PACKED_SPACING_PX)
    for (let slot = 0; slot < inRow; slot++) {
      const along = firstAlong + slot * spacing
      guardAndClamp(
        horizontal ? along : fixed,
        horizontal ? fixed : along,
        heroX,
        heroY,
        minCoordinate,
        maxCoordinate,
        guardScratch
      )
      outX[index] = guardScratch.x
      outY[index] = guardScratch.y
      index += 1
    }
  }

  // The middle of the formation: the first row's centre along, half way between the first and
  // the last row across (the line itself for one line).
  const middleRowAlong = centreInSpan(middleAlong, (perRow - 1) * spacing, spanStart, spanEnd)
  const middleBeyond = firstRowBeyond - ((rowCount - 1) / 2) * RUSH_PACKED_SPACING_PX
  const middleFixed = edge + outward * middleBeyond
  const middleX = clampToSpawnArea(
    horizontal ? middleRowAlong : middleFixed,
    minCoordinate,
    maxCoordinate
  )
  const middleY = clampToSpawnArea(
    horizontal ? middleFixed : middleRowAlong,
    minCoordinate,
    maxCoordinate
  )
  const towardsX = heroX - middleX
  const towardsY = heroY - middleY
  const length = Math.hypot(towardsX, towardsY)
  heading.x = length > 0 ? towardsX / length : 0
  heading.y = length > 0 ? towardsY / length : 1
}

/**
 * `count` points in a disc of SWARM_RADIUS_PX whose centre lies SWARM_CENTRE_OUTSIDE_PX outside one
 * view edge (a sunflower pattern, so the spread needs no draw per point). A centre nearer the hero
 * than MIN_SPAWN_DIST_PX + SWARM_RADIUS_PX slides along the edge, away from the hero's projection
 * on it, until it is that far, kept within the grown span less the radius. A point still nearer
 * the hero than MIN_SPAWN_DIST_PX is pushed out to it; each point is clamped to
 * `[minCoordinate, maxCoordinate]` per axis (feature 034). Draws 3 values: the side, the shift
 * along it and the pattern's rotation.
 */
export const swarmPositions = (
  count: number,
  view: ViewRect,
  rng: Rng,
  heroX: number,
  heroY: number,
  outX: Float32Array,
  outY: Float32Array,
  minCoordinate: number,
  maxCoordinate: number
): void => {
  const area = standInView(view, heroX, heroY, standInScratch)
  const side = Math.floor(rng() * SIDE_COUNT)
  const shift = rng() - 0.5
  const rotation = rng() * 2 * Math.PI
  const horizontal = side === 0 || side === 2
  const edgeLength = horizontal ? area.right - area.left : area.bottom - area.top
  const edgeStart = horizontal ? area.left : area.top
  let along = edgeStart + edgeLength / 2 + shift * edgeLength * EDGE_SPREAD
  const edge =
    side === 0 ? area.top : side === 1 ? area.right : side === 2 ? area.bottom : area.left
  const outward = side === 1 || side === 2 ? 1 : -1
  const fixed = edge + outward * SWARM_CENTRE_OUTSIDE_PX

  const heroAlong = horizontal ? heroX : heroY
  const heroAcross = horizontal ? heroY : heroX
  const across = fixed - heroAcross
  const alongOffset = along - heroAlong
  if (alongOffset * alongOffset + across * across < SWARM_CLEAR_DIST_PX * SWARM_CLEAR_DIST_PX) {
    const needed = Math.sqrt(SWARM_CLEAR_DIST_PX * SWARM_CLEAR_DIST_PX - across * across)
    along = heroAlong + (alongOffset < 0 ? -needed : needed)
  }
  along = Math.min(
    Math.max(along, edgeStart - SPAWN_OUTER_MARGIN_PX + SWARM_RADIUS_PX),
    edgeStart + edgeLength + SPAWN_OUTER_MARGIN_PX - SWARM_RADIUS_PX
  )

  const centreX = horizontal ? along : fixed
  const centreY = horizontal ? fixed : along
  for (let index = 0; index < count; index++) {
    const radius = SWARM_RADIUS_PX * Math.sqrt((index + 0.5) / count)
    const angle = rotation + index * GOLDEN_ANGLE
    guardAndClamp(
      centreX + Math.cos(angle) * radius,
      centreY + Math.sin(angle) * radius,
      heroX,
      heroY,
      minCoordinate,
      maxCoordinate,
      guardScratch
    )
    outX[index] = guardScratch.x
    outY[index] = guardScratch.y
  }
}
