import { describe, it, expect } from "vitest"
import {
  createObstacleField,
  firstObstacleHit,
  isInsideObstacle,
  obstacleOverlapsCircle,
  pushOutOfObstacles,
  resolveDropPoint,
  resolveMove,
  setArenaState,
  steerAroundObstacles,
} from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import { buildObstacleLayout } from "@/data/obstacleLayout.rules"
import type { ObstaclePlacement } from "@/data/obstacleLayout.rules"
import {
  CROWD_RADIUS_PX,
  ELITE_CROWD_RADIUS_MULTIPLIER,
  HERO_BODY_RADIUS,
} from "@/data/crowd.config"
import { ENEMY_ARCHETYPE_STATS, ENEMY_TRAITS } from "@/data/enemies.config"
import {
  DROP_CLEARANCE_PX,
  LOOKS,
  LOOK_IDS,
  OBSTACLE_MIN_GAP_PX,
  OBSTACLE_MIN_HALF_THICKNESS_PX,
  OBSTACLE_QUERY_MARGIN_PX,
} from "@/data/stageLooks.config"
import { STAGES } from "@/data/stages.config"
import { WORLD_MAX_PX } from "@/data/world.config"
import { BASE_CHARACTER_STATS } from "@/types/character"
import type { LookId, ObstaclePiece } from "@/types/stageLooks"

// Feature 021 T006 (FR-005..FR-008 rules, FR-012 state, FR-014 drop point, FR-022, SC-002, SC-008;
// contracts/obstacle-rules.md "obstacleCollision.rules.ts"; research R3, R4): the pure collision
// rules of the obstacle field.

interface Point {
  x: number
  y: number
}

const shapePiece = (
  halfWidth: number,
  halfHeight: number,
  cornerRadius: number
): ObstaclePiece => ({
  frame: "test",
  weight: 1,
  shape: { offsetX: 0, offsetY: 0, halfWidth, halfHeight, cornerRadius },
})

const CIRCLE = shapePiece(20, 20, 20)
const PILL = shapePiece(40, 12, 12)
const BOX = shapePiece(20, 15, 4)

/** A field of pieces at the given positions (frame centre = shape centre, no flip). */
const fieldOf = (
  entries: readonly { piece: ObstaclePiece; x: number; y: number }[]
): ObstacleField => {
  const pieces = entries.map((entry) => entry.piece)
  const layout: ObstaclePlacement[] = entries.map((entry, index) => ({
    x: entry.x,
    y: entry.y,
    pieceIndex: index,
    flipX: false,
  }))
  return createObstacleField(layout, pieces)
}

const boxField = (): ObstacleField => fieldOf([{ piece: BOX, x: 0, y: 0 }])

const meadowArt = () => {
  const art = LOOKS.sunlitMeadow.art
  if (art === null) throw new Error("The meadow has art")
  return art
}

const lookArt = (lookId: LookId) => {
  const art = LOOKS[lookId].art
  if (art === null) throw new Error(`The look ${lookId} has art`)
  return art
}

// Feature 022 T013 (FR-009, SC-002; research R12): the stage-1 cases run on the first stage of every
// look (stages 1 to 5), and the walker, chase-step and lone-enemy cases also on a hand-built field
// per look.
const firstStageNumberOf = (lookId: LookId): number => {
  const stage = STAGES.find((candidate) => candidate.lookId === lookId)
  if (stage === undefined) throw new Error(`No stage has the look ${lookId}`)
  return stage.stageNumber
}

const lookStageField = (lookId: LookId): ObstacleField => {
  const art = lookArt(lookId)
  return createObstacleField(
    buildObstacleLayout(firstStageNumberOf(lookId), lookId, art),
    art.obstacles
  )
}

/**
 * One placement of every obstacle piece of a look, unflipped and flipped, on a square grid spaced
 * OBSTACLE_MIN_GAP_PX + 200 px beyond the widest shape (a weighted pick of 32 may miss a piece).
 */
const handBuiltField = (lookId: LookId): ObstacleField => {
  const art = lookArt(lookId)
  const widestReach = Math.max(
    ...art.obstacles.map(({ shape }) =>
      Math.max(
        Math.abs(shape.offsetX) + shape.halfWidth,
        Math.abs(shape.offsetY) + shape.halfHeight
      )
    )
  )
  const pitch = 2 * widestReach + OBSTACLE_MIN_GAP_PX + 200
  const placementCount = art.obstacles.length * 2
  const columns = Math.ceil(Math.sqrt(placementCount))
  const rows = Math.ceil(placementCount / columns)
  const layout: ObstaclePlacement[] = []
  for (let pieceIndex = 0; pieceIndex < art.obstacles.length; pieceIndex++) {
    for (const flipX of [false, true]) {
      const slot = layout.length
      layout.push({
        x: ((slot % columns) - (columns - 1) / 2) * pitch,
        y: (Math.floor(slot / columns) - (rows - 1) / 2) * pitch,
        pieceIndex,
        flipX,
      })
    }
  }
  return createObstacleField(layout, art.obstacles)
}

/** The first-stage layout of each look: [name, field factory]. */
const LAYOUT_FIELD_CASES: [string, () => ObstacleField][] = LOOK_IDS.map((lookId) => [
  `${lookId} stage ${firstStageNumberOf(lookId)}`,
  () => lookStageField(lookId),
])

/** The layout cases plus the hand-built field of each look. */
const ALL_FIELD_CASES: [string, () => ObstacleField][] = [
  ...LAYOUT_FIELD_CASES,
  ...LOOK_IDS.map((lookId): [string, () => ObstacleField] => [
    `${lookId} hand-built field`,
    () => handBuiltField(lookId),
  ]),
]

