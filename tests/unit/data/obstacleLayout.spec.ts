import { describe, it, expect } from "vitest"
import { buildObstacleLayout, obstacleShapeCentre } from "@/data/obstacleLayout.rules"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { STAGES } from "@/data/stages.config"
import { DROP_CLEARANCE_PX, LOOKS, LOOK_IDS, OBSTACLE_MIN_GAP_PX } from "@/data/stageLooks.config"
import { WORLD_MAX_PX, WORLD_MIN_PX } from "@/data/world.config"
import type { LookArt, LookId, ObstaclePiece } from "@/types/stageLooks"

// Feature 021 T004 (FR-004, FR-013 start area, FR-015..FR-017, SC-003, SC-004; contracts/
// obstacle-rules.md "obstacleLayout.rules.ts"; research R2): the seeded obstacle layout is pure.

const meadowArt = (): LookArt => {
  const art = LOOKS.sunlitMeadow.art
  if (art === null) throw new Error("The meadow has art")
  return art
}

const MEADOW_STAGE_NUMBERS = STAGES.filter((stage) => stage.lookId === "sunlitMeadow").map(
  (stage) => stage.stageNumber
)

interface Point {
  x: number
  y: number
}

/** Exact distance from a point to a rounded rectangle (0 when inside). */
const distanceToShape = (point: Point, centre: Point, piece: ObstaclePiece): number => {
  const { halfWidth, halfHeight, cornerRadius } = piece.shape
  const outsideX = Math.max(0, Math.abs(point.x - centre.x) - (halfWidth - cornerRadius))
  const outsideY = Math.max(0, Math.abs(point.y - centre.y) - (halfHeight - cornerRadius))
  return Math.max(0, Math.sqrt(outsideX * outsideX + outsideY * outsideY) - cornerRadius)
}

/** Exact distance between two rounded rectangles (0 when they touch or overlap). */
const distanceBetweenShapes = (
  centreA: Point,
  pieceA: ObstaclePiece,
  centreB: Point,
  pieceB: ObstaclePiece
): number => {
  const innerA = pieceA.shape
  const innerB = pieceB.shape
  const gapX = Math.max(
    0,
    Math.abs(centreA.x - centreB.x) -
      (innerA.halfWidth - innerA.cornerRadius) -
      (innerB.halfWidth - innerB.cornerRadius)
  )
  const gapY = Math.max(
    0,
    Math.abs(centreA.y - centreB.y) -
      (innerA.halfHeight - innerA.cornerRadius) -
      (innerB.halfHeight - innerB.cornerRadius)
  )
  return Math.max(
    0,
    Math.sqrt(gapX * gapX + gapY * gapY) - innerA.cornerRadius - innerB.cornerRadius
  )
}

const shapeCentres = (stageNumber: number): { centre: Point; piece: ObstaclePiece }[] => {
  const art = meadowArt()
  return buildObstacleLayout(stageNumber, "sunlitMeadow", art).map((placement) => {
    const centre: Point = { x: 0, y: 0 }
    const piece = art.obstacles[placement.pieceIndex]
    obstacleShapeCentre(placement, piece, centre)
    return { centre, piece }
  })
}

