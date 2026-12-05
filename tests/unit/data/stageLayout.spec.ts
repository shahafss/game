import { describe, it, expect } from "vitest"
import {
  FALLBACK_LOOK,
  buildEdgeTorchLayout,
  buildPropBoxes,
  buildPropLayout,
  buildTierTable,
  mulColor,
  resolveStageLook,
} from "@/data/stageLayout.rules"
import { buildObstacleLayout } from "@/data/obstacleLayout.rules"
import {
  LOOKS,
  LOOK_IDS,
  PROP_CELL_SPARE,
  PROP_FIELD_MARGIN_PX,
  PROP_JITTER_SHARE,
  PROP_OBSTACLE_CLEARANCE_PX,
} from "@/data/stageLooks.config"
import { WORLD_MAX_PX, WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"
import type { LookArt, LookTier } from "@/types/stageLooks"
import { lookFrameSizes, meadowFrameSizes } from "tests/helpers/meadowFrameSizes"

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

  // feature 022: every look has art (FR-001)
  it("resolves stage 2 to the autumn look with art", () => {
    expect(resolveStageLook(2).lookId).toBe("autumnForest")
    expect(resolveStageLook(2).art).toBe(LOOKS.autumnForest.art)
    expect(resolveStageLook(2).art).not.toBeNull()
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

const GOLDEN_PLACEMENTS = [
  { x: 73.75389421202233, y: 1327.012496147454, pieceIndex: 7, flipX: false },
  { x: -162.7858217822389, y: -1241.135635750741, pieceIndex: 1, flipX: true },
  { x: 202.3809910370781, y: -64.80204056847855, pieceIndex: 11, flipX: false },
]

// feature 021: props avoid obstacles (FR-018)
describe("buildPropLayout", () => {
  const art = meadowArt()
  const frameSizes = meadowFrameSizes()
  const layoutOf = (stageNumber: number) =>
    buildPropLayout(
      stageNumber,
      "sunlitMeadow",
      art,
      buildObstacleLayout(stageNumber, "sunlitMeadow", art),
      frameSizes
    )
  const MEADOW_STAGES = [1, 6, 11, 16, 21, 26, 31, 36, 41, 46]

  it.each(MEADOW_STAGES)("returns exactly propCount (50) placements on stage %i", (stage) => {
    expect(art.propCount).toBe(50)
    expect(layoutOf(stage)).toHaveLength(50)
  })

  it("is the same for the same inputs (FR-012)", () => {
    expect(layoutOf(1)).toEqual(layoutOf(1))
  })

  // Feature 020 T013 (FR-012): a golden check, recorded from the output when the test was written.
  // A change to the seed derivation, the grid or the draw order shows up here as a changed layout.
  it("places the first three props of stage 1 at fixed positions (golden)", () => {
    const placements = layoutOf(1)
    // Re-recorded for feature 021: props avoid obstacles (FR-018): the grid has more cells
    // (PROP_CELL_SPARE) and the piece list has 13 entries.
    const golden = GOLDEN_PLACEMENTS
    golden.forEach((expected, index) => {
      expect(placements[index].x).toBeCloseTo(expected.x, 6)
      expect(placements[index].y).toBeCloseTo(expected.y, 6)
      expect(placements[index].pieceIndex).toBe(expected.pieceIndex)
      expect(placements[index].flipX).toBe(expected.flipX)
    })
  })

  it("differs between stage 1 and stage 6 (FR-013)", () => {
    expect(layoutOf(1)).not.toEqual(layoutOf(6))
  })

  it.each(MEADOW_STAGES)("keeps every prop inside the field margin (FR-014), stage %i", (stage) => {
    const low = WORLD_MIN_PX + PROP_FIELD_MARGIN_PX
    const high = WORLD_MAX_PX - PROP_FIELD_MARGIN_PX
    for (const placement of layoutOf(stage)) {
      expect(placement.x).toBeGreaterThanOrEqual(low)
      expect(placement.x).toBeLessThanOrEqual(high)
      expect(placement.y).toBeGreaterThanOrEqual(low)
      expect(placement.y).toBeLessThanOrEqual(high)
    }
  })

  it("uses only valid piece indexes", () => {
    for (const placement of layoutOf(3)) {
      expect(Number.isInteger(placement.pieceIndex)).toBe(true)
      expect(placement.pieceIndex).toBeGreaterThanOrEqual(0)
      expect(placement.pieceIndex).toBeLessThan(art.props.length)
      expect(typeof placement.flipX).toBe("boolean")
    }
  })

  it("keeps any two props apart, so there are no clumps (FR-014)", () => {
    const placements = layoutOf(1)
    const columns = Math.ceil(Math.sqrt(art.propCount * PROP_CELL_SPARE))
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

  it.each(MEADOW_STAGES)(
    "keeps every prop's frame box clear of every obstacle's frame box (FR-018), stage %i",
    (stage) => {
      const obstacles = buildObstacleLayout(stage, "sunlitMeadow", art)
      for (const prop of layoutOf(stage)) {
        const propSize = frameSizes[art.props[prop.pieceIndex].frame]
        for (const obstacle of obstacles) {
          const obstacleSize = frameSizes[art.obstacles[obstacle.pieceIndex].frame]
          const overlapsX =
            Math.abs(prop.x - obstacle.x) <
            (propSize.w + obstacleSize.w) / 2 + PROP_OBSTACLE_CLEARANCE_PX
          const overlapsY =
            Math.abs(prop.y - obstacle.y) <
            (propSize.h + obstacleSize.h) / 2 + PROP_OBSTACLE_CLEARANCE_PX
          expect(overlapsX && overlapsY).toBe(false)
        }
      }
    }
  )

  it("skips candidates that overlap an obstacle and still gives 50 props", () => {
    // An obstacle stack the size of the field forces the rule to reject nearly every cell; with
    // a single small obstacle on a cell the prop of that cell is dropped and another takes over.
    const withoutObstacles = buildPropLayout(1, "sunlitMeadow", art, [], frameSizes)
    expect(withoutObstacles).toHaveLength(50)
    const first = withoutObstacles[0]
    const blocker = {
      x: first.x,
      y: first.y,
      pieceIndex: 0,
      flipX: false,
    }
    const avoided = buildPropLayout(1, "sunlitMeadow", art, [blocker], frameSizes)
    expect(avoided).toHaveLength(50)
    expect(avoided.some((prop) => prop.x === first.x && prop.y === first.y)).toBe(false)
  })

  it("gives 50 placements with an empty obstacle list", () => {
    expect(buildPropLayout(1, "sunlitMeadow", art, [], frameSizes)).toHaveLength(50)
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
    const placements = buildPropLayout(1, "sunlitMeadow", fakeArt, [], {})
    expect(placements).toHaveLength(2000)
    const heavyShare =
      placements.filter((placement) => placement.pieceIndex === 0).length / placements.length
    expect(heavyShare).toBeGreaterThan(0.7)
    expect(heavyShare).toBeLessThan(0.8)
  })

  it("flips about half of the props", () => {
    const placements = layoutOf(1)
    const flipped = placements.filter((placement) => placement.flipX).length
    expect(flipped / placements.length).toBeGreaterThan(0.35)
    expect(flipped / placements.length).toBeLessThan(0.65)
  })
})

// Feature 022 T006 (FR-001, FR-012): the layouts build on every stage of every look, so a run on a
// new look never throws. Frame sizes come from each look's built atlas.
describe("layouts on every look (feature 022)", () => {
  it.each([...LOOK_IDS])("builds the obstacle and prop layouts of every stage of %s", (lookId) => {
    const art = LOOKS[lookId].art
    if (art === null) throw new Error(`The look ${lookId} has art`)
    const frameSizes = lookFrameSizes(lookId)
    const stages = Array.from({ length: 50 }, (_, index) => index + 1).filter(
      (stageNumber) => resolveStageLook(stageNumber).lookId === lookId
    )
    expect(stages).toHaveLength(10)
    for (const stageNumber of stages) {
      const obstacles = buildObstacleLayout(stageNumber, lookId, art)
      expect(obstacles).toHaveLength(art.obstacleCount)
      const props = buildPropLayout(stageNumber, lookId, art, obstacles, frameSizes)
      expect(props).toHaveLength(art.propCount)
    }
  })
})

// Feature 022 T012 (FR-012, SC-003; research R12): the prop layout rules hold on every look, on all
// ten stages of each: 50 props, inside the margin, spaced by the cell rule, none overlapping an
// obstacle frame box grown by PROP_OBSTACLE_CLEARANCE_PX. Verification only.
describe.each([...LOOK_IDS])("prop layout rules on %s (feature 022)", (lookId) => {
  const art = LOOKS[lookId].art
  if (art === null) throw new Error(`The look ${lookId} has art`)
  const frameSizes = lookFrameSizes(lookId)
  const stageNumbers = Array.from({ length: 50 }, (_, index) => index + 1).filter(
    (stageNumber) => resolveStageLook(stageNumber).lookId === lookId
  )

  it("gives exactly 50 props on every stage", () => {
    expect(art.propCount).toBe(50)
    for (const stageNumber of stageNumbers) {
      const obstacles = buildObstacleLayout(stageNumber, lookId, art)
      expect(buildPropLayout(stageNumber, lookId, art, obstacles, frameSizes)).toHaveLength(50)
    }
  })

  it("is the same for the same inputs", () => {
    const obstacles = buildObstacleLayout(stageNumbers[0], lookId, art)
    const first = buildPropLayout(stageNumbers[0], lookId, art, obstacles, frameSizes)
    for (let run = 0; run < 10; run++) {
      expect(buildPropLayout(stageNumbers[0], lookId, art, obstacles, frameSizes)).toEqual(first)
    }
  })

  it("keeps every prop inside the field margin and spaced by the cell rule", () => {
    const low = WORLD_MIN_PX + PROP_FIELD_MARGIN_PX
    const high = WORLD_MAX_PX - PROP_FIELD_MARGIN_PX
    const columns = Math.ceil(Math.sqrt(art.propCount * PROP_CELL_SPARE))
    const cellSize = (WORLD_SIZE_PX - 2 * PROP_FIELD_MARGIN_PX) / columns
    const minimumGap = (1 - 2 * PROP_JITTER_SHARE) * cellSize
    for (const stageNumber of stageNumbers) {
      const obstacles = buildObstacleLayout(stageNumber, lookId, art)
      const props = buildPropLayout(stageNumber, lookId, art, obstacles, frameSizes)
      for (const placement of props) {
        expect(placement.x).toBeGreaterThanOrEqual(low)
        expect(placement.x).toBeLessThanOrEqual(high)
        expect(placement.y).toBeGreaterThanOrEqual(low)
        expect(placement.y).toBeLessThanOrEqual(high)
        expect(placement.pieceIndex).toBeGreaterThanOrEqual(0)
        expect(placement.pieceIndex).toBeLessThan(art.props.length)
      }
      for (let first = 0; first < props.length; first++) {
        for (let second = first + 1; second < props.length; second++) {
          const gap = Math.hypot(props[first].x - props[second].x, props[first].y - props[second].y)
          expect(gap, `stage ${stageNumber}`).toBeGreaterThanOrEqual(minimumGap - 1e-9)
        }
      }
    }
  })

  it("keeps every prop's frame box clear of every obstacle's frame box", () => {
    for (const stageNumber of stageNumbers) {
      const obstacles = buildObstacleLayout(stageNumber, lookId, art)
      const props = buildPropLayout(stageNumber, lookId, art, obstacles, frameSizes)
      for (const prop of props) {
        const propSize = frameSizes[art.props[prop.pieceIndex].frame]
        for (const obstacle of obstacles) {
          const obstacleSize = frameSizes[art.obstacles[obstacle.pieceIndex].frame]
          const overlapsX =
            Math.abs(prop.x - obstacle.x) <
            (propSize.w + obstacleSize.w) / 2 + PROP_OBSTACLE_CLEARANCE_PX
          const overlapsY =
            Math.abs(prop.y - obstacle.y) <
            (propSize.h + obstacleSize.h) / 2 + PROP_OBSTACLE_CLEARANCE_PX
          expect(overlapsX && overlapsY, `stage ${stageNumber}`).toBe(false)
        }
      }
    }
  })
})

// Feature 022 T009 (FR-006; data-model.md "Edge torch layout"; contracts/stage-looks-in-run.md "Pure
// rules"): the crypt's wall torches stand on the four edge strips, outside the field.
describe("buildEdgeTorchLayout", () => {
  const EDGE_WIDTH_PX = 64
  const SPACING_PX = 375
  const CENTRE_LINE_PX = WORLD_MAX_PX + EDGE_WIDTH_PX / 2

  // Per strip in order: bottom, top, left, right (data-model.md)
  const stripOf = (placement: { x: number; y: number }) => {
    if (placement.y > WORLD_MAX_PX) return "bottom"
    if (placement.y < WORLD_MIN_PX) return "top"
    if (placement.x < WORLD_MIN_PX) return "left"
    return "right"
  }

  it("returns 32 placements, 8 on each strip", () => {
    const placements = buildEdgeTorchLayout(EDGE_WIDTH_PX, SPACING_PX)

    expect(placements).toHaveLength(32)
    for (const strip of ["bottom", "top", "left", "right"]) {
      expect(placements.filter((placement) => stripOf(placement) === strip)).toHaveLength(8)
    }
  })

  it("lists the strips in the order bottom, top, left, right", () => {
    const strips = buildEdgeTorchLayout(EDGE_WIDTH_PX, SPACING_PX).map(stripOf)

    expect(strips).toEqual([
      ...Array<string>(8).fill("bottom"),
      ...Array<string>(8).fill("top"),
      ...Array<string>(8).fill("left"),
      ...Array<string>(8).fill("right"),
    ])
  })

  it("puts every placement outside the field and on its strip's centre line", () => {
    for (const placement of buildEdgeTorchLayout(EDGE_WIDTH_PX, SPACING_PX)) {
      expect(Math.abs(placement.x) > WORLD_MAX_PX || Math.abs(placement.y) > WORLD_MAX_PX).toBe(
        true
      )
      switch (stripOf(placement)) {
        case "bottom":
          expect(placement.y).toBe(CENTRE_LINE_PX)
          break
        case "top":
          expect(placement.y).toBe(-CENTRE_LINE_PX)
          break
        case "left":
          expect(placement.x).toBe(-CENTRE_LINE_PX)
          break
        default:
          expect(placement.x).toBe(CENTRE_LINE_PX)
      }
    }
  })

  it("spaces the torches along a strip: the first at WORLD_MIN_PX + spacing / 2, then every spacing", () => {
    const placements = buildEdgeTorchLayout(EDGE_WIDTH_PX, SPACING_PX)
    const bottom = placements.filter((placement) => stripOf(placement) === "bottom")
    const left = placements.filter((placement) => stripOf(placement) === "left")

    const alongBottom = bottom.map((placement) => placement.x)
    const alongLeft = left.map((placement) => placement.y)
    for (const along of [alongBottom, alongLeft]) {
      expect(along[0]).toBe(WORLD_MIN_PX + SPACING_PX / 2)
      along.forEach((value, index) => {
        expect(value).toBe(WORLD_MIN_PX + SPACING_PX / 2 + index * SPACING_PX)
        expect(value).toBeLessThan(WORLD_MAX_PX)
      })
    }
  })

  it("keeps every torch at least spacing / 2 from the corner ends of its strip (no corner torch)", () => {
    for (const placement of buildEdgeTorchLayout(EDGE_WIDTH_PX, SPACING_PX)) {
      const along =
        stripOf(placement) === "bottom" || stripOf(placement) === "top" ? placement.x : placement.y
      expect(along - WORLD_MIN_PX).toBeGreaterThanOrEqual(SPACING_PX / 2)
      expect(WORLD_MAX_PX - along).toBeGreaterThanOrEqual(SPACING_PX / 2)
    }
  })

  it("is deterministic", () => {
    expect(buildEdgeTorchLayout(EDGE_WIDTH_PX, SPACING_PX)).toEqual(
      buildEdgeTorchLayout(EDGE_WIDTH_PX, SPACING_PX)
    )
  })
})

// Feature 043 T002 (research R2): the prop boxes the heal placement avoids.
describe("buildPropBoxes", () => {
  const art = meadowArt()
  const frameSizes = meadowFrameSizes()
  const placements = buildPropLayout(
    1,
    "sunlitMeadow",
    art,
    buildObstacleLayout(1, "sunlitMeadow", art),
    frameSizes
  )

  it("gives four numbers per placement: centre, then half width and half height", () => {
    const boxes = buildPropBoxes(placements, art, frameSizes)
    expect(boxes).toBeInstanceOf(Float32Array)
    expect(boxes).toHaveLength(placements.length * 4)
    placements.forEach((placement, index) => {
      const size = frameSizes[art.props[placement.pieceIndex].frame]
      expect(boxes[index * 4]).toBeCloseTo(placement.x, 3)
      expect(boxes[index * 4 + 1]).toBeCloseTo(placement.y, 3)
      expect(boxes[index * 4 + 2]).toBeCloseTo(size.w / 2, 3)
      expect(boxes[index * 4 + 3]).toBeCloseTo(size.h / 2, 3)
    })
  })

  it("is empty for no placements", () => {
    expect(buildPropBoxes([], art, frameSizes)).toHaveLength(0)
  })
})
