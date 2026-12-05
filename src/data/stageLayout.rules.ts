import type { ObstaclePlacement } from "@/data/obstacleLayout.rules"
import { createRng, deriveSeed } from "@/data/rng"
import { STAGES, stageTierIndex } from "@/data/stages.config"
import {
  LAYOUT_BASE_SEED,
  LOOKS,
  LOOK_IDS,
  PROP_CELL_SPARE,
  PROP_FIELD_MARGIN_PX,
  PROP_JITTER_SHARE,
  PROP_OBSTACLE_CLEARANCE_PX,
} from "@/data/stageLooks.config"
import { WORLD_MAX_PX, WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"
import type { LookArt, LookId, LookTier } from "@/types/stageLooks"

// Feature 020 (data-model.md "Layout", "Resolved look"; research R2, R3, R9): the pure rules of the
// stage looks. No Phaser, Vue or DOM, and only seeded randomness (Principles I and IX): the layout is rebuilt from
// the stage every time and is the same on every device.

const TIER_COUNT = 10
const COLOR_CHANNEL_SHIFTS = [16, 8, 0] as const
const COLOR_CHANNEL_MAX = 255
const BYTE_MASK = 0xff

/** A prop's place in the field and which piece and orientation it has. */
export interface PropPlacement {
  x: number
  y: number
  /** Index into the look's `art.props`. */
  pieceIndex: number
  flipX: boolean
}

/** What a stage is drawn with: its look, its tier's mood and the look's art (null = fallback). */
export interface ResolvedStageLook {
  lookId: LookId
  tier: LookTier
  art: LookArt | null
}

/** Linear step from `from` to `to`; the end is exact and the result is monotonic in `amount`. */
const lerp = (from: number, to: number, amount: number): number =>
  amount >= 1 ? to : from + (to - from) * amount

const lerpColor = (from: number, to: number, amount: number): number => {
  let color = 0
  for (const shift of COLOR_CHANNEL_SHIFTS) {
    const fromChannel = (from >> shift) & BYTE_MASK
    const toChannel = (to >> shift) & BYTE_MASK
    color |= Math.round(lerp(fromChannel, toChannel, amount)) << shift
  }
  return color
}

/**
 * The ten tiers (I..X) of a look: entry `i` is the linear step from `first` to `last` at `i / 9`
 * (colours per channel, rounded). Entry 0 equals `first` and entry 9 equals `last`.
 */
export const buildTierTable = (first: LookTier, last: LookTier): readonly LookTier[] =>
  Array.from({ length: TIER_COUNT }, (_, index) => {
    const amount = index / (TIER_COUNT - 1)
    return {
      tint: lerpColor(first.tint, last.tint, amount),
      vignetteAlpha: lerp(first.vignetteAlpha, last.vignetteAlpha, amount),
    }
  })

/** Per-channel multiply of two 0xRRGGBB colours: `round(a * b / 255)` on each channel. */
export const mulColor = (colorA: number, colorB: number): number => {
  let color = 0
  for (const shift of COLOR_CHANNEL_SHIFTS) {
    const channelA = (colorA >> shift) & BYTE_MASK
    const channelB = (colorB >> shift) & BYTE_MASK
    color |= Math.round((channelA * channelB) / COLOR_CHANNEL_MAX) << shift
  }
  return color
}

const TIER_TABLES: Readonly<Record<LookId, readonly LookTier[]>> = Object.fromEntries(
  LOOK_IDS.map((lookId) => [
    lookId,
    buildTierTable(LOOKS[lookId].tierEnds.first, LOOKS[lookId].tierEnds.last),
  ])
) as Record<LookId, readonly LookTier[]>

/** The look, tier mood and art a stage (1..50) is drawn with. Throws for an unknown stage. */
export const resolveStageLook = (stageNumber: number): ResolvedStageLook => {
  const stage = STAGES[stageNumber - 1]
  if (stage === undefined) throw new Error(`Unknown stage number ${stageNumber}`)
  return {
    lookId: stage.lookId,
    tier: TIER_TABLES[stage.lookId][stageTierIndex(stageNumber)],
    art: LOOKS[stage.lookId].art,
  }
}

/**
 * What the idle cold boot draws, where no stage is set: no art (the fallback drawing), the meadow's
 * first tier entry. `lookId` is a placeholder that nothing reads while `art` is null.
 */
export const FALLBACK_LOOK: ResolvedStageLook = {
  lookId: "sunlitMeadow",
  tier: TIER_TABLES.sunlitMeadow[0],
  art: null,
}

/** The drawn size of a frame of the look's props atlas, read by the caller from the loaded texture. */
export type FrameSizes = Readonly<Record<string, { w: number; h: number }>>

/**
 * Where the props of a stage stand (research R3, feature 021 R9): a jittered grid. The field minus a
 * margin is cut into `columns x columns` cells (`columns = ceil(sqrt(count * PROP_CELL_SPARE))`);
 * a seeded shuffle orders the cells; each candidate sits at its cell centre plus a seeded offset of
 * at most `PROP_JITTER_SHARE` of the cell per axis, so two props are always at least
 * `(1 - 2 * PROP_JITTER_SHARE)` of a cell apart and none leaves the field. A candidate whose frame
 * box, grown by `PROP_OBSTACLE_CLEARANCE_PX`, overlaps an obstacle's frame box is skipped (its random
 * draws still happen, so the order is fixed); the next cell is tried until `count` props stand.
 * `frameSizes` holds the atlas frame sizes (this module must not read the atlas). The same stage
 * gives the same layout on every device and every run. Throws when the grid runs out of cells.
 */
export const buildPropLayout = (
  stageNumber: number,
  lookId: LookId,
  art: LookArt,
  obstacles: readonly ObstaclePlacement[],
  frameSizes: FrameSizes
): PropPlacement[] => {
  const count = art.propCount
  if (count <= 0 || art.props.length === 0) return []

  const nextRandom = createRng(deriveSeed(LAYOUT_BASE_SEED, `layout:${lookId}:${stageNumber}`)).next
  const columns = Math.ceil(Math.sqrt(count * PROP_CELL_SPARE))
  const cellCount = columns * columns
  const cellSize = (WORLD_SIZE_PX - 2 * PROP_FIELD_MARGIN_PX) / columns
  const fieldStart = WORLD_MIN_PX + PROP_FIELD_MARGIN_PX
  const maxOffset = PROP_JITTER_SHARE * cellSize

  // Fisher-Yates over all the cells; they are used in the shuffled order.
  const cells = Array.from({ length: cellCount }, (_, index) => index)
  for (let index = cellCount - 1; index > 0; index--) {
    const swapIndex = Math.floor(nextRandom() * (index + 1))
    const held = cells[index]
    cells[index] = cells[swapIndex]
    cells[swapIndex] = held
  }

  let totalWeight = 0
  for (const piece of art.props) totalWeight += piece.weight

  const placements: PropPlacement[] = []
  for (let order = 0; order < cellCount && placements.length < count; order++) {
    const cell = cells[order]
    const column = cell % columns
    const row = Math.floor(cell / columns)
    const offsetX = (nextRandom() * 2 - 1) * maxOffset
    const offsetY = (nextRandom() * 2 - 1) * maxOffset

    const roll = nextRandom() * totalWeight
    let pieceIndex = 0
    let reached = art.props[0].weight
    while (reached <= roll && pieceIndex < art.props.length - 1) {
      pieceIndex++
      reached += art.props[pieceIndex].weight
    }
    const flipX = nextRandom() < 0.5

    const x = fieldStart + (column + 0.5) * cellSize + offsetX
    const y = fieldStart + (row + 0.5) * cellSize + offsetY
    if (overlapsAnyObstacle(x, y, art.props[pieceIndex].frame, art, obstacles, frameSizes)) continue

    placements.push({ x, y, pieceIndex, flipX })
  }
  if (placements.length < count) {
    throw new Error(`Prop layout of ${lookId} ${stageNumber}: grid ran out of cells`)
  }
  return placements
}

const frameSizeOf = (frameSizes: FrameSizes, frame: string): { w: number; h: number } => {
  const size = frameSizes[frame]
  if (size === undefined) throw new Error(`No frame size for "${frame}"`)
  return size
}

/** Half width and half height of a frame's box (the box is centred on the placement). */
const halfExtent = (sizePx: number): number => sizePx / 2

/**
 * Feature 043 (research R9): the prop boxes as four numbers per placement: centre x, centre y,
 * half width, half height. The box is the one `overlapsAnyObstacle` tests for a placement.
 */
export const buildPropBoxes = (
  placements: readonly PropPlacement[],
  art: LookArt,
  frameSizes: FrameSizes
): Float32Array => {
  const boxes = new Float32Array(placements.length * 4)
  placements.forEach((placement, index) => {
    const size = frameSizeOf(frameSizes, art.props[placement.pieceIndex].frame)
    boxes[index * 4] = placement.x
    boxes[index * 4 + 1] = placement.y
    boxes[index * 4 + 2] = halfExtent(size.w)
    boxes[index * 4 + 3] = halfExtent(size.h)
  })
  return boxes
}

/** True when the prop's frame box (grown by the clearance) overlaps an obstacle's frame box. */
const overlapsAnyObstacle = (
  propX: number,
  propY: number,
  propFrame: string,
  art: LookArt,
  obstacles: readonly ObstaclePlacement[],
  frameSizes: FrameSizes
): boolean => {
  if (obstacles.length === 0) return false
  const propSize = frameSizeOf(frameSizes, propFrame)
  for (const obstacle of obstacles) {
    const obstacleSize = frameSizeOf(frameSizes, art.obstacles[obstacle.pieceIndex].frame)
    const reachX = halfExtent(propSize.w) + halfExtent(obstacleSize.w) + PROP_OBSTACLE_CLEARANCE_PX
    const reachY = halfExtent(propSize.h) + halfExtent(obstacleSize.h) + PROP_OBSTACLE_CLEARANCE_PX
    if (Math.abs(propX - obstacle.x) < reachX && Math.abs(propY - obstacle.y) < reachY) return true
  }
  return false
}

/** Where one wall torch stands: the centre of its extent, in world px. */
export interface EdgeTorchPlacement {
  x: number
  y: number
}

/**
 * Feature 022 (data-model.md "Edge torch layout"; research R5): the crypt's wall torches. On each of
 * the four strips (bottom, top, left, right, in that order) they stand on the strip's centre line,
 * `WORLD_MAX_PX + edgeWidthPx / 2` from the centre, at `WORLD_MIN_PX + spacingPx / 2 + i * spacingPx`
 * along it for every `i` while that value is below `WORLD_MAX_PX`. So every torch is outside the
 * field, none is in a corner, and the layout is the same on every call (no random draw).
 */
export const buildEdgeTorchLayout = (
  edgeWidthPx: number,
  spacingPx: number
): EdgeTorchPlacement[] => {
  const centreLine = WORLD_MAX_PX + edgeWidthPx / 2
  const alongStrip: number[] = []
  for (let index = 0; WORLD_MIN_PX + spacingPx / 2 + index * spacingPx < WORLD_MAX_PX; index++) {
    alongStrip.push(WORLD_MIN_PX + spacingPx / 2 + index * spacingPx)
  }

  const placements: EdgeTorchPlacement[] = []
  for (const along of alongStrip) placements.push({ x: along, y: centreLine })
  for (const along of alongStrip) placements.push({ x: along, y: -centreLine })
  for (const along of alongStrip) placements.push({ x: -centreLine, y: along })
  for (const along of alongStrip) placements.push({ x: centreLine, y: along })
  return placements
}