describe("buildObstacleLayout", () => {
  const art = meadowArt()

  it("covers the ten meadow stages", () => {
    expect(MEADOW_STAGE_NUMBERS).toEqual([1, 6, 11, 16, 21, 26, 31, 36, 41, 46])
  })

  it.each(MEADOW_STAGE_NUMBERS)("returns exactly obstacleCount placements on stage %i", (stage) => {
    expect(buildObstacleLayout(stage, "sunlitMeadow", art)).toHaveLength(art.obstacleCount)
  })

  it("is the same for the same inputs (SC-003)", () => {
    const first = buildObstacleLayout(1, "sunlitMeadow", art)
    for (let run = 0; run < 10; run++) {
      expect(buildObstacleLayout(1, "sunlitMeadow", art)).toEqual(first)
    }
  })

  it("differs between stage 1 and stage 6 (FR-015)", () => {
    expect(buildObstacleLayout(1, "sunlitMeadow", art)).not.toEqual(
      buildObstacleLayout(6, "sunlitMeadow", art)
    )
  })

  // Feature 021 T018 (FR-015, SC-003): a golden check, recorded from the output when the test was
  // written. A change to the seed derivation, the grid or the draw order shows up as a changed layout.
  it("places the first three obstacles of stage 1 at fixed positions (golden)", () => {
    const golden = [
      { x: -265.4744929143693, y: -519.5278727372176, pieceIndex: 7, flipX: true },
      { x: 1239.1851272877307, y: -958.8525490231812, pieceIndex: 5, flipX: true },
      { x: 1326.800123242289, y: 838.9903652678244, pieceIndex: 1, flipX: true },
    ]
    const placements = buildObstacleLayout(1, "sunlitMeadow", meadowArt())
    golden.forEach((expected, index) => {
      expect(placements[index].x).toBeCloseTo(expected.x, 6)
      expect(placements[index].y).toBeCloseTo(expected.y, 6)
      expect(placements[index].pieceIndex).toBe(expected.pieceIndex)
      expect(placements[index].flipX).toBe(expected.flipX)
    })
  })

  it("uses only valid piece indexes", () => {
    for (const stage of MEADOW_STAGE_NUMBERS) {
      for (const placement of buildObstacleLayout(stage, "sunlitMeadow", art)) {
        expect(Number.isInteger(placement.pieceIndex)).toBe(true)
        expect(placement.pieceIndex).toBeGreaterThanOrEqual(0)
        expect(placement.pieceIndex).toBeLessThan(art.obstacles.length)
        expect(typeof placement.flipX).toBe("boolean")
      }
    }
  })

  it.each(MEADOW_STAGE_NUMBERS)(
    "keeps every shape OBSTACLE_MIN_GAP_PX from the field edge and from every other shape (SC-004), stage %i",
    (stage) => {
      const shapes = shapeCentres(stage)
      for (const { centre, piece } of shapes) {
        const { halfWidth, halfHeight } = piece.shape
        expect(centre.x - halfWidth - WORLD_MIN_PX).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP_PX)
        expect(WORLD_MAX_PX - (centre.x + halfWidth)).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP_PX)
        expect(centre.y - halfHeight - WORLD_MIN_PX).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP_PX)
        expect(WORLD_MAX_PX - (centre.y + halfHeight)).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP_PX)
      }
      for (let first = 0; first < shapes.length; first++) {
        for (let second = first + 1; second < shapes.length; second++) {
          const gap = distanceBetweenShapes(
            shapes[first].centre,
            shapes[first].piece,
            shapes[second].centre,
            shapes[second].piece
          )
          expect(gap).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP_PX - 1e-9)
        }
      }
    }
  )

  it.each(MEADOW_STAGE_NUMBERS)("leaves the start area clear (FR-013), stage %i", (stage) => {
    for (const { centre, piece } of shapeCentres(stage)) {
      expect(distanceToShape({ x: 0, y: 0 }, centre, piece)).toBeGreaterThanOrEqual(
        art.startClearRadiusPx - 1e-9
      )
    }
  })

  it("mirrors the shape offset of a flipped placement", () => {
    const offsetPiece: ObstaclePiece = {
      frame: "stones_2",
      weight: 1,
      shape: { offsetX: 7, offsetY: 4, halfWidth: 20, halfHeight: 10, cornerRadius: 10 },
    }
    const out: Point = { x: 0, y: 0 }
    obstacleShapeCentre({ x: 100, y: 200, pieceIndex: 0, flipX: false }, offsetPiece, out)
    expect(out).toEqual({ x: 107, y: 204 })
    obstacleShapeCentre({ x: 100, y: 200, pieceIndex: 0, flipX: true }, offsetPiece, out)
    expect(out).toEqual({ x: 93, y: 204 })
  })

  it("gives some flipped and some unflipped placements", () => {
    const placements = buildObstacleLayout(1, "sunlitMeadow", art)
    expect(placements.some((placement) => placement.flipX)).toBe(true)
    expect(placements.some((placement) => !placement.flipX)).toBe(true)
  })

  it("returns an empty layout for no obstacles or a zero count", () => {
    expect(buildObstacleLayout(1, "sunlitMeadow", { ...art, obstacleCount: 0 })).toEqual([])
    expect(buildObstacleLayout(1, "sunlitMeadow", { ...art, obstacles: [] })).toEqual([])
  })

  it("throws when the grid cannot hold the asked count", () => {
    expect(() => buildObstacleLayout(1, "sunlitMeadow", { ...art, obstacleCount: 5000 })).toThrow(
      /ran out of cells/
    )
  })
})

