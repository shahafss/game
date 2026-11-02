import { createRng, deriveSeed } from "@/data/rng"
import { STAGES, stageTierIndex } from "@/data/stages.config"
import {
  LAYOUT_BASE_SEED,
  LOOKS,
  LOOK_IDS,
  PROP_FIELD_MARGIN_PX,
  PROP_JITTER_SHARE,
} from "@/data/stageLooks.config"
import { WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"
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

/**
 * Where the props of a stage stand (research R3): a jittered grid. The field minus a margin is cut
 * into `columns x columns` cells (the smallest square grid with at least `count` cells); a seeded
 * shuffle picks `count` cells; each prop sits at its cell centre plus a seeded offset of at most
 * `PROP_JITTER_SHARE` of the cell per axis, so two props are always at least
 * `(1 - 2 * PROP_JITTER_SHARE)` of a cell apart and none leaves the field. The same stage gives the
 * same layout on every device and every run.
 */
export const buildPropLayout = (
  stageNumber: number,
  lookId: LookId,
  art: LookArt
): PropPlacement[] => {
  const count = art.propCount
  if (count <= 0 || art.props.length === 0) return []

  const nextRandom = createRng(deriveSeed(LAYOUT_BASE_SEED, `layout:${lookId}:${stageNumber}`)).next
  const columns = Math.ceil(Math.sqrt(count))
  const cellCount = columns * columns
  const cellSize = (WORLD_SIZE_PX - 2 * PROP_FIELD_MARGIN_PX) / columns
  const fieldStart = WORLD_MIN_PX + PROP_FIELD_MARGIN_PX
  const maxOffset = PROP_JITTER_SHARE * cellSize

  // Fisher-Yates over all the cells; the first `count` of the shuffled order are used.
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
  for (let order = 0; order < count; order++) {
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

    placements.push({
      x: fieldStart + (column + 0.5) * cellSize + offsetX,
      y: fieldStart + (row + 0.5) * cellSize + offsetY,
      pieceIndex,
      flipX: nextRandom() < 0.5,
    })
  }
  return placements
}
