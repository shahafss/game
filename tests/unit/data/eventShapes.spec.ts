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
// What the stage director passes: the world inset by the 48 px spawn pad (feature 034).
const SPAWN_MIN = WORLD_MIN + 48
const SPAWN_MAX = WORLD_MAX - 48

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
    rushPositions(16, 0, 0, VIEW, makeTestRng("rush"), x, y, heading, SPAWN_MIN, SPAWN_MAX)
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
    rushPositions(4, 0, 0, VIEW, small.rng, first.x, first.y, { x: 0, y: 0 }, SPAWN_MIN, SPAWN_MAX)
    rushPositions(
      40,
      0,
      0,
      VIEW,
      large.rng,
      second.x,
      second.y,
      { x: 0, y: 0 },
      SPAWN_MIN,
      SPAWN_MAX
    )
    expect(small.state.draws).toBe(large.state.draws)

    const again = buffers(40)
    rushPositions(
      40,
      0,
      0,
      VIEW,
      makeTestRng("rush-count"),
      again.x,
      again.y,
      { x: 0, y: 0 },
      SPAWN_MIN,
      SPAWN_MAX
    )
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
    swarmPositions(24, VIEW, makeTestRng("swarm"), x, y, SPAWN_MIN, SPAWN_MAX)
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
    swarmPositions(3, VIEW, small.rng, first.x, first.y, SPAWN_MIN, SPAWN_MAX)
    swarmPositions(60, VIEW, large.rng, second.x, second.y, SPAWN_MIN, SPAWN_MAX)
    expect(small.state.draws).toBe(large.state.draws)

    const again = buffers(60)
    swarmPositions(60, VIEW, makeTestRng("swarm-count"), again.x, again.y, SPAWN_MIN, SPAWN_MAX)
    expect(Array.from(again.x)).toEqual(Array.from(second.x))
  })
})

// Feature 034 T012: golden values captured from the code as it was before the spawn clamp (view in the
// middle of the map, one case per side). The rush heading, every position and the draw counts stay
// bit for bit what they were (spec FR-004); T018 only appends the two bound arguments to the calls.
const RUSH_GOLDEN = [
  {
    side: "top",
    label: "golden-0",
    x: [
      -75.96014404296875, -35.960140228271484, 4.039858341217041, 44.039859771728516,
      84.03985595703125,
    ],
    y: [-360, -360, -360, -360, -360],
    heading: { x: 0.07613176267409556, y: 0.9970977658746082 },
  },
  {
    side: "right",
    label: "golden-1",
    x: [460, 460, 460, 460, 460],
    y: [
      15.557696342468262, 55.55769729614258, 95.55769348144531, 135.5576934814453,
      175.5576934814453,
    ],
    heading: { x: -0.9657349191767133, y: -0.259530471973422 },
  },
  {
    side: "bottom",
    label: "golden-2",
    x: [
      1.7967110872268677, 41.79671096801758, 81.79671478271484, 121.79671478271484,
      161.7967071533203,
    ],
    y: [360, 360, 360, 360, 360],
    heading: { x: -0.13505824217313858, y: -0.9908376613861131 },
  },
  {
    side: "left",
    label: "golden-9",
    x: [-460, -460, -460, -460, -460],
    y: [-113.273681640625, -73.273681640625, -33.273681640625, 6.726317882537842, 46.726318359375],
    heading: { x: 0.9996332908583534, y: 0.027079213572379718 },
  },
]

const SWARM_GOLDEN = [
  {
    side: "top",
    label: "golden-0",
    x: [
      -20.355499267578125, 43.033485412597656, -15.64958381652832, -21.16712760925293,
      72.60702514648438,
    ],
    y: [
      -406.6982421875, -419.9874267578125, -346.9686279296875, -462.0049133300781,
      -367.4647216796875,
    ],
  },
  {
    side: "right",
    label: "golden-1",
    x: [
      490.07330322265625, 485.45330810546875, 549.8919677734375, 435.162353515625,
      541.48419189453125,
    ],
    y: [
      118.8270034790039, 54.22498321533203, 122.2184066772461, 112.17330169677734,
      32.00406265258789,
    ],
  },
  {
    side: "bottom",
    label: "golden-2",
    x: [
      65.67707824707031, 79.57216644287109375, 122.076568603515625, 14.909096717834473,
      139.6047821044922,
    ],
    y: [
      419.49761962890625, 356.23870849609375, 439.7181701660156, 397.5409240722656,
      350.82452392578125,
    ],
  },
  {
    side: "left",
    label: "golden-9",
    x: [
      -476.98443603515625, -541.6812744140625, -472.1083679199219, -484.9998779296875,
      -562.50372314453125,
    ],
    y: [
      -22.772104263305664, -19.758033752441406, -82.48807525634766, 31.95665168762207,
      -76.323516845703125,
    ],
  },
]