const scratch = (): Point => ({ x: 0, y: 0 })

describe("pushOutOfObstacles", () => {
  // BOX: inner half sizes (16, 11), corner radius 4; a radius-10 circle needs 14 px to the inner box.
  const RADIUS = 10
  const REACH = 4 + RADIUS

  it.each([
    ["right", 25, 0, 16 + REACH, 0],
    ["left", -25, 0, -(16 + REACH), 0],
    ["top", 0, -18, 0, -(11 + REACH)],
    ["bottom", 0, 18, 0, 11 + REACH],
  ])("pushes a circle out through the %s side to cornerRadius + radius", (_side, x, y, ex, ey) => {
    const out = scratch()
    expect(pushOutOfObstacles(boxField(), x, y, RADIUS, out)).toBe(true)
    expect(out.x).toBeCloseTo(ex, 6)
    expect(out.y).toBeCloseTo(ey, 6)
  })

  it.each([
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ])("pushes a circle out of the corner (%i, %i) along the corner's normal", (signX, signY) => {
    const out = scratch()
    const cornerX = signX * 16
    const cornerY = signY * 11
    expect(
      pushOutOfObstacles(boxField(), cornerX + signX * 6, cornerY + signY * 4, RADIUS, out)
    ).toBe(true)
    expect(Math.hypot(out.x - cornerX, out.y - cornerY)).toBeCloseTo(REACH, 6)
    // The direction from the inner corner is kept (6 : 4).
    expect((out.x - cornerX) * signX * 4).toBeCloseTo((out.y - cornerY) * signY * 6, 6)
  })

  it("lets a centre inside the inner box leave through the nearest side", () => {
    const out = scratch()
    expect(pushOutOfObstacles(boxField(), 2, 5, RADIUS, out)).toBe(true)
    expect(out.x).toBeCloseTo(2, 6)
    expect(out.y).toBeCloseTo(11 + REACH, 6)
    expect(pushOutOfObstacles(boxField(), 12, 0, RADIUS, out)).toBe(true)
    expect(out.x).toBeCloseTo(16 + REACH, 6)
    expect(out.y).toBeCloseTo(0, 6)
  })

  it("leaves a circle shape through any side from its exact centre", () => {
    const out = scratch()
    const field = fieldOf([{ piece: CIRCLE, x: 100, y: 100 }])
    expect(pushOutOfObstacles(field, 100, 100, RADIUS, out)).toBe(true)
    expect(Math.hypot(out.x - 100, out.y - 100)).toBeCloseTo(20 + RADIUS, 6)
  })

  it("lands exactly at cornerRadius + radius around a circle and a pill", () => {
    const out = scratch()
    const circle = fieldOf([{ piece: CIRCLE, x: 0, y: 0 }])
    expect(pushOutOfObstacles(circle, 15, 0, RADIUS, out)).toBe(true)
    expect(out.x).toBeCloseTo(20 + RADIUS, 6)
    const pill = fieldOf([{ piece: PILL, x: 0, y: 0 }])
    expect(pushOutOfObstacles(pill, 10, 14, RADIUS, out)).toBe(true)
    expect(out.y).toBeCloseTo(12 + RADIUS, 6)
    expect(out.x).toBeCloseTo(10, 6)
  })

  it("keeps the tangential part of a move into a flat side (slide)", () => {
    const out = scratch()
    // From (33, 0) a 45 degree step of (-7, 7) ends at (26, 7): inside by 4; the push-out is along x.
    expect(pushOutOfObstacles(boxField(), 26, 7, RADIUS, out)).toBe(true)
    expect(out.x).toBeCloseTo(30, 6)
    expect(out.y).toBeCloseTo(7, 6)
  })

  it("returns false and copies the input for a point outside every obstacle", () => {
    const out = scratch()
    expect(pushOutOfObstacles(boxField(), 100, 100, RADIUS, out)).toBe(false)
    expect(out).toEqual({ x: 100, y: 100 })
  })

  it("returns false and copies the input for a point outside the field", () => {
    const out = scratch()
    expect(pushOutOfObstacles(boxField(), 5000, -5000, RADIUS, out)).toBe(false)
    expect(out).toEqual({ x: 5000, y: -5000 })
    expect(pushOutOfObstacles(boxField(), -WORLD_MAX_PX - 1, 0, RADIUS, out)).toBe(false)
  })

  it("does not move a circle that only touches the surface", () => {
    const out = scratch()
    expect(pushOutOfObstacles(boxField(), 16 + REACH, 0, RADIUS, out)).toBe(false)
  })

  it("ignores inactive obstacles", () => {
    const field = boxField()
    field.active[0] = 0
    const out = scratch()
    expect(pushOutOfObstacles(field, 2, 5, RADIUS, out)).toBe(false)
    expect(out).toEqual({ x: 2, y: 5 })
    expect(isInsideObstacle(field, 2, 5, RADIUS)).toBe(false)
  })

  it.each(LAYOUT_FIELD_CASES)(
    "resolves the layout's every shape from its centre, %s",
    (_name, makeField) => {
      const field = makeField()
      const out = scratch()
      for (let index = 0; index < field.count; index++) {
        const centreX = field.centreX[index]
        const centreY = field.centreY[index]
        expect(pushOutOfObstacles(field, centreX, centreY, HERO_BODY_RADIUS, out)).toBe(true)
        expect(isInsideObstacle(field, out.x, out.y, HERO_BODY_RADIUS)).toBe(false)
      }
    }
  )

  it("sends a centre-inside point out through the nearest side of the elite wedge case (two shapes)", () => {
    // Two circles exactly OBSTACLE_MIN_GAP_PX apart; an elite pushed into the middle ends outside both.
    const eliteRadius = (CROWD_RADIUS_PX - 2) * largestLookScale * ELITE_CROWD_RADIUS_MULTIPLIER
    const field = fieldOf([
      { piece: CIRCLE, x: 0, y: 0 },
      { piece: CIRCLE, x: 40 + OBSTACLE_MIN_GAP_PX, y: 0 },
    ])
    const out = scratch()
    for (const offsetY of [0, 3, -3, 10]) {
      const startX = 20 + OBSTACLE_MIN_GAP_PX / 2
      pushOutOfObstacles(field, startX, offsetY, eliteRadius, out)
      expect(isInsideObstacle(field, out.x, out.y, eliteRadius)).toBe(false)
    }
  })
})