// The stage-1 E2E points (cypress/support/storage.ts, run-loot.cy.ts, boss-resume.cy.ts,
// connection.cy.ts). Loot offsets are relative to the hero. The fresh run starts at (0, 0); the
// seeded resume run puts the hero at (400, 300).
const FRESH_START: Point = { x: 0, y: 0 }
const RESUME_POINT: Point = { x: 400, y: 300 }
// Every cy.spawnLoot / cmd:debug-spawn-loot offset used by the E2E specs.
const LOOT_OFFSETS: readonly Point[] = [
  { x: 0, y: 0 },
  { x: 60, y: 0 },
  { x: 200, y: 0 },
  { x: 250, y: 0 },
  { x: -400, y: 0 },
  { x: 400, y: 0 },
  { x: 400, y: 300 },
  // run-loot.cy.ts "many items": 16 chests spaced 4 px apart (0..60) on the hero's row.
  ...Array.from({ length: 8 }, (_, index) => ({ x: index * 4, y: 0 })),
]

describe("stage-1 layout and the E2E points", () => {
  const shapes = shapeCentres(1)

  const clearance = (point: Point): number =>
    Math.min(...shapes.map(({ centre, piece }) => distanceToShape(point, centre, piece)))

  it("keeps the resume point (400, 300) clear by the hero's body radius", () => {
    expect(clearance(RESUME_POINT)).toBeGreaterThanOrEqual(HERO_BODY_RADIUS)
  })

  it("keeps the fresh-run start (0, 0) clear by the hero's body radius", () => {
    expect(clearance(FRESH_START)).toBeGreaterThanOrEqual(HERO_BODY_RADIUS)
  })

  it.each([
    ["the fresh-run start", FRESH_START],
    ["the resume point", RESUME_POINT],
  ])("keeps every E2E loot point around %s clear by DROP_CLEARANCE_PX", (_name, origin) => {
    for (const offset of LOOT_OFFSETS) {
      const point = { x: origin.x + offset.x, y: origin.y + offset.y }
      expect(clearance(point), `loot at (${point.x}, ${point.y})`).toBeGreaterThanOrEqual(
        DROP_CLEARANCE_PX
      )
    }
  })

  it("keeps the boss-resume arena centre (400, 300) and its boss point (700, 300) clear", () => {
    expect(clearance({ x: 400, y: 300 })).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX)
    expect(clearance({ x: 700, y: 300 })).toBeGreaterThanOrEqual(DROP_CLEARANCE_PX)
  })
})

// Feature 022 T012 (FR-009, FR-011, FR-012, SC-002, SC-003; research R12): the slice B layout rules
// hold on every look. Verification only: the cases above stay as they are for the meadow.
const lookArt = (lookId: LookId): LookArt => {
  const art = LOOKS[lookId].art
  if (art === null) throw new Error(`The look ${lookId} has art`)
  return art
}

const stageNumbersOf = (lookId: LookId): number[] =>
  STAGES.filter((stage) => stage.lookId === lookId).map((stage) => stage.stageNumber)

const lookShapeCentres = (
  lookId: LookId,
  stageNumber: number
): { centre: Point; piece: ObstaclePiece }[] => {
  const art = lookArt(lookId)
  return buildObstacleLayout(stageNumber, lookId, art).map((placement) => {
    const centre: Point = { x: 0, y: 0 }
    const piece = art.obstacles[placement.pieceIndex]
    obstacleShapeCentre(placement, piece, centre)
    return { centre, piece }
  })
}

