import { createRng, deriveSeed } from "@/data/rng"
import {
  LAYOUT_BASE_SEED,
  OBSTACLE_CELL_SPARE,
  OBSTACLE_FIELD_MARGIN_PX,
  OBSTACLE_JITTER_SHARE,
  OBSTACLE_MIN_GAP_PX,
} from "@/data/stageLooks.config"
import { WORLD_MAX_PX, WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"
import type { LookArt, LookId, ObstaclePiece } from "@/types/stageLooks"

// Feature 021 (contracts/obstacle-rules.md "obstacleLayout.rules.ts"; research R2): where the
// blocking obstacles of a stage stand. A pure rule (no Phaser, Vue or DOM, only seeded randomness;
// Principles I and IX): the layout is rebuilt from the stage every time and is the same on every
// device. Nothing about it is saved (FR-015).

/** An obstacle's place: the frame centre, which piece and orientation it has. */
export interface ObstaclePlacement {
  x: number
  y: number
  /** Index into the look's `art.obstacles`. */
  pieceIndex: number
  flipX: boolean
}

/** Writes the blocking shape's centre of a placement into `out` (a flipped piece mirrors offsetX). */
export const obstacleShapeCentre = (
  placement: ObstaclePlacement,
  piece: ObstaclePiece,
  out: { x: number; y: number }
): void => {
  out.x = placement.x + (placement.flipX ? -piece.shape.offsetX : piece.shape.offsetX)
  out.y = placement.y + piece.shape.offsetY
}

/** Distance between two axis-aligned boxes given by centre distance and half sizes (0 when they touch). */
const boxGap = (centreDistance: number, halfSizeA: number, halfSizeB: number): number =>
  Math.max(0, centreDistance - halfSizeA - halfSizeB)

/**
 * Where the obstacles of a stage stand (research R2): a jittered grid. The field minus
 * `OBSTACLE_FIELD_MARGIN_PX` is cut into `columns x columns` cells; a seeded shuffle orders the
 * cells; each candidate is its cell centre plus a seeded jitter, a piece by weight and a seeded
 * flip. A candidate is kept unless its shape lies closer than `OBSTACLE_MIN_GAP_PX` to the field
 * edge or to a shape already kept, or closer than `art.startClearRadiusPx` to the start point
 * (0, 0). The random draws of a candidate happen in a fixed order whether it is kept or not.
 * Throws when the grid runs out of cells (a data error).
 */
export const buildObstacleLayout = (
  stageNumber: number,
  lookId: LookId,
  art: LookArt
): ObstaclePlacement[] => {
  const count = art.obstacleCount
  const pieces = art.obstacles
  if (count <= 0 || pieces.length === 0) return []

  const nextRandom = createRng(
    deriveSeed(LAYOUT_BASE_SEED, `obstacles:${lookId}:${stageNumber}`)
  ).next
  const columns = Math.ceil(Math.sqrt(count * OBSTACLE_CELL_SPARE))
  const cellCount = columns * columns
  const cellSize = (WORLD_SIZE_PX - 2 * OBSTACLE_FIELD_MARGIN_PX) / columns
  const fieldStart = WORLD_MIN_PX + OBSTACLE_FIELD_MARGIN_PX
  const maxOffset = OBSTACLE_JITTER_SHARE * cellSize

  // Fisher-Yates over all the cells.
  const cells = Array.from({ length: cellCount }, (_, index) => index)
  for (let index = cellCount - 1; index > 0; index--) {
    const swapIndex = Math.floor(nextRandom() * (index + 1))
    const held = cells[index]
    cells[index] = cells[swapIndex]
    cells[swapIndex] = held
  }

  let totalWeight = 0
  for (const piece of pieces) totalWeight += piece.weight

  const placements: ObstaclePlacement[] = []
  const keptCentres: { x: number; y: number }[] = []
  const candidateCentre = { x: 0, y: 0 }

  for (let order = 0; order < cellCount && placements.length < count; order++) {
    const cell = cells[order]
    const column = cell % columns
    const row = Math.floor(cell / columns)
    // Fixed draw order: jitter x, jitter y, piece roll, flip.
    const jitterX = (nextRandom() * 2 - 1) * maxOffset
    const jitterY = (nextRandom() * 2 - 1) * maxOffset
    const roll = nextRandom() * totalWeight
    const flipX = nextRandom() < 0.5

    let pieceIndex = 0
    let reached = pieces[0].weight
    while (reached <= roll && pieceIndex < pieces.length - 1) {
      pieceIndex++
      reached += pieces[pieceIndex].weight
    }

    const candidate: ObstaclePlacement = {
      x: fieldStart + (column + 0.5) * cellSize + jitterX,
      y: fieldStart + (row + 0.5) * cellSize + jitterY,
      pieceIndex,
      flipX,
    }
    const piece = pieces[pieceIndex]
    const { halfWidth, halfHeight, cornerRadius } = piece.shape
    obstacleShapeCentre(candidate, piece, candidateCentre)

    // Rule 1: the field edge.
    const isNearEdge =
      candidateCentre.x - halfWidth - WORLD_MIN_PX < OBSTACLE_MIN_GAP_PX ||
      WORLD_MAX_PX - (candidateCentre.x + halfWidth) < OBSTACLE_MIN_GAP_PX ||
      candidateCentre.y - halfHeight - WORLD_MIN_PX < OBSTACLE_MIN_GAP_PX ||
      WORLD_MAX_PX - (candidateCentre.y + halfHeight) < OBSTACLE_MIN_GAP_PX
    if (isNearEdge) continue

    // Rule 2: the start point (0, 0): distance from the point to the rounded rectangle.
    const startOutsideX = Math.max(0, Math.abs(candidateCentre.x) - (halfWidth - cornerRadius))
    const startOutsideY = Math.max(0, Math.abs(candidateCentre.y) - (halfHeight - cornerRadius))
    const startDistance = Math.max(
      0,
      Math.sqrt(startOutsideX * startOutsideX + startOutsideY * startOutsideY) - cornerRadius
    )
    if (startDistance < art.startClearRadiusPx) continue

    // Rule 3: the shapes already kept (exact rounded-rectangle distance).
    let isTooClose = false
    for (let kept = 0; kept < placements.length && !isTooClose; kept++) {
      const keptShape = pieces[placements[kept].pieceIndex].shape
      const gapX = boxGap(
        Math.abs(candidateCentre.x - keptCentres[kept].x),
        halfWidth - cornerRadius,
        keptShape.halfWidth - keptShape.cornerRadius
      )
      const gapY = boxGap(
        Math.abs(candidateCentre.y - keptCentres[kept].y),
        halfHeight - cornerRadius,
        keptShape.halfHeight - keptShape.cornerRadius
      )
      const gap = Math.sqrt(gapX * gapX + gapY * gapY) - cornerRadius - keptShape.cornerRadius
      isTooClose = gap < OBSTACLE_MIN_GAP_PX
    }
    if (isTooClose) continue

    placements.push(candidate)
    keptCentres.push({ x: candidateCentre.x, y: candidateCentre.y })
  }

  if (placements.length < count) {
    throw new Error(`Obstacle layout of ${lookId} ${stageNumber}: grid ran out of cells`)
  }
  return placements
}