const largestLookScale = Math.max(
  ...Object.entries(ENEMY_TRAITS)
    .filter(([archetype]) => archetype !== "boss")
    .map(([, traits]) => traits.look.scale)
)
const ELITE_RADIUS = (CROWD_RADIUS_PX - 2) * largestLookScale * ELITE_CROWD_RADIUS_MULTIPLIER

describe("obstacleOverlapsCircle and setArenaState", () => {
  const threeField = (): ObstacleField =>
    fieldOf([
      { piece: CIRCLE, x: 0, y: 0 },
      { piece: BOX, x: 300, y: 0 },
      { piece: PILL, x: 1000, y: 0 },
    ])

  it("tells which obstacles a circle overlaps", () => {
    const field = threeField()
    expect(obstacleOverlapsCircle(field, 0, 0, 0, 100)).toBe(true)
    expect(obstacleOverlapsCircle(field, 1, 0, 0, 100)).toBe(false)
    expect(obstacleOverlapsCircle(field, 1, 0, 0, 400)).toBe(true)
  })

  it("deactivates exactly the overlapping obstacles on close and restores them on open", () => {
    const field = threeField()
    expect(setArenaState(field, true, 0, 0, 400)).toBe(2)
    expect(Array.from(field.active)).toEqual([0, 0, 1])
    // A second close changes nothing.
    expect(setArenaState(field, true, 0, 0, 400)).toBe(0)
    expect(setArenaState(field, false, 0, 0, 400)).toBe(2)
    expect(Array.from(field.active)).toEqual([1, 1, 1])
  })

  it("never changes obstacles outside the circle", () => {
    const field = threeField()
    setArenaState(field, true, 0, 0, 100)
    expect(Array.from(field.active)).toEqual([0, 1, 1])
    setArenaState(field, false, 0, 0, 100)
    expect(Array.from(field.active)).toEqual([1, 1, 1])
  })
})

describe("firstObstacleHit", () => {
  // BOX at the origin, a radius-5 circle: the grown right face is at x = 16 + 4 + 5 = 25.
  const RADIUS = 5
  const hit = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius = RADIUS,
    field = boxField()
  ) => {
    const out = scratch()
    const result = firstObstacleHit(field, x0, y0, x1, y1, radius, out)
    return { result, out }
  }

  it("hits a straight approach at the shape boundary grown by the radius", () => {
    const { result, out } = hit(100, 0, 0, 0)
    expect(result).toBe(true)
    expect(out.x).toBeCloseTo(25, 1)
    expect(out.y).toBeCloseTo(0, 6)
  })

  it("misses a grazing pass", () => {
    expect(hit(100, 21, -100, 21).result).toBe(false)
    expect(hit(100, 19, -100, 19).result).toBe(true)
  })

  it("hits a corner at the corner circle", () => {
    const { result, out } = hit(60, 55, 16, 11)
    expect(result).toBe(true)
    expect(Math.hypot(out.x - 16, out.y - 11)).toBeCloseTo(4 + RADIUS, 1)
  })

  it("hits at the start when the start is inside", () => {
    const { result, out } = hit(0, 0, 100, 0)
    expect(result).toBe(true)
    expect(out).toEqual({ x: 0, y: 0 })
  })

  it("does not hit a segment that ends exactly before the shape", () => {
    expect(hit(100, 0, 25, 0).result).toBe(false)
  })

  it("does not hit a zero-length segment outside, and hits one inside", () => {
    expect(hit(100, 0, 100, 0).result).toBe(false)
    const { result, out } = hit(2, 2, 2, 2)
    expect(result).toBe(true)
    expect(out).toEqual({ x: 2, y: 2 })
  })

  it("does not hit an inactive obstacle", () => {
    const field = boxField()
    field.active[0] = 0
    expect(hit(100, 0, 0, 0, RADIUS, field).result).toBe(false)
  })

  it("hits the first of two obstacles on a 1,200 px segment across several cells (lightning)", () => {
    const field = fieldOf([
      { piece: BOX, x: 800, y: 0 },
      { piece: BOX, x: 300, y: 0 },
    ])
    const { result, out } = hit(0, 0, 1200, 0, 0, field)
    expect(result).toBe(true)
    // The nearest box's left face: 300 - (16 + 4).
    expect(out.x).toBeCloseTo(280, 1)
  })

  it("hits the first obstacle along a diagonal across the field, whatever the order in the data", () => {
    const field = fieldOf([
      { piece: CIRCLE, x: -600, y: -600 },
      { piece: CIRCLE, x: 0, y: 0 },
      { piece: CIRCLE, x: 500, y: 500 },
    ])
    const { result, out } = hit(-1200, -1200, 1200, 1200, 0, field)
    expect(result).toBe(true)
    expect(Math.hypot(out.x + 600, out.y + 600)).toBeCloseTo(20, 1)
  })

  it("handles a segment that starts or ends outside the field", () => {
    const field = fieldOf([{ piece: BOX, x: 1400, y: 0 }])
    const { result, out } = hit(4000, 0, 0, 0, 0, field)
    expect(result).toBe(true)
    expect(out.x).toBeCloseTo(1420, 1)
    expect(hit(4000, 500, 5000, 500, 0, field).result).toBe(false)
  })

  it("never reports a hit that lies beyond the segment", () => {
    expect(hit(100, 0, 60, 0).result).toBe(false)
  })
})