describe("rushPositions golden values (feature 034)", () => {
  for (const golden of RUSH_GOLDEN) {
    it(`keeps the positions, heading and 2 draws of a ${golden.side} rush`, () => {
      const { x, y } = buffers(5)
      const heading = { x: 0, y: 0 }
      const counted = countingRng(golden.label)
      rushPositions(5, 30, -20, VIEW, counted.rng, x, y, heading, SPAWN_MIN, SPAWN_MAX)
      expect(Array.from(x)).toEqual(golden.x)
      expect(Array.from(y)).toEqual(golden.y)
      expect(heading).toEqual(golden.heading)
      expect(counted.state.draws).toBe(2)
    })
  }
})

describe("swarmPositions golden values (feature 034)", () => {
  for (const golden of SWARM_GOLDEN) {
    it(`keeps the positions and 3 draws of a ${golden.side} swarm`, () => {
      const { x, y } = buffers(5)
      const counted = countingRng(golden.label)
      swarmPositions(5, VIEW, counted.rng, x, y, SPAWN_MIN, SPAWN_MAX)
      expect(Array.from(x)).toEqual(golden.x)
      expect(Array.from(y)).toEqual(golden.y)
      expect(counted.state.draws).toBe(3)
    })
  }
})

// Feature 034 T015 (research R4; contract C1): rush and swarm points never leave the spawn area, and
// the rush heading comes from the middle of the line after the clamp.
describe("rush and swarm near the border (feature 034)", () => {
  const MIN = -952
  const MAX = 952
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
  const SIDE_DRAWS = [0.05, 0.3, 0.6, 0.9]
  const SHIFT_DRAWS = [0, 0.5, 0.99]
  const scripted = (values: number[]) => {
    let next = 0
    return () => values[next++ % values.length]
  }

  it("keeps every rush point inside the spawn area for every side draw", () => {
    for (const [heroX, heroY] of HEROES) {
      const view: ViewRect = {
        left: heroX - 400,
        top: heroY - 300,
        right: heroX + 400,
        bottom: heroY + 300,
      }
      for (const sideDraw of SIDE_DRAWS) {
        for (const shiftDraw of SHIFT_DRAWS) {
          const { x, y } = buffers(40)
          rushPositions(
            40,
            heroX,
            heroY,
            view,
            scripted([sideDraw, shiftDraw]),
            x,
            y,
            { x: 0, y: 0 },
            MIN,
            MAX
          )
          for (let index = 0; index < 40; index++) {
            expect(x[index]).toBeGreaterThanOrEqual(MIN)
            expect(x[index]).toBeLessThanOrEqual(MAX)
            expect(y[index]).toBeGreaterThanOrEqual(MIN)
            expect(y[index]).toBeLessThanOrEqual(MAX)
          }
        }
      }
    }
  })

  it("keeps every swarm point inside the spawn area for every side draw", () => {
    for (const [heroX, heroY] of HEROES) {
      const view: ViewRect = {
        left: heroX - 400,
        top: heroY - 300,
        right: heroX + 400,
        bottom: heroY + 300,
      }
      for (const sideDraw of SIDE_DRAWS) {
        for (const shiftDraw of SHIFT_DRAWS) {
          const { x, y } = buffers(30)
          swarmPositions(30, view, scripted([sideDraw, shiftDraw, 0.37]), x, y, MIN, MAX)
          for (let index = 0; index < 30; index++) {
            expect(x[index]).toBeGreaterThanOrEqual(MIN)
            expect(x[index]).toBeLessThanOrEqual(MAX)
            expect(y[index]).toBeGreaterThanOrEqual(MIN)
            expect(y[index]).toBeLessThanOrEqual(MAX)
          }
        }
      }
    }
  })

  it("points the rush heading from the clamped middle of the line to the hero", () => {
    // Top side, no shift: the unclamped middle is (0, -1060), the clamped middle (0, -952).
    const view: ViewRect = { left: -400, top: -1_000, right: 400, bottom: -400 }
    // An even count: no output point sits on the middle, so reading the heading back from
    // the output arrays would give a different vector.
    const { x, y } = buffers(4)
    const heading = { x: 0, y: 0 }
    rushPositions(4, 60, -928, view, scripted([0.1, 0.5]), x, y, heading, MIN, MAX)
    for (let index = 0; index < 4; index++) expect(x[index]).not.toBe(0)
    const length = Math.hypot(60 - 0, -928 - MIN)
    expect(heading.x).toBe(60 / length)
    expect(heading.y).toBe((-928 - MIN) / length)
  })

  it("keeps the heading (0, 1) when the clamped middle is on the hero", () => {
    const view: ViewRect = { left: -400, top: -1_000, right: 400, bottom: -400 }
    const { x, y } = buffers(5)
    const heading = { x: 0, y: 0 }
    rushPositions(5, 0, MIN, view, scripted([0.1, 0.5]), x, y, heading, MIN, MAX)
    expect(heading).toEqual({ x: 0, y: 1 })
  })

  it("draws the same number of values as before", () => {
    const rush = countingRng("rush-34")
    const swarm = countingRng("swarm-34")
    const { x, y } = buffers(40)
    rushPositions(40, 900, 900, VIEW, rush.rng, x, y, { x: 0, y: 0 }, MIN, MAX)
    swarmPositions(40, VIEW, swarm.rng, x, y, MIN, MAX)
    expect(rush.state.draws).toBe(2)
    expect(swarm.state.draws).toBe(3)
  })
})
