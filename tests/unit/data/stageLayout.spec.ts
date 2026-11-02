import { describe, it, expect } from "vitest"
import {
  FALLBACK_LOOK,
  buildPropLayout,
  buildTierTable,
  mulColor,
  resolveStageLook,
} from "@/data/stageLayout.rules"
import { LOOKS, PROP_FIELD_MARGIN_PX, PROP_JITTER_SHARE } from "@/data/stageLooks.config"
import { WORLD_MAX_PX, WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"
import type { LookArt, LookTier } from "@/types/stageLooks"

// Feature 020 T004 (FR-012..FR-015; research R2, R3, R9): tier table, colour multiply, look
// resolution and the seeded prop layout are pure rules.

const FIRST: LookTier = { tint: 0xffffff, vignetteAlpha: 0.2 }
const LAST: LookTier = {
  tint: 0xe6dcce,
  vignetteAlpha: 0.4,
}

const meadowArt = (): LookArt => {
  const art = LOOKS.sunlitMeadow.art
  if (art === null) throw new Error("The meadow has art")
  return art
}

const channels = (color: number): number[] => [
  (color >> 16) & 0xff,
  (color >> 8) & 0xff,
  color & 0xff,
]

describe("buildTierTable", () => {
  const table = buildTierTable(FIRST, LAST)

  it("has ten entries from the first to the last endpoint", () => {
    expect(table).toHaveLength(10)
    expect(table[0]).toEqual(FIRST)
    expect(table[9]).toEqual(LAST)
  })

  it("moves every field monotonically between the endpoints", () => {
    for (let index = 1; index < table.length; index++) {
      const before = table[index - 1]
      const current = table[index]
      expect(current.vignetteAlpha).toBeGreaterThanOrEqual(before.vignetteAlpha)
      const beforeChannels = channels(before.tint)
      const currentChannels = channels(current.tint)
      for (let channel = 0; channel < 3; channel++) {
        expect(currentChannels[channel]).toBeLessThanOrEqual(beforeChannels[channel])
      }
    }
  })

  it("interpolates linearly in the middle", () => {
    const middle = buildTierTable(
      { tint: 0x000000, vignetteAlpha: 0 },
      { tint: 0x090909, vignetteAlpha: 0.9 }
    )
    expect(middle[3].vignetteAlpha).toBeCloseTo(0.3, 10)
    expect(middle[3].tint).toBe(0x030303)
  })
})

describe("mulColor", () => {
  it("leaves a colour unchanged when multiplied by white", () => {
    expect(mulColor(0xffffff, 0x123456)).toBe(0x123456)
    expect(mulColor(0x123456, 0xffffff)).toBe(0x123456)
  })

  it("multiplies each channel and rounds", () => {
    expect(mulColor(0x808080, 0xff0000)).toBe(0x800000)
  })
})

describe("resolveStageLook", () => {
  it("resolves stage 1 to the meadow at tier entry 0", () => {
    const look = resolveStageLook(1)
    expect(look.lookId).toBe("sunlitMeadow")
    expect(look.tier).toEqual(LOOKS.sunlitMeadow.tierEnds.first)
    expect(look.art).toBe(LOOKS.sunlitMeadow.art)
  })

  it("resolves stage 46 to the meadow at tier entry 9", () => {
    const look = resolveStageLook(46)
    expect(look.lookId).toBe("sunlitMeadow")
    expect(look.tier).toEqual(LOOKS.sunlitMeadow.tierEnds.last)
  })

  it("resolves a stage of another theme to a look without art", () => {
    expect(resolveStageLook(2).lookId).toBe("autumnForest")
    expect(resolveStageLook(2).art).toBeNull()
  })

  it("throws for a stage number outside 1..50", () => {
    expect(() => resolveStageLook(0)).toThrow()
    expect(() => resolveStageLook(51)).toThrow()
  })
})

// Feature 020 T009: the look of the idle cold boot, where no stage is set.
describe("FALLBACK_LOOK", () => {
  it("has no art and the meadow's first tier entry", () => {
    expect(FALLBACK_LOOK.art).toBeNull()
    expect(FALLBACK_LOOK.lookId).toBe("sunlitMeadow")
    expect(FALLBACK_LOOK.tier).toEqual(resolveStageLook(1).tier)
  })
})

describe("buildPropLayout", () => {
  const art = meadowArt()

  it("returns propCount placements in every tier (feature 020: Phase D feedback)", () => {
    expect(buildPropLayout(1, "sunlitMeadow", art)).toHaveLength(art.propCount)
    expect(buildPropLayout(46, "sunlitMeadow", art)).toHaveLength(art.propCount)
  })

  it("is the same for the same inputs (FR-012)", () => {
    expect(buildPropLayout(1, "sunlitMeadow", art)).toEqual(buildPropLayout(1, "sunlitMeadow", art))
  })

  // Feature 020 T013 (FR-012): a golden check, recorded from the output when the test was written.
  // A change to the seed derivation, the grid or the draw order shows up here as a changed layout.
  it("places the first three props of stage 1 at fixed positions (golden)", () => {
    const placements = buildPropLayout(1, "sunlitMeadow", art)
    // Re-recorded for 50 props (feature 020: Phase D feedback round 2)
    const golden = [
      { x: 920.0535323415418, y: 996.2115901654586, pieceIndex: 18, flipX: true },
      { x: -514.7055526513607, y: -146.61920789084397, pieceIndex: 7, flipX: false },
      { x: -830.4667893152684, y: -839.5332217864692, pieceIndex: 8, flipX: false },
    ]
    golden.forEach((expected, index) => {
      expect(placements[index].x).toBeCloseTo(expected.x, 6)
      expect(placements[index].y).toBeCloseTo(expected.y, 6)
      expect(placements[index].pieceIndex).toBe(expected.pieceIndex)
      expect(placements[index].flipX).toBe(expected.flipX)
    })
  })

  it("differs between stage 1 and stage 6 (FR-013)", () => {
    expect(buildPropLayout(1, "sunlitMeadow", art)).not.toEqual(
      buildPropLayout(6, "sunlitMeadow", art)
    )
  })

  it("keeps every prop inside the field margin (FR-014)", () => {
    const low = WORLD_MIN_PX + PROP_FIELD_MARGIN_PX
    const high = WORLD_MAX_PX - PROP_FIELD_MARGIN_PX
    for (const placement of buildPropLayout(1, "sunlitMeadow", art)) {
      expect(placement.x).toBeGreaterThanOrEqual(low)
      expect(placement.x).toBeLessThanOrEqual(high)
      expect(placement.y).toBeGreaterThanOrEqual(low)
      expect(placement.y).toBeLessThanOrEqual(high)
    }
  })

  it("uses only valid piece indexes", () => {
    for (const placement of buildPropLayout(3, "sunlitMeadow", art)) {
      expect(Number.isInteger(placement.pieceIndex)).toBe(true)
      expect(placement.pieceIndex).toBeGreaterThanOrEqual(0)
      expect(placement.pieceIndex).toBeLessThan(art.props.length)
      expect(typeof placement.flipX).toBe("boolean")
    }
  })

  it("keeps any two props apart, so there are no clumps (FR-014)", () => {
    const placements = buildPropLayout(1, "sunlitMeadow", art)
    const columns = Math.ceil(Math.sqrt(placements.length))
    const cellSize = (WORLD_SIZE_PX - 2 * PROP_FIELD_MARGIN_PX) / columns
    const minimumGap = (1 - 2 * PROP_JITTER_SHARE) * cellSize
    for (let first = 0; first < placements.length; first++) {
      for (let second = first + 1; second < placements.length; second++) {
        const gap = Math.hypot(
          placements[first].x - placements[second].x,
          placements[first].y - placements[second].y
        )
        expect(gap).toBeGreaterThanOrEqual(minimumGap - 1e-9)
      }
    }
  })

  it("picks pieces by weight", () => {
    const fakeArt: LookArt = {
      ...art,
      propCount: 2000,
      props: [
        { frame: "heavy", weight: 3 },
        { frame: "light", weight: 1 },
      ],
    }
    const placements = buildPropLayout(1, "sunlitMeadow", fakeArt)
    expect(placements).toHaveLength(2000)
    const heavyShare =
      placements.filter((placement) => placement.pieceIndex === 0).length / placements.length
    expect(heavyShare).toBeGreaterThan(0.7)
    expect(heavyShare).toBeLessThan(0.8)
  })

  it("flips about half of the props", () => {
    const placements = buildPropLayout(1, "sunlitMeadow", art)
    const flipped = placements.filter((placement) => placement.flipX).length
    expect(flipped / placements.length).toBeGreaterThan(0.35)
    expect(flipped / placements.length).toBeLessThan(0.65)
  })
})