describe("resolveMove", () => {
  const THIN = shapePiece(20, OBSTACLE_MIN_HALF_THICKNESS_PX, 5)
  const thinField = (): ObstacleField => fieldOf([{ piece: THIN, x: 0, y: 0 }])

  it("behaves as pushOutOfObstacles for a short step", () => {
    const field = boxField()
    const moved = scratch()
    const pushed = scratch()
    expect(resolveMove(field, 33, 0, 26, 7, 10, moved)).toBe(true)
    pushOutOfObstacles(field, 26, 7, 10, pushed)
    expect(moved).toEqual(pushed)
    expect(moved.x).toBeCloseTo(30, 6)
    expect(moved.y).toBeCloseTo(7, 6)
  })

  it("returns false and the target for a free step", () => {
    const out = scratch()
    expect(resolveMove(boxField(), 100, 100, 104, 103, 10, out)).toBe(false)
    expect(out).toEqual({ x: 104, y: 103 })
  })

  it.each([40, 60])(
    "stops a %i px step straight through the thinnest shape before it",
    (stepLength) => {
      const out = scratch()
      const radius = HERO_BODY_RADIUS
      const startY = -(OBSTACLE_MIN_HALF_THICKNESS_PX + radius + 5)
      const targetY = startY + stepLength
      expect(resolveMove(thinField(), 0, startY, 0, targetY, radius, out)).toBe(true)
      expect(out.y).toBeLessThanOrEqual(-(OBSTACLE_MIN_HALF_THICKNESS_PX + radius) + 1e-6)
      expect(out.x).toBeCloseTo(0, 6)
      expect(isInsideObstacle(thinField(), out.x, out.y, radius)).toBe(false)
    }
  )

  it("puts a move that starts inside outside", () => {
    const out = scratch()
    expect(resolveMove(thinField(), 0, 0, 1, 0, HERO_BODY_RADIUS, out)).toBe(true)
    expect(isInsideObstacle(thinField(), out.x, out.y, HERO_BODY_RADIUS)).toBe(false)
  })

  it("leaves an elite pushed between two shapes exactly OBSTACLE_MIN_GAP_PX apart outside both", () => {
    const field = fieldOf([
      { piece: CIRCLE, x: 0, y: 0 },
      { piece: CIRCLE, x: 40 + OBSTACLE_MIN_GAP_PX, y: 0 },
    ])
    const out = scratch()
    const middleX = 20 + OBSTACLE_MIN_GAP_PX / 2
    for (const offsetY of [0, 4, -4]) {
      resolveMove(field, middleX - 3, offsetY, middleX, offsetY, ELITE_RADIUS, out)
      expect(isInsideObstacle(field, out.x, out.y, ELITE_RADIUS)).toBe(false)
    }
  })

  it("keeps the tangential part of a long angled step from a resting contact (slide)", () => {
    const field = boxField()
    const out = scratch()
    // Resting against the right side (x = 20 + radius), pressing in at an angle with a step of
    // about 17 px: longer than OBSTACLE_MIN_HALF_THICKNESS_PX, as at a frame time over 45 ms.
    expect(resolveMove(field, 30, 0, 15, 8, 10, out)).toBe(true)
    expect(out.x).toBeCloseTo(30, 3)
    expect(out.y).toBeCloseTo(8, 3)
    // A very long press (a charge) still slides the whole tangential distance and stays outside.
    expect(resolveMove(field, 30, -10, 0, 70, 10, out)).toBe(true)
    expect(isInsideObstacle(field, out.x, out.y, 10)).toBe(false)
    expect(out.y).toBeGreaterThan(30)
  })

  it("returns false for a zero-length step outside every obstacle", () => {
    const out = scratch()
    expect(resolveMove(boxField(), 100, 100, 100, 100, 10, out)).toBe(false)
    expect(out).toEqual({ x: 100, y: 100 })
  })
})

