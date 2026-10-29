import { describe, it, expect } from "vitest"
import {
  RING_RADIUS_PX,
  RUSH_CHARGE_MS,
  RUSH_SPACING_PX,
  SWARM_RADIUS_PX,
  ringPositions,
  rushPositions,
  swarmPositions,
} from "@/data/eventShapes.rules"
import type { ViewRect } from "@/data/eventShapes.rules"
import { makeTestRng } from "../../helpers/runRandomFixture"

// Feature 015 T022 (research R4 "Shapes"; FR-018..FR-020): the event shapes are pure rules.

const VIEW: ViewRect = { left: -400, top: -300, right: 400, bottom: 300 }
const WORLD_MIN = -2_000
const WORLD_MAX = 2_000

const buffers = (size: number) => ({ x: new Float32Array(size), y: new Float32Array(size) })

const countingRng = (label: string) => {
  const base = makeTestRng(label)
  const state = { draws: 0 }
  return {
    state,
    rng: () => {
      state.draws += 1
      return base()
    },
  }
}

const isOutside = (x: number, y: number, view: ViewRect): boolean =>
  x < view.left || x > view.right || y < view.top || y > view.bottom

describe("ringPositions", () => {
  it("puts count points evenly on a circle of RING_RADIUS_PX around the hero", () => {
    const { x, y } = buffers(20)
    ringPositions(20, 100, -50, WORLD_MIN, WORLD_MAX, x, y)
    for (let index = 0; index < 20; index++) {
      expect(Math.hypot(x[index] - 100, y[index] + 50)).toBeCloseTo(RING_RADIUS_PX, 2)
    }
    const gap = (first: number, second: number) =>
      Math.hypot(x[first] - x[second], y[first] - y[second])
    expect(gap(0, 1)).toBeCloseTo(gap(7, 8), 2)
  })

  it("clamps points to the world", () => {
    const { x, y } = buffers(12)
    ringPositions(12, 1_900, 1_900, WORLD_MIN, WORLD_MAX, x, y)
    for (let index = 0; index < 12; index++) {
      expect(x[index]).toBeLessThanOrEqual(WORLD_MAX)
      expect(y[index]).toBeLessThanOrEqual(WORLD_MAX)
      expect(x[index]).toBeGreaterThanOrEqual(WORLD_MIN)
    }
  })
})

describe("rushPositions", () => {
  it("puts a line of points RUSH_SPACING_PX apart just outside the view with one heading to the hero", () => {
    const { x, y } = buffers(16)
    const heading = { x: 0, y: 0 }
    rushPositions(16, 0, 0, VIEW, makeTestRng("rush"), x, y, heading)
    for (let index = 0; index < 16; index++) expect(isOutside(x[index], y[index], VIEW)).toBe(true)
    for (let index = 1; index < 16; index++) {
      expect(Math.hypot(x[index] - x[index - 1], y[index] - y[index - 1])).toBeCloseTo(
        RUSH_SPACING_PX,
        2
      )
    }
    expect(Math.hypot(heading.x, heading.y)).toBeCloseTo(1, 5)
    // The heading points from the middle of the line towards the hero (the origin).
    const middleX = (x[0] + x[15]) / 2
    const middleY = (y[0] + y[15]) / 2
    expect(heading.x * -middleX + heading.y * -middleY).toBeGreaterThan(0)
  })

  it("draws a fixed number of values whatever the count, and is repeatable", () => {
    const small = countingRng("rush-count")
    const large = countingRng("rush-count")
    const first = buffers(40)
    const second = buffers(40)
    rushPositions(4, 0, 0, VIEW, small.rng, first.x, first.y, { x: 0, y: 0 })
    rushPositions(40, 0, 0, VIEW, large.rng, second.x, second.y, { x: 0, y: 0 })
    expect(small.state.draws).toBe(large.state.draws)

    const again = buffers(40)
    rushPositions(40, 0, 0, VIEW, makeTestRng("rush-count"), again.x, again.y, { x: 0, y: 0 })
    expect(Array.from(again.x)).toEqual(Array.from(second.x))
    expect(Array.from(again.y)).toEqual(Array.from(second.y))
  })

  it("names a charge long enough to cross the screen", () => {
    expect(RUSH_CHARGE_MS).toBe(4_000)
  })
})

describe("swarmPositions", () => {
  it("puts points within SWARM_RADIUS_PX of a centre outside a view edge", () => {
    const { x, y } = buffers(24)
    swarmPositions(24, VIEW, makeTestRng("swarm"), x, y)
    for (let index = 0; index < 24; index++) {
      expect(isOutside(x[index], y[index], VIEW)).toBe(true)
      for (let other = 0; other < index; other++) {
        expect(Math.hypot(x[index] - x[other], y[index] - y[other])).toBeLessThanOrEqual(
          2 * SWARM_RADIUS_PX + 0.01
        )
      }
    }
  })

  it("draws a fixed number of values whatever the count, and is repeatable", () => {
    const small = countingRng("swarm-count")
    const large = countingRng("swarm-count")
    const first = buffers(60)
    const second = buffers(60)
    swarmPositions(3, VIEW, small.rng, first.x, first.y)
    swarmPositions(60, VIEW, large.rng, second.x, second.y)
    expect(small.state.draws).toBe(large.state.draws)

    const again = buffers(60)
    swarmPositions(60, VIEW, makeTestRng("swarm-count"), again.x, again.y)
    expect(Array.from(again.x)).toEqual(Array.from(second.x))
  })
})
