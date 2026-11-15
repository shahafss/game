import { describe, it, expect } from "vitest"
import {
  MIN_SPAWN_DIST_PX,
  SPAWN_VIEW_MARGIN_PX,
  SPAWN_WORLD_PAD_PX,
  clampToSpawnArea,
  edgeSpawnPoint,
} from "@/data/spawnPoints.rules"
import type { ViewRect } from "@/data/eventShapes.rules"

// Feature 034 T014 (research R5; contract C2): the edge spawn point as a pure rule. In the middle
// of the map it is the old StageDirector.pickEdgeSpawnPoint bit for bit; near a border it never
// leaves the spawn area.

const WORLD_MIN = -1_000
const WORLD_MAX = 1_000
const MIN = WORLD_MIN + SPAWN_WORLD_PAD_PX
const MAX = WORLD_MAX - SPAWN_WORLD_PAD_PX
const VIEW: ViewRect = { left: -400, top: -300, right: 400, bottom: 300 }

/** An rng that hands out the given values in order and counts the draws. */
const scriptedRng = (values: number[]) => {
  const state = { draws: 0 }
  return {
    state,
    rng: () => {
      const value = values[state.draws % values.length]
      state.draws += 1
      return value
    },
  }
}

const pointFor = (view: ViewRect, draws: number[], heroX: number, heroY: number) => {
  const out = { x: 0, y: 0 }
  const scripted = scriptedRng(draws)
  edgeSpawnPoint(view, scripted.rng, heroX, heroY, MIN, MAX, out)
  return { out, draws: scripted.state.draws }
}

describe("spawn point constants", () => {
  it("keeps the values the director used", () => {
    expect(SPAWN_WORLD_PAD_PX).toBe(48)
    expect(SPAWN_VIEW_MARGIN_PX).toBe(60)
    expect(MIN_SPAWN_DIST_PX).toBe(220)
  })
})

describe("clampToSpawnArea", () => {
  it("clamps a value into the range and leaves an inside value alone", () => {
    expect(clampToSpawnArea(-5_000, MIN, MAX)).toBe(MIN)
    expect(clampToSpawnArea(5_000, MIN, MAX)).toBe(MAX)
    expect(clampToSpawnArea(123.5, MIN, MAX)).toBe(123.5)
  })
})

describe("edgeSpawnPoint in the middle of the map", () => {
  // The view grown by 60 px is -460..460 by -360..360; the hero stands at the origin.
  it("draws exactly 2 values", () => {
    expect(pointFor(VIEW, [0.1, 0.25], 0, 0).draws).toBe(2)
  })

  it("puts the point on the top edge for edge draw 0", () => {
    expect(pointFor(VIEW, [0.1, 0.25], 0, 0).out).toEqual({ x: -230, y: -360 })
  })

  it("puts the point on the right edge for edge draw 1", () => {
    expect(pointFor(VIEW, [0.3, 0.5], 0, 0).out).toEqual({ x: 460, y: 0 })
  })

  it("puts the point on the bottom edge for edge draw 2", () => {
    expect(pointFor(VIEW, [0.6, 0.75], 0, 0).out).toEqual({ x: 230, y: 360 })
  })

  it("puts the point on the left edge for edge draw 3", () => {
    expect(pointFor(VIEW, [0.9, 0.5], 0, 0).out).toEqual({ x: -460, y: 0 })
  })

  it("pushes a point closer than 220 px to the hero out to exactly 220 px", () => {
    // The point (460, 0) is 160 px from a hero at (300, 0): pushed to (520, 0).
    expect(pointFor(VIEW, [0.3, 0.5], 300, 0).out).toEqual({ x: 520, y: 0 })
  })

  it("uses a length of at least 1 when the point is on the hero", () => {
    const { out } = pointFor(VIEW, [0.3, 0.5], 460, 0)
    expect(out.x).toBe(460)
    expect(out.y).toBe(0)
  })
})

describe("edgeSpawnPoint near the border", () => {
  const NEAR = 900
  const HEROES = [
    [-NEAR, -NEAR],
    [NEAR, -NEAR],
    [-NEAR, NEAR],
    [NEAR, NEAR],
    [0, -NEAR],
    [0, NEAR],
    [-NEAR, 0],
    [NEAR, 0],
  ]
  const EDGE_DRAWS = [0.1, 0.3, 0.6, 0.9]
  const ALONG_DRAWS = [0, 0.3, 0.5, 0.99]

  it("stays inside the spawn area for every corner, edge midpoint, edge and position draw", () => {
    for (const [heroX, heroY] of HEROES) {
      const view: ViewRect = {
        left: heroX - 400,
        top: heroY - 300,
        right: heroX + 400,
        bottom: heroY + 300,
      }
      for (const edgeDraw of EDGE_DRAWS) {
        for (const alongDraw of ALONG_DRAWS) {
          const { out } = pointFor(view, [edgeDraw, alongDraw], heroX, heroY)
          expect(out.x).toBeGreaterThanOrEqual(MIN)
          expect(out.x).toBeLessThanOrEqual(MAX)
          expect(out.y).toBeGreaterThanOrEqual(MIN)
          expect(out.y).toBeLessThanOrEqual(MAX)
        }
      }
    }
  })

  it("clamps, pushes, then clamps again: a push that leaves the map ends on the margin", () => {
    // Hero 100 px from the right and bottom borders; the right-edge point clamps to (952, 900),
    // 52 px from the hero. The 220 px push would give x = 1120, so the second clamp wins.
    const view: ViewRect = { left: 500, top: 600, right: 1_300, bottom: 1_200 }
    const { out } = pointFor(view, [0.3, 0.5], 900, 900)
    expect(out).toEqual({ x: MAX, y: 900 })
    expect(Math.hypot(out.x - 900, out.y - 900)).toBeLessThan(MIN_SPAWN_DIST_PX)
  })
})