describe("SC-002: walkers never end a step inside or on the far side", () => {
  it("keeps radius and margin consistent", () => {
    expect(HERO_BODY_RADIUS).toBeLessThanOrEqual(OBSTACLE_QUERY_MARGIN_PX)
    expect(ELITE_RADIUS).toBeLessThanOrEqual(OBSTACLE_QUERY_MARGIN_PX)
  })

  it.each(ALL_FIELD_CASES)(
    "holds over more than 10,000 steps from 64 directions at hero and enemy speeds, %s",
    (_name, makeField) => {
      const field = makeField()
      const heroSpeed = BASE_CHARACTER_STATS.moveSpeed
      const fastestEnemySpeed = Math.max(
        ...Object.values(ENEMY_ARCHETYPE_STATS).map((stats) => stats.moveSpeed)
      )
      const walkers = [
        { radius: HERO_BODY_RADIUS, speed: heroSpeed },
        { radius: HERO_BODY_RADIUS, speed: fastestEnemySpeed },
        { radius: ELITE_RADIUS, speed: heroSpeed },
        { radius: ELITE_RADIUS, speed: fastestEnemySpeed },
      ]
      // Frame deltas up to 200 ms (Phaser's fps.min cap), cycling through the common sizes.
      const frameDeltasMs = [16.7, 33.3, 100, 200]
      const DIRECTIONS = 64
      const STEPS_PER_WALKER = 6
      const position = scratch()
      const resolved = scratch()
      const hit = scratch()
      let steps = 0
      let endedInside = 0
      let endedOnFarSide = 0

      for (const { radius, speed } of walkers) {
        for (let obstacle = 0; obstacle < field.count; obstacle++) {
          const centreX = field.centreX[obstacle]
          const centreY = field.centreY[obstacle]
          const reach =
            field.innerHalfWidth[obstacle] +
            field.innerHalfHeight[obstacle] +
            field.cornerRadius[obstacle]
          for (let direction = 0; direction < DIRECTIONS; direction++) {
            const angle = (direction / DIRECTIONS) * Math.PI * 2
            const awayX = Math.cos(angle)
            const awayY = Math.sin(angle)
            position.x = centreX + awayX * (reach + radius + 80)
            position.y = centreY + awayY * (reach + radius + 80)
            if (Math.abs(position.x) > WORLD_MAX_PX || Math.abs(position.y) > WORLD_MAX_PX) continue
            if (isInsideObstacle(field, position.x, position.y, radius)) continue

            for (let step = 0; step < STEPS_PER_WALKER; step++) {
              const deltaMs = frameDeltasMs[(step + direction) % frameDeltasMs.length]
              const stepLength = (speed * deltaMs) / 1000
              const targetX = position.x - awayX * stepLength
              const targetY = position.y - awayY * stepLength
              resolveMove(field, position.x, position.y, targetX, targetY, radius, resolved)
              // The actor's centre never crosses a shape, whatever the slide did (a slide may
              // legitimately end past the shape's centre line, so "far side" is read from the path).
              if (firstObstacleHit(field, position.x, position.y, resolved.x, resolved.y, 0, hit)) {
                endedOnFarSide++
              }
              position.x = resolved.x
              position.y = resolved.y
              steps++
              if (isInsideObstacle(field, position.x, position.y, radius)) endedInside++
            }
          }
        }
      }

      expect(steps).toBeGreaterThan(10_000)
      expect(endedInside).toBe(0)
      expect(endedOnFarSide).toBe(0)
    }
  )
})

describe("FR-022: a point far from every obstacle reads no obstacle", () => {
  /** Counts the numeric-index reads of a typed array. */
  const counting = <T extends Float32Array | Uint8Array>(array: T, counter: { reads: number }): T =>
    new Proxy(array, {
      get(target, property) {
        if (typeof property === "string" && /^\d+$/.test(property)) counter.reads++
        const value = Reflect.get(target, property) as unknown
        return typeof value === "function" ? value.bind(target) : value
      },
    })

  it("reads no shape data for a point in an empty cell, whatever the obstacle count", () => {
    const entries: { piece: ObstaclePiece; x: number; y: number }[] = []
    // 200 obstacles packed into the left part of the field.
    for (let index = 0; index < 200; index++) {
      entries.push({
        piece: CIRCLE,
        x: -1400 + (index % 20) * 60,
        y: -1400 + Math.floor(index / 20) * 60,
      })
    }
    const field = fieldOf(entries)
    const counter = { reads: 0 }
    field.centreX = counting(field.centreX, counter)
    field.centreY = counting(field.centreY, counter)
    field.innerHalfWidth = counting(field.innerHalfWidth, counter)
    field.innerHalfHeight = counting(field.innerHalfHeight, counter)
    field.cornerRadius = counting(field.cornerRadius, counter)
    field.active = counting(field.active, counter)

    const out = scratch()
    expect(pushOutOfObstacles(field, 1400, 1400, HERO_BODY_RADIUS, out)).toBe(false)
    expect(isInsideObstacle(field, 1400, 1400, HERO_BODY_RADIUS)).toBe(false)
    expect(resolveMove(field, 1400, 1400, 1404, 1404, HERO_BODY_RADIUS, out)).toBe(false)
    expect(counter.reads).toBe(0)

    // The proxy does count reads where obstacles are.
    pushOutOfObstacles(field, -1400, -1400, HERO_BODY_RADIUS, out)
    expect(counter.reads).toBeGreaterThan(0)
  })
})

describe("resolveDropPoint", () => {
  it.each(LAYOUT_FIELD_CASES)(
    "lands at least DROP_CLEARANCE_PX outside every shape, %s",
    (_name, makeField) => {
      const field = makeField()
      const out = scratch()
      for (let index = 0; index < field.count; index++) {
        expect(resolveDropPoint(field, field.centreX[index], field.centreY[index], out)).toBe(true)
        // A circle of radius 0 at the drop point, with the clearance as the distance to the shape.
        expect(isInsideObstacle(field, out.x, out.y, DROP_CLEARANCE_PX - 0.02)).toBe(false)
      }
    }
  )

  it("keeps a free point where it is", () => {
    const out = scratch()
    expect(resolveDropPoint(boxField(), 400, 400, out)).toBe(false)
    expect(out).toEqual({ x: 400, y: 400 })
  })

  it("pushes a point just outside a shape's surface out to the clearance", () => {
    const out = scratch()
    expect(resolveDropPoint(boxField(), 21, 0, out)).toBe(true)
    expect(out.x).toBeCloseTo(16 + 4 + DROP_CLEARANCE_PX, 6)
  })
})

