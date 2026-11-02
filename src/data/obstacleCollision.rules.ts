import { obstacleShapeCentre } from "@/data/obstacleLayout.rules"
import type { ObstaclePlacement } from "@/data/obstacleLayout.rules"
import {
  DROP_CLEARANCE_PX,
  OBSTACLE_GRID_CELL_PX,
  OBSTACLE_MIN_HALF_THICKNESS_PX,
  OBSTACLE_QUERY_MARGIN_PX,
} from "@/data/stageLooks.config"
import { WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"
import type { ObstaclePiece } from "@/types/stageLooks"

// Feature 021 (contracts/obstacle-rules.md "obstacleCollision.rules.ts"; research R1, R3, R4): the
// pure collision rules of the obstacle field. An obstacle is a rounded rectangle; actors and
// projectiles are circles. A static grid keeps a query near no obstacle to one cell read (FR-022).
// No Phaser, Vue or DOM (Principles I and IX). Every query is allocation-free: results go into the
// caller's `out` object, and the working values are numbers.

/** A point the queries write their result into. */
export interface ObstacleOut {
  x: number
  y: number
}

/** The obstacles of a stage as typed arrays plus a static lookup grid (data-model.md). */
export interface ObstacleField {
  count: number
  /** Shape centre, world px. */
  centreX: Float32Array
  centreY: Float32Array
  /** Half sizes of the inner rectangle: the shape's half sizes minus its corner radius. */
  innerHalfWidth: Float32Array
  innerHalfHeight: Float32Array
  cornerRadius: Float32Array
  /** 1 = blocks; 0 = faded out in a closed arena. */
  active: Uint8Array
  /** Grid columns (and rows): the field cut into `OBSTACLE_GRID_CELL_PX` cells. */
  gridColumns: number
  /** Compressed lists: the obstacles of cell `c` are `cellItems[cellStart[c]..cellStart[c + 1]]`. */
  cellStart: Int32Array
  cellItems: Int16Array
  /** Once-per-query dedupe for the segment walk. */
  stamp: Uint32Array
  stampValue: number
}

/** A circle has to overlap a shape by more than this to be pushed out (float noise guard). */
const PUSH_EPSILON_PX = 0.001
/** `isInsideObstacle` and the segment test shrink the shape by this much, so a resting actor is not "inside". */
const SURFACE_EPSILON_PX = 0.01
const NO_HIT = 2
const MAX_PUSH_PASSES = 2
const MAX_STAMP = 0xfffffffe
const TINY_SQUARED = 1e-12

const gridColumnsFor = (): number => Math.ceil(WORLD_SIZE_PX / OBSTACLE_GRID_CELL_PX)

const clampCell = (cell: number, columns: number): number =>
  cell < 0 ? 0 : cell >= columns ? columns - 1 : cell

/**
 * Builds the field of a layout once per stage. Every array is allocated here; each obstacle is
 * listed in every grid cell its bounds, grown by `OBSTACLE_QUERY_MARGIN_PX`, touch. All start active.
 */
export const createObstacleField = (
  layout: readonly ObstaclePlacement[],
  pieces: readonly ObstaclePiece[]
): ObstacleField => {
  const count = layout.length
  const columns = gridColumnsFor()
  const cellTotal = columns * columns
  const centreX = new Float32Array(count)
  const centreY = new Float32Array(count)
  const innerHalfWidth = new Float32Array(count)
  const innerHalfHeight = new Float32Array(count)
  const cornerRadius = new Float32Array(count)
  const active = new Uint8Array(count).fill(1)
  const centre = { x: 0, y: 0 }

  // First pass: the shapes and, per obstacle, the cell range it touches.
  const firstColumn = new Int32Array(count)
  const lastColumn = new Int32Array(count)
  const firstRow = new Int32Array(count)
  const lastRow = new Int32Array(count)
  const cellCounts = new Int32Array(cellTotal + 1)
  for (let index = 0; index < count; index++) {
    const placement = layout[index]
    const piece = pieces[placement.pieceIndex]
    const { halfWidth, halfHeight } = piece.shape
    obstacleShapeCentre(placement, piece, centre)
    centreX[index] = centre.x
    centreY[index] = centre.y
    innerHalfWidth[index] = halfWidth - piece.shape.cornerRadius
    innerHalfHeight[index] = halfHeight - piece.shape.cornerRadius
    cornerRadius[index] = piece.shape.cornerRadius

    const margin = OBSTACLE_QUERY_MARGIN_PX
    firstColumn[index] = clampCell(
      Math.floor((centre.x - halfWidth - margin - WORLD_MIN_PX) / OBSTACLE_GRID_CELL_PX),
      columns
    )
    lastColumn[index] = clampCell(
      Math.floor((centre.x + halfWidth + margin - WORLD_MIN_PX) / OBSTACLE_GRID_CELL_PX),
      columns
    )
    firstRow[index] = clampCell(
      Math.floor((centre.y - halfHeight - margin - WORLD_MIN_PX) / OBSTACLE_GRID_CELL_PX),
      columns
    )
    lastRow[index] = clampCell(
      Math.floor((centre.y + halfHeight + margin - WORLD_MIN_PX) / OBSTACLE_GRID_CELL_PX),
      columns
    )
    for (let row = firstRow[index]; row <= lastRow[index]; row++) {
      for (let column = firstColumn[index]; column <= lastColumn[index]; column++) {
        cellCounts[row * columns + column + 1]++
      }
    }
  }

  // Prefix sums give the list starts; a second pass fills the lists.
  const cellStart = new Int32Array(cellTotal + 1)
  for (let cell = 0; cell < cellTotal; cell++) {
    cellStart[cell + 1] = cellStart[cell] + cellCounts[cell + 1]
  }
  const cellItems = new Int16Array(cellStart[cellTotal])
  const fillAt = cellStart.slice(0, cellTotal)
  for (let index = 0; index < count; index++) {
    for (let row = firstRow[index]; row <= lastRow[index]; row++) {
      for (let column = firstColumn[index]; column <= lastColumn[index]; column++) {
        const cell = row * columns + column
        cellItems[fillAt[cell]++] = index
      }
    }
  }

  return {
    count,
    centreX,
    centreY,
    innerHalfWidth,
    innerHalfHeight,
    cornerRadius,
    active,
    gridColumns: columns,
    cellStart,
    cellItems,
    stamp: new Uint32Array(count),
    stampValue: 0,
  }
}

/** The grid cell of a point, or -1 outside the field. */
const cellOf = (field: ObstacleField, x: number, y: number): number => {
  const column = Math.floor((x - WORLD_MIN_PX) / OBSTACLE_GRID_CELL_PX)
  const row = Math.floor((y - WORLD_MIN_PX) / OBSTACLE_GRID_CELL_PX)
  if (column < 0 || row < 0 || column >= field.gridColumns || row >= field.gridColumns) return -1
  return row * field.gridColumns + column
}

/**
 * Moves the circle `(x, y, radius)` out of every active obstacle it overlaps, along the shape's
 * normal to exactly `cornerRadius + radius` from the inner rectangle (a centre inside the inner
 * rectangle leaves through the nearest side). Reads only the cell of the point (a point outside the
 * field reads nothing); repeats once when it moved. `radius` must be at most
 * `OBSTACLE_QUERY_MARGIN_PX`. `out` receives the result (the input when nothing moved); returns
 * true when the circle moved.
 */
export const pushOutOfObstacles = (
  field: ObstacleField,
  x: number,
  y: number,
  radius: number,
  out: ObstacleOut
): boolean => {
  let pointX = x
  let pointY = y
  let hasMoved = false
  const { centreX, centreY, innerHalfWidth, innerHalfHeight, cornerRadius, active } = field

  for (let pass = 0; pass < MAX_PUSH_PASSES; pass++) {
    const cell = cellOf(field, pointX, pointY)
    if (cell < 0) break
    let movedThisPass = false
    const slotEnd = field.cellStart[cell + 1]
    for (let slot = field.cellStart[cell]; slot < slotEnd; slot++) {
      const index = field.cellItems[slot]
      if (active[index] === 0) continue

      const left = centreX[index] - innerHalfWidth[index]
      const right = centreX[index] + innerHalfWidth[index]
      const top = centreY[index] - innerHalfHeight[index]
      const bottom = centreY[index] + innerHalfHeight[index]
      const closestX = pointX < left ? left : pointX > right ? right : pointX
      const closestY = pointY < top ? top : pointY > bottom ? bottom : pointY
      const deltaX = pointX - closestX
      const deltaY = pointY - closestY
      const reach = cornerRadius[index] + radius
      const squaredDistance = deltaX * deltaX + deltaY * deltaY
      const needed = reach - PUSH_EPSILON_PX
      if (squaredDistance >= needed * needed) continue

      if (squaredDistance > TINY_SQUARED) {
        const scale = reach / Math.sqrt(squaredDistance)
        pointX = closestX + deltaX * scale
        pointY = closestY + deltaY * scale
      } else {
        // The centre is inside the inner rectangle: leave through the nearest side.
        const toLeft = pointX - left
        const toRight = right - pointX
        const toTop = pointY - top
        const toBottom = bottom - pointY
        const nearest = Math.min(toLeft, toRight, toTop, toBottom)
        if (nearest === toLeft) pointX = left - reach
        else if (nearest === toRight) pointX = right + reach
        else if (nearest === toTop) pointY = top - reach
        else pointY = bottom + reach
      }
      movedThisPass = true
    }
    if (!movedThisPass) break
    hasMoved = true
  }

  out.x = pointX
  out.y = pointY
  return hasMoved
}

/** True when the circle overlaps an active obstacle by more than `SURFACE_EPSILON_PX`. */
export const isInsideObstacle = (
  field: ObstacleField,
  x: number,
  y: number,
  radius: number
): boolean => {
  const cell = cellOf(field, x, y)
  if (cell < 0) return false
  const { centreX, centreY, innerHalfWidth, innerHalfHeight, cornerRadius, active } = field
  const slotEnd = field.cellStart[cell + 1]
  for (let slot = field.cellStart[cell]; slot < slotEnd; slot++) {
    const index = field.cellItems[slot]
    if (active[index] === 0) continue
    const left = centreX[index] - innerHalfWidth[index]
    const right = centreX[index] + innerHalfWidth[index]
    const top = centreY[index] - innerHalfHeight[index]
    const bottom = centreY[index] + innerHalfHeight[index]
    const deltaX = x - (x < left ? left : x > right ? right : x)
    const deltaY = y - (y < top ? top : y > bottom ? bottom : y)
    const reach = cornerRadius[index] + radius - SURFACE_EPSILON_PX
    if (deltaX * deltaX + deltaY * deltaY < reach * reach) return true
  }
  return false
}

/** Where a moving point first enters a box, as a segment parameter in [0, 1], or `NO_HIT`. */
const segmentBoxEntry = (
  startX: number,
  startY: number,
  deltaX: number,
  deltaY: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): number => {
  let near = 0
  let far = 1
  if (deltaX === 0) {
    if (startX < minX || startX > maxX) return NO_HIT
  } else {
    const first = (minX - startX) / deltaX
    const second = (maxX - startX) / deltaX
    const enter = first < second ? first : second
    const leave = first < second ? second : first
    if (enter > near) near = enter
    if (leave < far) far = leave
    if (near > far) return NO_HIT
  }
  if (deltaY === 0) {
    if (startY < minY || startY > maxY) return NO_HIT
  } else {
    const first = (minY - startY) / deltaY
    const second = (maxY - startY) / deltaY
    const enter = first < second ? first : second
    const leave = first < second ? second : first
    if (enter > near) near = enter
    if (leave < far) far = leave
    if (near > far) return NO_HIT
  }
  return near
}

/** Where a moving point first enters a disc, as a segment parameter in [0, 1], or `NO_HIT`. */
const segmentCircleEntry = (
  startX: number,
  startY: number,
  deltaX: number,
  deltaY: number,
  circleX: number,
  circleY: number,
  circleRadius: number
): number => {
  const offsetX = startX - circleX
  const offsetY = startY - circleY
  const constant = offsetX * offsetX + offsetY * offsetY - circleRadius * circleRadius
  if (constant <= 0) return 0
  const squaredLength = deltaX * deltaX + deltaY * deltaY
  const half = offsetX * deltaX + offsetY * deltaY
  const discriminant = half * half - squaredLength * constant
  if (discriminant < 0) return NO_HIT
  const entry = (-half - Math.sqrt(discriminant)) / squaredLength
  return entry < 0 || entry > 1 ? NO_HIT : entry
}

/**
 * The earliest segment parameter at which a moving point meets the obstacle's shape grown by the
 * circle radius (two boxes, one grown on each axis, and the four corner discs), or `NO_HIT`.
 */
const obstacleEntry = (
  field: ObstacleField,
  index: number,
  startX: number,
  startY: number,
  deltaX: number,
  deltaY: number,
  radius: number
): number => {
  const grown = Math.max(0, field.cornerRadius[index] + radius - SURFACE_EPSILON_PX)
  const centreX = field.centreX[index]
  const centreY = field.centreY[index]
  const halfWidth = field.innerHalfWidth[index]
  const halfHeight = field.innerHalfHeight[index]

  let entry = segmentBoxEntry(
    startX,
    startY,
    deltaX,
    deltaY,
    centreX - halfWidth - grown,
    centreY - halfHeight,
    centreX + halfWidth + grown,
    centreY + halfHeight
  )
  const tall = segmentBoxEntry(
    startX,
    startY,
    deltaX,
    deltaY,
    centreX - halfWidth,
    centreY - halfHeight - grown,
    centreX + halfWidth,
    centreY + halfHeight + grown
  )
  if (tall < entry) entry = tall
  for (let corner = 0; corner < 4; corner++) {
    const cornerX = centreX + (corner & 1 ? halfWidth : -halfWidth)
    const cornerY = centreY + (corner & 2 ? halfHeight : -halfHeight)
    const discEntry = segmentCircleEntry(startX, startY, deltaX, deltaY, cornerX, cornerY, grown)
    if (discEntry < entry) entry = discEntry
  }
  return entry
}

/**
 * The first active obstacle a circle of `radius` (0 for a beam) meets moving along the segment
 * `(x0, y0) -> (x1, y1)`. Walks the grid cells the segment crosses (Amanatides-Woo) and tests each
 * obstacle once. A segment that starts inside an obstacle hits at its start. On a hit `out` is the
 * entry point and the result is true; on a miss `out` is left alone.
 */
export const firstObstacleHit = (
  field: ObstacleField,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
  out: ObstacleOut
): boolean => {
  if (field.count === 0) return false
  const deltaX = x1 - x0
  const deltaY = y1 - y0
  if (deltaX === 0 && deltaY === 0) {
    if (!isInsideObstacle(field, x0, y0, radius)) return false
    out.x = x0
    out.y = y0
    return true
  }

  // Clip the segment to the grid.
  const columns = field.gridColumns
  const gridMax = WORLD_MIN_PX + columns * OBSTACLE_GRID_CELL_PX
  let startT = 0
  let endT = 1
  if (deltaX === 0) {
    if (x0 < WORLD_MIN_PX || x0 > gridMax) return false
  } else {
    const first = (WORLD_MIN_PX - x0) / deltaX
    const second = (gridMax - x0) / deltaX
    const enter = first < second ? first : second
    const leave = first < second ? second : first
    if (enter > startT) startT = enter
    if (leave < endT) endT = leave
  }
  if (deltaY === 0) {
    if (y0 < WORLD_MIN_PX || y0 > gridMax) return false
  } else {
    const first = (WORLD_MIN_PX - y0) / deltaY
    const second = (gridMax - y0) / deltaY
    const enter = first < second ? first : second
    const leave = first < second ? second : first
    if (enter > startT) startT = enter
    if (leave < endT) endT = leave
  }
  if (startT > endT) return false

  const clippedX = x0 + deltaX * startT
  const clippedY = y0 + deltaY * startT
  let cellX = clampCell(Math.floor((clippedX - WORLD_MIN_PX) / OBSTACLE_GRID_CELL_PX), columns)
  let cellY = clampCell(Math.floor((clippedY - WORLD_MIN_PX) / OBSTACLE_GRID_CELL_PX), columns)
  const stepX = deltaX > 0 ? 1 : -1
  const stepY = deltaY > 0 ? 1 : -1
  const stepDeltaX = deltaX === 0 ? Infinity : OBSTACLE_GRID_CELL_PX / Math.abs(deltaX)
  const stepDeltaY = deltaY === 0 ? Infinity : OBSTACLE_GRID_CELL_PX / Math.abs(deltaY)
  let nextCrossX =
    deltaX === 0
      ? Infinity
      : startT +
        (WORLD_MIN_PX + (cellX + (stepX > 0 ? 1 : 0)) * OBSTACLE_GRID_CELL_PX - clippedX) / deltaX
  let nextCrossY =
    deltaY === 0
      ? Infinity
      : startT +
        (WORLD_MIN_PX + (cellY + (stepY > 0 ? 1 : 0)) * OBSTACLE_GRID_CELL_PX - clippedY) / deltaY

  if (field.stampValue >= MAX_STAMP) {
    field.stamp.fill(0)
    field.stampValue = 0
  }
  field.stampValue++
  const stampValue = field.stampValue

  let bestEntry = NO_HIT
  for (;;) {
    const cell = cellY * columns + cellX
    const slotEnd = field.cellStart[cell + 1]
    for (let slot = field.cellStart[cell]; slot < slotEnd; slot++) {
      const index = field.cellItems[slot]
      if (field.stamp[index] === stampValue) continue
      field.stamp[index] = stampValue
      if (field.active[index] === 0) continue
      const entry = obstacleEntry(field, index, x0, y0, deltaX, deltaY, radius)
      if (entry < bestEntry) bestEntry = entry
    }
    const cellExit = nextCrossX < nextCrossY ? nextCrossX : nextCrossY
    // Anything unseen lies in later cells, so its entry is after this cell's exit.
    if (bestEntry <= cellExit || cellExit >= endT) break
    if (nextCrossX < nextCrossY) {
      cellX += stepX
      nextCrossX += stepDeltaX
    } else {
      cellY += stepY
      nextCrossY += stepDeltaY
    }
    if (cellX < 0 || cellY < 0 || cellX >= columns || cellY >= columns) break
  }

  if (bestEntry > 1) return false
  out.x = x0 + deltaX * bestEntry
  out.y = y0 + deltaY * bestEntry
  return true
}

/**
 * Resolves one step `from -> to` of a circle (research R4 "No tunnelling"). A step of at most
 * `OBSTACLE_MIN_HALF_THICKNESS_PX` is pushed out of whatever it overlaps (one cell read). A longer
 * step is cut into equal parts of at most that length, each pushed out in turn from where the last
 * one ended: no part can reach the far side of a shape, and an actor pressing in at an angle keeps
 * sliding along the surface at any frame rate (FR-005). `out` receives the position; returns true
 * when it differs from `to`.
 */
export const resolveMove = (
  field: ObstacleField,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  radius: number,
  out: ObstacleOut
): boolean => {
  const stepX = toX - fromX
  const stepY = toY - fromY
  const maxShortStep = OBSTACLE_MIN_HALF_THICKNESS_PX
  const squaredLength = stepX * stepX + stepY * stepY
  if (squaredLength <= maxShortStep * maxShortStep) {
    pushOutOfObstacles(field, toX, toY, radius, out)
  } else {
    const parts = Math.ceil(Math.sqrt(squaredLength) / maxShortStep)
    const partX = stepX / parts
    const partY = stepY / parts
    let pointX = fromX
    let pointY = fromY
    let isDeflected = false
    for (let part = 1; part <= parts; part++) {
      // Until the first push the parts stay on the exact line, so a free step ends exactly at `to`.
      const targetX = isDeflected ? pointX + partX : part === parts ? toX : fromX + partX * part
      const targetY = isDeflected ? pointY + partY : part === parts ? toY : fromY + partY * part
      if (pushOutOfObstacles(field, targetX, targetY, radius, out)) isDeflected = true
      pointX = out.x
      pointY = out.y
    }
  }
  return Math.abs(out.x - toX) > PUSH_EPSILON_PX || Math.abs(out.y - toY) > PUSH_EPSILON_PX
}

/** A drop's landing point: pushed out of every shape to `DROP_CLEARANCE_PX` (research R7). */
export const resolveDropPoint = (
  field: ObstacleField,
  x: number,
  y: number,
  out: ObstacleOut
): boolean => pushOutOfObstacles(field, x, y, DROP_CLEARANCE_PX, out)

/** True when the circle `(cx, cy, radius)` overlaps the obstacle's shape (active or not). */
export const obstacleOverlapsCircle = (
  field: ObstacleField,
  index: number,
  cx: number,
  cy: number,
  radius: number
): boolean => {
  const left = field.centreX[index] - field.innerHalfWidth[index]
  const right = field.centreX[index] + field.innerHalfWidth[index]
  const top = field.centreY[index] - field.innerHalfHeight[index]
  const bottom = field.centreY[index] + field.innerHalfHeight[index]
  const deltaX = cx - (cx < left ? left : cx > right ? right : cx)
  const deltaY = cy - (cy < top ? top : cy > bottom ? bottom : cy)
  const reach = field.cornerRadius[index] + radius
  return deltaX * deltaX + deltaY * deltaY < reach * reach
}

/**
 * Closing an arena (`closed`) deactivates every obstacle that overlaps its circle; opening it
 * reactivates those obstacles. Obstacles outside the circle never change. Returns how many changed.
 */
export const setArenaState = (
  field: ObstacleField,
  closed: boolean,
  cx: number,
  cy: number,
  radius: number
): number => {
  const from = closed ? 1 : 0
  const to = closed ? 0 : 1
  let changed = 0
  for (let index = 0; index < field.count; index++) {
    if (field.active[index] !== from) continue
    if (!obstacleOverlapsCircle(field, index, cx, cy, radius)) continue
    field.active[index] = to
    changed++
  }
  return changed
}

/** The hero sits "straight behind" an obstacle's centre when its offset along the tangent is within this. */
const STEER_SIDE_DEADZONE_PX = 1
/** Below this lost length (px) a step gets no steering: the obstacle took nothing away. */
const STEER_MIN_LOST_PX = 0.01
/** An obstacle counts as touched when the point is within `cornerRadius + radius` plus this. */
const STEER_CONTACT_SLACK_PX = 1
/** A kept side survives the hero being this far (plus the face's half-extent) on the other side. */
const STEER_KEEP_SLACK_PX = 8

/**
 * Feature 021 (research R14; FR-006): steers an enemy that pressed into an obstacle along its edge.
 * `resolved` is what `resolveMove` returned (in contact), `to` the step's wanted end. Finds the
 * nearest active obstacle touched by the resolved point (one cell read) and its contact tangent.
 * The result is `resolveMove(from -> from + tangent * side * |to - from|)`: the full chase step
 * along the edge, the slide dropped, so it is never longer than the step. `side` (-1 or 1) is kept
 * when set, otherwise the side nearer the target (the hero), then the enemy's own offset, then +1;
 * a kept side is re-picked when the hero is clearly on the other side (R14 step 5). `out` receives
 * the point; returns the side used, or 0 when nothing was steered (then `out` is the resolved
 * point). With nothing lost the kept side is returned unchanged. Pure, no allocation.
 */
export const steerAroundObstacles = (
  field: ObstacleField,
  fromX: number,
  fromY: number,
  resolvedX: number,
  resolvedY: number,
  toX: number,
  toY: number,
  radius: number,
  targetX: number,
  targetY: number,
  side: number,
  out: ObstacleOut
): number => {
  out.x = resolvedX
  out.y = resolvedY
  const lostX = toX - resolvedX
  const lostY = toY - resolvedY
  const fullLost = Math.sqrt(lostX * lostX + lostY * lostY)
  // Nothing was taken away: nothing to steer; a kept side stays.
  if (fullLost < STEER_MIN_LOST_PX) return side === 1 || side === -1 ? side : 0
  const cell = cellOf(field, resolvedX, resolvedY)
  if (cell < 0) return 0

  const { centreX, centreY, innerHalfWidth, innerHalfHeight, cornerRadius, active } = field
  let nearest = -1
  let nearestSquared = Infinity
  let normalX = 0
  let normalY = 0
  const slotEnd = field.cellStart[cell + 1]
  for (let slot = field.cellStart[cell]; slot < slotEnd; slot++) {
    const index = field.cellItems[slot]
    if (active[index] === 0) continue
    const left = centreX[index] - innerHalfWidth[index]
    const right = centreX[index] + innerHalfWidth[index]
    const top = centreY[index] - innerHalfHeight[index]
    const bottom = centreY[index] + innerHalfHeight[index]
    const deltaX = resolvedX - (resolvedX < left ? left : resolvedX > right ? right : resolvedX)
    const deltaY = resolvedY - (resolvedY < top ? top : resolvedY > bottom ? bottom : resolvedY)
    const reach = cornerRadius[index] + radius + STEER_CONTACT_SLACK_PX
    const squaredDistance = deltaX * deltaX + deltaY * deltaY
    if (squaredDistance > reach * reach || squaredDistance >= nearestSquared) continue
    nearest = index
    nearestSquared = squaredDistance
    normalX = deltaX
    normalY = deltaY
  }
  if (nearest < 0) return 0

  if (nearestSquared > TINY_SQUARED) {
    const distance = Math.sqrt(nearestSquared)
    normalX /= distance
    normalY /= distance
  } else {
    // Centre inside the inner rectangle (should not happen after a push-out): the lost step's reverse.
    normalX = -lostX / fullLost
    normalY = -lostY / fullLost
  }
  const tangentX = -normalY
  const tangentY = normalX

  const towardTarget =
    tangentX * (targetX - centreX[nearest]) + tangentY * (targetY - centreY[nearest])
  let steerSide = side === 1 || side === -1 ? side : 0
  if (steerSide !== 0) {
    // R14 step 5: drop the kept side when the hero is clearly on the other side (with slack).
    const halfExtent =
      Math.abs(tangentX) * innerHalfWidth[nearest] + Math.abs(tangentY) * innerHalfHeight[nearest]
    if (steerSide * towardTarget < -(halfExtent + STEER_KEEP_SLACK_PX)) steerSide = 0
  }
  if (steerSide === 0) {
    if (towardTarget > STEER_SIDE_DEADZONE_PX) steerSide = 1
    else if (towardTarget < -STEER_SIDE_DEADZONE_PX) steerSide = -1
    else {
      const ownOffset =
        tangentX * (resolvedX - centreX[nearest]) + tangentY * (resolvedY - centreY[nearest])
      steerSide = ownOffset < 0 ? -1 : 1
    }
  }

  // R14 step 6: the full chase step along the edge towards the side, the slide is dropped. The
  // move starts at the step's start and goes through `resolveMove` (sub-stepped, no tunnelling).
  const stepLength = Math.hypot(toX - fromX, toY - fromY)
  resolveMove(
    field,
    fromX,
    fromY,
    fromX + tangentX * steerSide * stepLength,
    fromY + tangentY * steerSide * stepLength,
    radius,
    out
  )
  return steerSide
}