describe.each([...LOOK_IDS])("obstacle layout rules on %s (feature 022)", (lookId) => {
  const art = lookArt(lookId)
  const stageNumbers = stageNumbersOf(lookId)

  it("covers ten stages", () => {
    expect(stageNumbers).toHaveLength(10)
  })

  it("returns exactly obstacleCount placements with valid piece indexes on every stage (FR-011)", () => {
    expect(art.obstacleCount).toBeGreaterThan(0)
    for (const stageNumber of stageNumbers) {
      const placements = buildObstacleLayout(stageNumber, lookId, art)
      expect(placements).toHaveLength(art.obstacleCount)
      for (const placement of placements) {
        expect(Number.isInteger(placement.pieceIndex)).toBe(true)
        expect(placement.pieceIndex).toBeGreaterThanOrEqual(0)
        expect(placement.pieceIndex).toBeLessThan(art.obstacles.length)
        expect(typeof placement.flipX).toBe("boolean")
      }
    }
  })

  it("is the same for the same inputs, ten calls (SC-003)", () => {
    for (const stageNumber of stageNumbers) {
      const first = buildObstacleLayout(stageNumber, lookId, art)
      for (let run = 0; run < 10; run++) {
        expect(buildObstacleLayout(stageNumber, lookId, art)).toEqual(first)
      }
    }
  })

  it("keeps every shape OBSTACLE_MIN_GAP_PX from the field edge and from every other shape", () => {
    for (const stageNumber of stageNumbers) {
      const shapes = lookShapeCentres(lookId, stageNumber)
      for (const { centre, piece } of shapes) {
        const { halfWidth, halfHeight } = piece.shape
        expect(centre.x - halfWidth - WORLD_MIN_PX).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP_PX)
        expect(WORLD_MAX_PX - (centre.x + halfWidth)).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP_PX)
        expect(centre.y - halfHeight - WORLD_MIN_PX).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP_PX)
        expect(WORLD_MAX_PX - (centre.y + halfHeight)).toBeGreaterThanOrEqual(OBSTACLE_MIN_GAP_PX)
      }
      for (let first = 0; first < shapes.length; first++) {
        for (let second = first + 1; second < shapes.length; second++) {
          const gap = distanceBetweenShapes(
            shapes[first].centre,
            shapes[first].piece,
            shapes[second].centre,
            shapes[second].piece
          )
          expect(gap, `stage ${stageNumber}, shapes ${first} and ${second}`).toBeGreaterThanOrEqual(
            OBSTACLE_MIN_GAP_PX - 1e-9
          )
        }
      }
    }
  })

  it("leaves the start area clear on every stage", () => {
    for (const stageNumber of stageNumbers) {
      for (const { centre, piece } of lookShapeCentres(lookId, stageNumber)) {
        expect(distanceToShape({ x: 0, y: 0 }, centre, piece)).toBeGreaterThanOrEqual(
          art.startClearRadiusPx - 1e-9
        )
      }
    }
  })

  // The Cypress fixtures play only stage 1 (research R12); the spec's edge case also covers the
  // first stage of every look, so the same points are checked on stages 2 to 5.
  it("keeps the resume point (400, 300) clear by the hero's body radius on the first stage", () => {
    const shapes = lookShapeCentres(lookId, stageNumbers[0])
    const clearance = Math.min(
      ...shapes.map(({ centre, piece }) => distanceToShape(RESUME_POINT, centre, piece))
    )
    expect(clearance).toBeGreaterThanOrEqual(HERO_BODY_RADIUS)
  })

  it.each([
    ["the fresh-run start", FRESH_START],
    ["the resume point", RESUME_POINT],
  ])(
    "keeps every E2E loot point around %s clear by DROP_CLEARANCE_PX on the first stage",
    (_name, origin) => {
      const shapes = lookShapeCentres(lookId, stageNumbers[0])
      for (const offset of LOOT_OFFSETS) {
        const point = { x: origin.x + offset.x, y: origin.y + offset.y }
        const clearance = Math.min(
          ...shapes.map(({ centre, piece }) => distanceToShape(point, centre, piece))
        )
        expect(clearance, `loot at (${point.x}, ${point.y})`).toBeGreaterThanOrEqual(
          DROP_CLEARANCE_PX
        )
      }
    }
  )
})