describe("createObstacleField", () => {
  it("starts with every obstacle active and the shapes from the placements", () => {
    const field = lookStageField("sunlitMeadow")
    expect(field.count).toBe(meadowArt().obstacleCount)
    expect(Array.from(field.active)).toEqual(new Array(field.count).fill(1))
    for (let index = 0; index < field.count; index++) {
      expect(field.cornerRadius[index]).toBeGreaterThan(0)
      expect(field.innerHalfWidth[index]).toBeGreaterThanOrEqual(0)
      expect(field.innerHalfHeight[index]).toBeGreaterThanOrEqual(0)
    }
  })

  it("mirrors the shape of a flipped placement", () => {
    const piece: ObstaclePiece = {
      frame: "test",
      weight: 1,
      shape: { offsetX: 6, offsetY: 2, halfWidth: 20, halfHeight: 12, cornerRadius: 6 },
    }
    const field = createObstacleField(
      [
        { x: 100, y: 100, pieceIndex: 0, flipX: false },
        { x: 300, y: 100, pieceIndex: 0, flipX: true },
      ],
      [piece]
    )
    expect(field.centreX[0]).toBe(106)
    expect(field.centreX[1]).toBe(294)
    expect(field.centreY[0]).toBe(102)
  })

  it("builds an empty field for an empty layout", () => {
    const field = createObstacleField([], [])
    expect(field.count).toBe(0)
    const out = scratch()
    expect(pushOutOfObstacles(field, 0, 0, 10, out)).toBe(false)
    expect(firstObstacleHit(field, 0, 0, 100, 100, 5, out)).toBe(false)
  })
})

// Feature 021 T025 (FR-006, SC-009; research R14; contracts/obstacle-rules.md "steerAroundObstacles").
describe("steerAroundObstacles", () => {
  // BOX: inner rectangle 16 x 11, corner radius 4. A radius-10 circle rests 14 px from the inner edge.
  const RADIUS = 10
  const FAR_X = 0
  const FAR_Y = 300

  /** A step of 2 px straight down into the box's top: resolved y -25, lost 1 px (the steer moves 2 px along the edge). */
  const headOn = (
    x: number,
    targetX: number,
    side: number,
    field: ObstacleField = boxField()
  ): { side: number; out: Point; resolved: Point } => {
    const resolved = scratch()
    resolveMove(field, x, -26, x, -24, RADIUS, resolved)
    const out = scratch()
    const used = steerAroundObstacles(
      field,
      x,
      -26,
      resolved.x,
      resolved.y,
      x,
      -24,
      RADIUS,
      targetX,
      FAR_Y,
      side,
      out
    )
    return { side: used, out, resolved }
  }

  it("moves a head-on step along the edge by the full step and ends outside", () => {
    const field = boxField()
    const { side, out, resolved } = headOn(0, FAR_X, 0, field)

    expect(resolved.y).toBeCloseTo(-25, 3)
    expect(side).toBe(1)
    expect(out.x).toBeCloseTo(2, 3)
    expect(out.y).toBeCloseTo(-26, 3)
    expect(isInsideObstacle(field, out.x, out.y, RADIUS)).toBe(false)
  })

  it("takes the side of the enemy's own offset when the hero is straight behind the centre", () => {
    expect(headOn(-3, FAR_X, 0).side).toBe(-1)
    expect(headOn(-3, FAR_X, 0).out.x).toBeCloseTo(-5, 3)
    expect(headOn(3, FAR_X, 0).side).toBe(1)
    expect(headOn(3, FAR_X, 0).out.x).toBeCloseTo(5, 3)
    expect(headOn(0, FAR_X, 0).side).toBe(1)
  })

  it("takes the side nearer the hero when the hero is off to one side", () => {
    const toLeft = headOn(0, -50, 0)
    expect(toLeft.side).toBe(-1)
    expect(toLeft.out.x).toBeCloseTo(-2, 3)
    const toRight = headOn(0, 50, 0)
    expect(toRight.side).toBe(1)
    expect(toRight.out.x).toBeCloseTo(2, 3)
  })

  it("keeps a kept side while the hero is within the slack, and re-picks it beyond", () => {
    // BOX inner half-extent along the tangent is 16; the slack is 16 + 8 = 24 px.
    const kept = headOn(0, -20, 1)
    expect(kept.side).toBe(1)
    expect(kept.out.x).toBeCloseTo(2, 3)
    expect(headOn(0, 20, -1).side).toBe(-1)
    const repickedLeft = headOn(0, -50, 1)
    expect(repickedLeft.side).toBe(-1)
    expect(repickedLeft.out.x).toBeCloseTo(-2, 3)
    expect(headOn(0, 50, -1).side).toBe(1)
  })

  it("does not freeze on a wide face when the hero stopped on the other side of the kept side", () => {
    // Regression: box 60 x 15 (corner 4), radius 18, speed 70, kept side +1, hero 150 px below.
    const wide = shapePiece(60, 15, 4)
    const wideRadius = 18
    const stepLength = 70 / 60
    const offsets = [-46, -50, -55, -60, -64, -70, -80, -90, -100, -106, -110, -120]
    for (const heroOffset of offsets) {
      const field = fieldOf([{ piece: wide, x: 0, y: 0 }])
      const hero = { x: heroOffset, y: 150 }
      const position = { x: 40, y: -33 }
      const resolved = scratch()
      const steered = scratch()
      let side = 1
      let reached = false
      for (let frame = 0; frame < 60 * 20 && !reached; frame++) {
        const distance = Math.hypot(hero.x - position.x, hero.y - position.y)
        if (distance <= wideRadius + 20) {
          reached = true
          break
        }
        const toX = position.x + ((hero.x - position.x) / distance) * stepLength
        const toY = position.y + ((hero.y - position.y) / distance) * stepLength
        if (resolveMove(field, position.x, position.y, toX, toY, wideRadius, resolved)) {
          side = steerAroundObstacles(
            field,
            position.x,
            position.y,
            resolved.x,
            resolved.y,
            toX,
            toY,
            wideRadius,
            hero.x,
            hero.y,
            side,
            steered
          )
          position.x = steered.x
          position.y = steered.y
        } else {
          side = 0
          position.x = resolved.x
          position.y = resolved.y
        }
      }
      expect([heroOffset, reached, position]).toEqual([heroOffset, true, position])
    }
  })

  it("changes side at most once while steering along a face with the hero standing still behind its centre", () => {
    const wide = shapePiece(60, 15, 4)
    const wideRadius = 18
    const stepLength = 70 / 60
    for (const heroX of [0, 3, -3, 25, -25, 60, -60]) {
      for (const startX of [-45, -20, 0, 20, 45]) {
        const field = fieldOf([{ piece: wide, x: 0, y: 0 }])
        const hero = { x: heroX, y: 150 }
        const position = { x: startX, y: -33 }
        const resolved = scratch()
        const steered = scratch()
        let side = 0
        let lastSide = 0
        let changes = 0
        for (let frame = 0; frame < 60 * 20; frame++) {
          const distance = Math.hypot(hero.x - position.x, hero.y - position.y)
          if (distance <= wideRadius + 20) break
          const toX = position.x + ((hero.x - position.x) / distance) * stepLength
          const toY = position.y + ((hero.y - position.y) / distance) * stepLength
          if (resolveMove(field, position.x, position.y, toX, toY, wideRadius, resolved)) {
            side = steerAroundObstacles(
              field,
              position.x,
              position.y,
              resolved.x,
              resolved.y,
              toX,
              toY,
              wideRadius,
              hero.x,
              hero.y,
              side,
              steered
            )
            position.x = steered.x
            position.y = steered.y
          } else {
            side = 0
            position.x = resolved.x
            position.y = resolved.y
          }
          if (side !== 0) {
            if (lastSide !== 0 && side !== lastSide) changes++
            lastSide = side
          }
        }
        expect([heroX, startX, changes <= 1]).toEqual([heroX, startX, true])
      }
    }
  })

  it("never moves further than the chase step", () => {
    const field = boxField()
    const out = scratch()
    const resolved = scratch()
    // From (0,-26) a wanted step to (0,-14) is 12 px; the steer moves at most that far.
    resolveMove(field, 0, -26, 0, -14, RADIUS, resolved)
    steerAroundObstacles(field, 0, -26, resolved.x, resolved.y, 0, -14, RADIUS, 0, 300, 1, out)
    expect(Math.hypot(out.x - 0, out.y + 26)).toBeLessThanOrEqual(12 + 0.05)
  })

  it("returns 0 and the resolved point when there is no contact", () => {
    const field = boxField()
    const out = scratch()
    expect(steerAroundObstacles(field, 195, 200, 200, 200, 205, 200, RADIUS, 0, 0, 1, out)).toBe(0)
    expect(out).toEqual({ x: 200, y: 200 })
  })

  it("returns 0 and the resolved point when the lost length is below 0.01 px", () => {
    const field = boxField()
    const out = scratch()
    expect(steerAroundObstacles(field, 0, -26, 0, -25, 0, -25.005, RADIUS, 0, 300, 0, out)).toBe(0)
    expect(out).toEqual({ x: 0, y: -25 })
  })

  it("ends outside both shapes when steering at a corner or next to a second obstacle", () => {
    // Two boxes 30 px apart (centre to centre 70 px): a steer into the gap is pushed out again.
    const field = fieldOf([
      { piece: BOX, x: 0, y: 0 },
      { piece: BOX, x: 66, y: 0 },
    ])
    const out = scratch()
    const resolved = scratch()
    let steered = 0
    for (let startX = -10; startX <= 80; startX += 2.5) {
      for (const targetX of [-100, 33, 200]) {
        resolveMove(field, startX, -30, startX + 3, -22, RADIUS, resolved)
        const side = steerAroundObstacles(
          field,
          startX,
          -30,
          resolved.x,
          resolved.y,
          startX + 3,
          -22,
          RADIUS,
          targetX,
          300,
          0,
          out
        )
        if (side !== 0) steered++
        expect(isInsideObstacle(field, out.x, out.y, RADIUS)).toBe(false)
      }
    }
    expect(steered).toBeGreaterThan(0)
  })

  it("steers around a corner: the step ends outside the rounded corner", () => {
    const field = boxField()
    const resolved = scratch()
    const out = scratch()
    // Diagonal into the top-right corner of the inner rectangle (16, -11).
    resolveMove(field, 24, -20, 20, -16, RADIUS, resolved)
    const side = steerAroundObstacles(
      field,
      24,
      -20,
      resolved.x,
      resolved.y,
      20,
      -16,
      RADIUS,
      0,
      300,
      0,
      out
    )
    expect(side).not.toBe(0)
    expect(isInsideObstacle(field, out.x, out.y, RADIUS)).toBe(false)
  })

  it.each(ALL_FIELD_CASES)(
    "never moves further than the chase step, on every obstacle of %s",
    (_name, makeField) => {
      const field = makeField()
      const resolved = scratch()
      const out = scratch()
      let steered = 0
      for (let obstacle = 0; obstacle < field.count; obstacle++) {
        for (let direction = 0; direction < 16; direction++) {
          const angle = (direction / 16) * Math.PI * 2
          const reach =
            field.innerHalfWidth[obstacle] +
            field.innerHalfHeight[obstacle] +
            field.cornerRadius[obstacle] +
            RADIUS +
            1
          const fromX = field.centreX[obstacle] + Math.cos(angle) * reach
          const fromY = field.centreY[obstacle] + Math.sin(angle) * reach
          const toX = fromX - Math.cos(angle) * 5
          const toY = fromY - Math.sin(angle) * 5
          if (isInsideObstacle(field, fromX, fromY, RADIUS)) continue
          resolveMove(field, fromX, fromY, toX, toY, RADIUS, resolved)
          const side = steerAroundObstacles(
            field,
            fromX,
            fromY,
            resolved.x,
            resolved.y,
            toX,
            toY,
            RADIUS,
            field.centreX[obstacle] - Math.cos(angle) * 300,
            field.centreY[obstacle] - Math.sin(angle) * 300,
            0,
            out
          )
          if (side !== 0) steered++
          expect(Math.hypot(out.x - fromX, out.y - fromY)).toBeLessThanOrEqual(5 + 1e-3)
          expect(isInsideObstacle(field, out.x, out.y, RADIUS)).toBe(false)
        }
      }
      // Stage 1 has 32 obstacles and needs more than 100 steered steps; a hand-built field has
      // fewer obstacles, so the same share (100 per 32 obstacles) applies.
      expect(steered).toBeGreaterThan((100 / 32) * field.count)
    }
  )

  // SC-009 (research R14 limit): a lone enemy starting 60 px behind an obstacle's centre, the hero
  // 300 px beyond the centre on the same line, reaches within bodyRadius + 20 px of the hero in at
  // most 2 x (straight distance / speed) + 1 s of 60 fps frames, for every obstacle piece of stage 1.
  // The chase step is the one of `Enemy.update` (straight at the hero); the step budget lives in
  // `steerAroundObstacles` itself (the path of a frame never exceeds the chase step).
  describe("SC-009: no lone enemy stays stuck behind an obstacle", () => {
    const FRAME_S = 1 / 60
    const enemySpeeds = Object.entries(ENEMY_ARCHETYPE_STATS)
      .filter(([archetype]) => archetype !== "boss")
      .map(([, stats]) => stats.moveSpeed)
    const SLOWEST = Math.min(...enemySpeeds)
    const FASTEST = Math.max(...enemySpeeds)
    const NORMAL_RADIUS = CROWD_RADIUS_PX - 2
    const AXES: readonly (readonly [number, number])[] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]

    interface Chase {
      reached: boolean
      seconds: number
      limit: number
      stepsOverBudget: number
    }

    const STEP_TOLERANCE_PX = 0.05
    const chase = (
      field: ObstacleField,
      obstacle: number,
      axis: readonly [number, number],
      speed: number,
      radius: number
    ): Chase => {
      const hero = scratch()
      const position = scratch()
      const placed = scratch()
      const resolved = scratch()
      const steered = scratch()
      const centreX = field.centreX[obstacle]
      const centreY = field.centreY[obstacle]
      pushOutOfObstacles(
        field,
        centreX + axis[0] * 300,
        centreY + axis[1] * 300,
        HERO_BODY_RADIUS,
        hero
      )
      pushOutOfObstacles(field, centreX - axis[0] * 60, centreY - axis[1] * 60, radius, placed)
      position.x = placed.x
      position.y = placed.y
      const straight = Math.hypot(hero.x - position.x, hero.y - position.y)
      const limit = 2 * (straight / speed) + 1
      const goal = radius + 20
      let side = 0
      let stepsOverBudget = 0
      const frames = Math.ceil(limit / FRAME_S)
      for (let frame = 1; frame <= frames; frame++) {
        const distance = Math.hypot(hero.x - position.x, hero.y - position.y)
        if (distance <= goal)
          return { reached: true, seconds: frame * FRAME_S, limit, stepsOverBudget }
        const stepLength = speed * FRAME_S
        const toX = position.x + ((hero.x - position.x) / distance) * stepLength
        const toY = position.y + ((hero.y - position.y) / distance) * stepLength
        let nextX: number
        let nextY: number
        if (resolveMove(field, position.x, position.y, toX, toY, radius, resolved)) {
          const used = steerAroundObstacles(
            field,
            position.x,
            position.y,
            resolved.x,
            resolved.y,
            toX,
            toY,
            radius,
            hero.x,
            hero.y,
            side,
            steered
          )
          side = used
          nextX = steered.x
          nextY = steered.y
        } else {
          side = 0
          nextX = resolved.x
          nextY = resolved.y
        }
        // The push-out of a resting circle may add a hair (float geometry), never a real stride.
        if (Math.hypot(nextX - position.x, nextY - position.y) > stepLength + STEP_TOLERANCE_PX) {
          stepsOverBudget++
        }
        position.x = nextX
        position.y = nextY
      }
      return { reached: false, seconds: limit, limit, stepsOverBudget }
    }

    it.each([
      ["the slowest enemy", SLOWEST, NORMAL_RADIUS],
      ["the fastest enemy", FASTEST, NORMAL_RADIUS],
      ["the slowest elite", SLOWEST, ELITE_RADIUS],
      ["the fastest elite", FASTEST, ELITE_RADIUS],
    ])("%s gets past every piece on four axes", (_name, speed, radius) => {
      for (const [fieldName, makeField] of ALL_FIELD_CASES) {
        const field = makeField()
        const stuck: string[] = []
        let overBudget = 0
        for (let obstacle = 0; obstacle < field.count; obstacle++) {
          for (const axis of AXES) {
            const result = chase(field, obstacle, axis, speed, radius)
            overBudget += result.stepsOverBudget
            if (!result.reached) stuck.push(`${obstacle}@${axis.join(",")}`)
          }
        }
        expect(stuck, fieldName).toEqual([])
        expect(overBudget, fieldName).toBe(0)
      }
    })
  })
})
