import { describe, it, expect } from "vitest"
import {
  RING_VIEW_MARGIN_PX,
  RUSH_CHARGE_MS,
  RUSH_PACKED_SPACING_PX,
  RUSH_SPACING_PX,
  SWARM_CENTRE_OUTSIDE_PX,
  SWARM_RADIUS_PX,
  ringPositions,
  rushPositions,
  swarmPositions,
} from "@/data/eventShapes.rules"
import { MIN_SPAWN_DIST_PX, SPAWN_OUTER_MARGIN_PX } from "@/data/spawnPoints.rules"
import { stageTimeline } from "@/data/timeline.rules"
import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"
import { WORLD_MAX_PX, WORLD_MIN_PX } from "@/data/world.config"
import { makeTestRng } from "../../helpers/runRandomFixture"

// Feature 015 T022 (research R4 "Shapes"; FR-018..FR-020): the event shapes are pure rules.
// Feature 043 T011 (research R8; contracts/rules.md "Spawns", "Spawn details"; FR-022, FR-023):
// the ring is an oval that follows the view (RING_RADIUS_PX removed), a rush that does not fit one
// line along the grown edge is packed in rows, and the swarm centre sits 20 px outside the edge
// (was 100), slid along it to stay 300 px from the hero. Every point starts inside the view grown
// by 100 px and at least 220 px from the hero.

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

/** The view grown by SPAWN_OUTER_MARGIN_PX on every side (the spawn area's outer limit). */
const grownView = (view: ViewRect): ViewRect => ({
  left: view.left - SPAWN_OUTER_MARGIN_PX,
  top: view.top - SPAWN_OUTER_MARGIN_PX,
  right: view.right + SPAWN_OUTER_MARGIN_PX,
  bottom: view.bottom + SPAWN_OUTER_MARGIN_PX,
})

/** An rng that hands out the given values in turn (repeating). */
const scripted = (values: number[]) => {
  let next = 0
  return () => values[next++ % values.length]
}

const y40 = () => new Float32Array(40)

/** A view of `width` x `height` centred on (centreX, centreY). */
const centredView = (
  centreX: number,
  centreY: number,
  width: number,
  height: number
): ViewRect => ({
  left: centreX - width / 2,
  top: centreY - height / 2,
  right: centreX + width / 2,
  bottom: centreY + height / 2,
})

const PHONE_WIDTH = 390
const PHONE_HEIGHT = 844

describe("event shape constants (feature 043)", () => {
  it("names the ring margin, the packed rush spacing and the swarm centre offset", () => {
    expect(RING_VIEW_MARGIN_PX).toBe(40)
    expect(RUSH_PACKED_SPACING_PX).toBe(28)
    expect(SWARM_CENTRE_OUTSIDE_PX).toBe(20)
    expect(RUSH_SPACING_PX).toBe(40)
    expect(SWARM_RADIUS_PX).toBe(80)
  })
})

// Feature 043 (research R8): the ring was a 360 px circle (RING_RADIUS_PX); it is now an oval
// around the hero with semi-axes max(220, half the view's size + 40) on each axis.
describe("ringPositions", () => {
  it("puts count points evenly in angle on an oval following the view", () => {
    // The 800 x 600 view gives semi-axes 440 and 340.
    const { x, y } = buffers(20)
    ringPositions(20, 100, -50, VIEW, WORLD_MIN, WORLD_MAX, x, y)
    for (let index = 0; index < 20; index++) {
      const across = (x[index] - 100) / 440
      const down = (y[index] + 50) / 340
      expect(Math.hypot(across, down)).toBeCloseTo(1, 5)
      const angle = (2 * Math.PI * index) / 20
      expect(x[index]).toBeCloseTo(100 + Math.cos(angle) * 440, 3)
      expect(y[index]).toBeCloseTo(-50 + Math.sin(angle) * 340, 3)
    }
  })

  it("is an oval on a phone: the top and bottom points are farther from the hero than the sides", () => {
    const { x, y } = buffers(8)
    const phone = centredView(0, 0, PHONE_WIDTH, PHONE_HEIGHT)
    ringPositions(8, 0, 0, phone, WORLD_MIN, WORLD_MAX, x, y)
    // Point 0 is to the right, point 2 below, point 4 to the left, point 6 above.
    expect(x[0]).toBeCloseTo(PHONE_WIDTH / 2 + RING_VIEW_MARGIN_PX, 3)
    expect(y[2]).toBeCloseTo(PHONE_HEIGHT / 2 + RING_VIEW_MARGIN_PX, 3)
    const side = Math.hypot(x[0], y[0])
    expect(Math.hypot(x[2], y[2])).toBeGreaterThan(side)
    expect(Math.hypot(x[6], y[6])).toBeGreaterThan(Math.hypot(x[4], y[4]))
  })

  it("keeps the semi-axes at least 220 px on a small view", () => {
    const { x, y } = buffers(4)
    ringPositions(4, 0, 0, centredView(0, 0, 200, 200), WORLD_MIN, WORLD_MAX, x, y)
    expect(x[0]).toBeCloseTo(MIN_SPAWN_DIST_PX, 3)
    expect(y[1]).toBeCloseTo(MIN_SPAWN_DIST_PX, 3)
  })

  it("treats a zero-size view as the 390 x 844 view centred on the hero", () => {
    const fromZero = buffers(12)
    const fromPhone = buffers(12)
    const zero: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    ringPositions(12, 50, 70, zero, WORLD_MIN, WORLD_MAX, fromZero.x, fromZero.y)
    const phone = centredView(50, 70, PHONE_WIDTH, PHONE_HEIGHT)
    ringPositions(12, 50, 70, phone, WORLD_MIN, WORLD_MAX, fromPhone.x, fromPhone.y)
    expect(Array.from(fromZero.x)).toEqual(Array.from(fromPhone.x))
    expect(Array.from(fromZero.y)).toEqual(Array.from(fromPhone.y))
  })

  it("clamps points to the world", () => {
    const { x, y } = buffers(12)
    ringPositions(12, 1_900, 1_900, VIEW, WORLD_MIN, WORLD_MAX, x, y)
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

  // Feature 043 (research R8): a rush longer than the grown edge is packed in rows.
  it("keeps a rush that fits one line along the grown edge as one line 60 px outside", () => {
    // Top side of the 800 x 600 view: the grown edge is 1,000 px, so 26 runners fit one line.
    const { x, y } = buffers(26)
    rushPositions(26, 0, 0, VIEW, scripted([0.1, 0.5]), x, y, { x: 0, y: 0 }, SPAWN_MIN, SPAWN_MAX)
    for (let index = 0; index < 26; index++) {
      expect(y[index]).toBe(-360)
      expect(x[index]).toBe(-500 + index * RUSH_SPACING_PX)
    }
  })

  it("packs a longer rush in rows 28 px apart, the first 100 px beyond the edge", () => {
    // 40 runners on the top side: 1,000 / 28 gives 36 a row (35 gaps of 28 = 980 px), then 4.
    const { x, y } = buffers(40)
    const heading = { x: 0, y: 0 }
    rushPositions(40, 0, 0, VIEW, scripted([0.1, 0.5]), x, y, heading, SPAWN_MIN, SPAWN_MAX)
    for (let index = 0; index < 36; index++) {
      expect(y[index]).toBe(-400)
      expect(x[index]).toBe(-490 + index * RUSH_PACKED_SPACING_PX)
    }
    // The partial last row is centred on the line centre (no shift drawn: x = 0), 72 px out.
    expect(Array.from(x.slice(36))).toEqual([-42, -14, 14, 42])
    expect(Array.from(y.slice(36))).toEqual([-372, -372, -372, -372])
    // The heading points from the middle of the formation (the centre, between the rows) down.
    expect(heading).toEqual({ x: 0, y: 1 })
  })

  it("centres a partial row on the drawn shift, kept inside the grown span", () => {
    // Shift draw 0.99: the line centre is 0.49 x 800 x 0.5 = 196 px right of the middle.
    const { x } = buffers(40)
    rushPositions(
      40,
      0,
      0,
      VIEW,
      scripted([0.1, 0.99]),
      x,
      y40(),
      { x: 0, y: 0 },
      SPAWN_MIN,
      SPAWN_MAX
    )
    expect(x[36] + x[39]).toBeCloseTo(2 * 196, 3)
    // The full first row spans the grown edge whatever the shift (centre kept within -10..10).
    expect(x[0]).toBeGreaterThanOrEqual(-500)
    expect(x[35]).toBeLessThanOrEqual(500)
  })

  it("steps further rows inside the view and pushes any runner nearer than 220 px out", () => {
    // 200 runners on the right side of a phone view: 1,044 / 28 gives 38 a row, so 6 rows; the
    // last row is 40 px inside the view, 155 px from the hero, and the guard pushes its middle out.
    const phone = centredView(0, 0, PHONE_WIDTH, PHONE_HEIGHT)
    const { x, y } = buffers(200)
    rushPositions(200, 0, 0, phone, scripted([0.3, 0.5]), x, y, { x: 0, y: 0 }, -1_452, 1_452)
    expect(x[0]).toBe(PHONE_WIDTH / 2 + SPAWN_OUTER_MARGIN_PX)
    for (let index = 0; index < 200; index++) {
      expect(Math.hypot(x[index], y[index])).toBeGreaterThanOrEqual(MIN_SPAWN_DIST_PX - 1e-3)
    }
    expect(Math.min(...Array.from(x))).toBeLessThan(PHONE_WIDTH / 2)
  })
})

describe("swarmPositions", () => {
  // Feature 043 (research R8): the centre is 20 px outside the edge (was 100), so the disc spans
  // 60 px into the view to 100 px out of it; the points no longer all lie outside the view.
  it("puts points within SWARM_RADIUS_PX of a centre 20 px outside a view edge", () => {
    const { x, y } = buffers(24)
    swarmPositions(24, VIEW, makeTestRng("swarm"), 0, 0, x, y, SPAWN_MIN, SPAWN_MAX)
    for (let index = 0; index < 24; index++) {
      expect(isInView(x[index], y[index], grownView(VIEW))).toBe(true)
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
    swarmPositions(3, VIEW, small.rng, 0, 0, first.x, first.y, SPAWN_MIN, SPAWN_MAX)
    swarmPositions(60, VIEW, large.rng, 0, 0, second.x, second.y, SPAWN_MIN, SPAWN_MAX)
    expect(small.state.draws).toBe(large.state.draws)

    const again = buffers(60)
    swarmPositions(
      60,
      VIEW,
      makeTestRng("swarm-count"),
      0,
      0,
      again.x,
      again.y,
      SPAWN_MIN,
      SPAWN_MAX
    )
    expect(Array.from(again.x)).toEqual(Array.from(second.x))
    expect(Array.from(again.y)).toEqual(Array.from(second.y))
  })

  it("slides the centre along the edge until it is 300 px from the hero", () => {
    // Right side of a phone view, no shift: the centre would be 215 px right of the hero; it
    // slides down (the side of no offset) by sqrt(300^2 - 215^2), about 209 px.
    const phone = centredView(0, 0, PHONE_WIDTH, PHONE_HEIGHT)
    const { x, y } = buffers(1)
    swarmPositions(1, phone, scripted([0.3, 0.5, 0]), 0, 0, x, y, -1_452, 1_452)
    // One point sits at the sunflower radius 80 x sqrt(0.5) from the centre, at angle 0.
    const centreX = x[0] - SWARM_RADIUS_PX * Math.sqrt(0.5)
    expect(centreX).toBeCloseTo(PHONE_WIDTH / 2 + SWARM_CENTRE_OUTSIDE_PX, 3)
    expect(y[0]).toBeCloseTo(Math.sqrt(300 ** 2 - 215 ** 2), 3)
  })

  it("slides away from the hero's side: a centre above the hero slides further up", () => {
    const phone = centredView(0, 0, PHONE_WIDTH, PHONE_HEIGHT)
    const { x, y } = buffers(1)
    // Shift draw 0.4: the centre starts 0.1 x 844 x 0.5 = 42.2 px above the hero.
    swarmPositions(1, phone, scripted([0.3, 0.4, 0]), 0, 0, x, y, -1_452, 1_452)
    expect(y[0]).toBeCloseTo(-Math.sqrt(300 ** 2 - 215 ** 2), 3)
    expect(x[0]).toBeGreaterThan(0)
  })

  it("leaves a centre already 300 px from the hero where it was drawn", () => {
    // Top side of the phone view: the centre is 442 px above the hero.
    const phone = centredView(0, 0, PHONE_WIDTH, PHONE_HEIGHT)
    const { x, y } = buffers(1)
    swarmPositions(1, phone, scripted([0.1, 0.5, 0]), 0, 0, x, y, -1_452, 1_452)
    expect(x[0]).toBeCloseTo(SWARM_RADIUS_PX * Math.sqrt(0.5), 3)
    expect(y[0]).toBeCloseTo(-(PHONE_HEIGHT / 2 + SWARM_CENTRE_OUTSIDE_PX), 3)
  })

  it("treats a zero-size view as the 390 x 844 view centred on the hero", () => {
    const zero: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    const phone = centredView(-30, 25, PHONE_WIDTH, PHONE_HEIGHT)
    for (let seed = 0; seed < 50; seed++) {
      const fromZero = buffers(30)
      const fromPhone = buffers(30)
      const rush = { zero: { x: 0, y: 0 }, phone: { x: 0, y: 0 } }
      swarmPositions(
        30,
        zero,
        makeTestRng(`z${seed}`),
        -30,
        25,
        fromZero.x,
        fromZero.y,
        -1_452,
        1_452
      )
      swarmPositions(
        30,
        phone,
        makeTestRng(`z${seed}`),
        -30,
        25,
        fromPhone.x,
        fromPhone.y,
        -1_452,
        1_452
      )
      expect(Array.from(fromZero.x)).toEqual(Array.from(fromPhone.x))
      expect(Array.from(fromZero.y)).toEqual(Array.from(fromPhone.y))
      rushPositions(
        30,
        -30,
        25,
        zero,
        makeTestRng(`r${seed}`),
        fromZero.x,
        fromZero.y,
        rush.zero,
        -1_452,
        1_452
      )
      rushPositions(
        30,
        -30,
        25,
        phone,
        makeTestRng(`r${seed}`),
        fromPhone.x,
        fromPhone.y,
        rush.phone,
        -1_452,
        1_452
      )
      expect(Array.from(fromZero.x)).toEqual(Array.from(fromPhone.x))
      expect(Array.from(fromZero.y)).toEqual(Array.from(fromPhone.y))
      expect(rush.zero).toEqual(rush.phone)
    }
  })
})

// Feature 034 T012: golden values captured from the code as it was before the spawn clamp (view in the
// middle of the map, one case per side). The rush heading, every position and the draw counts stay
// bit for bit what they were (spec FR-004); T018 only appends the two bound arguments to the calls.
// Feature 043 (research R8): a rush that fits one line along the grown edge is still today's line,
// so the rush values below are unchanged.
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

// Feature 043 (research R8): the swarm centre moved from 100 px to 20 px outside the edge, so each
// feature 034 golden point moves 80 px towards the view across the edge (the hero at (30, -20) is
// at least 300 px from every one of these centres, so nothing slides). The draws stay 3.
const SWARM_INWARD_PX = 100 - SWARM_CENTRE_OUTSIDE_PX
const SWARM_INWARD: Record<string, { x: number; y: number }> = {
  top: { x: 0, y: SWARM_INWARD_PX },
  right: { x: -SWARM_INWARD_PX, y: 0 },
  bottom: { x: 0, y: -SWARM_INWARD_PX },
  left: { x: SWARM_INWARD_PX, y: 0 },
}

describe("swarmPositions golden values (feature 034, moved by feature 043)", () => {
  for (const golden of SWARM_GOLDEN) {
    it(`keeps the positions, moved 80 px in, and 3 draws of a ${golden.side} swarm`, () => {
      const { x, y } = buffers(5)
      const counted = countingRng(golden.label)
      swarmPositions(5, VIEW, counted.rng, 30, -20, x, y, SPAWN_MIN, SPAWN_MAX)
      const inward = SWARM_INWARD[golden.side]
      for (let index = 0; index < 5; index++) {
        expect(x[index]).toBeCloseTo(golden.x[index] + inward.x, 3)
        expect(y[index]).toBeCloseTo(golden.y[index] + inward.y, 3)
      }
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
          swarmPositions(
            30,
            view,
            scripted([sideDraw, shiftDraw, 0.37]),
            heroX,
            heroY,
            x,
            y,
            MIN,
            MAX
          )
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
    swarmPositions(40, VIEW, swarm.rng, 900, 900, x, y, MIN, MAX)
    expect(rush.state.draws).toBe(2)
    expect(swarm.state.draws).toBe(3)
  })
})

// Feature 043 T011 (research R8; contracts/rules.md "Spawns" guarantee; FR-022, FR-023, SC-007):
// phone and desktop views centred on a hero in the middle of the real field, at the real event
// counts of stage 1 normal and stage 50 hard (the largest rush, 200, and swarm, 300, included).
describe("event shapes over many seeds (SC-007)", () => {
  const SPAWN_AREA_MIN = WORLD_MIN_PX + 48
  const SPAWN_AREA_MAX = WORLD_MAX_PX - 48
  const HERO_X = -70
  const HERO_Y = 110
  const VIEWS = [
    { name: "phone", view: centredView(HERO_X, HERO_Y, PHONE_WIDTH, PHONE_HEIGHT) },
    { name: "desktop", view: centredView(HERO_X, HERO_Y, 1_920, 1_080) },
  ]
  const countsOf = (kind: string): number[] => {
    const counts = new Set<number>()
    for (const [stage, difficulty] of [
      [1, "normal"],
      [50, "hard"],
    ] as const) {
      for (const event of stageTimeline(stage, difficulty)) {
        if (event.kind === kind) counts.add(event.count)
      }
    }
    return [...counts]
  }
  const largest = 300
  const outX = new Float32Array(largest)
  const outY = new Float32Array(largest)

  /** Labels of the points of the shape just written that leave the area. */
  const failuresOf = (count: number, view: ViewRect, label: string, failures: string[]) => {
    const grown = grownView(view)
    for (let index = 0; index < count; index++) {
      const inGrownView = isInView(outX[index], outY[index], grown)
      const farEnough =
        Math.hypot(outX[index] - HERO_X, outY[index] - HERO_Y) >= MIN_SPAWN_DIST_PX - 1e-3
      if (!inGrownView || !farEnough) {
        failures.push(`${label} point ${index}: (${outX[index]}, ${outY[index]})`)
      }
    }
  }

  it("uses the real counts, the largest rush and swarm included", () => {
    expect(Math.max(...countsOf("rush"))).toBe(200)
    expect(Math.max(...countsOf("swarm"))).toBe(300)
    expect(Math.max(...countsOf("ring"))).toBe(250)
  })

  for (const { name, view } of VIEWS) {
    it(`keeps every rush point in the area on a ${name} view (1,000 seeds)`, () => {
      const failures: string[] = []
      const heading = { x: 0, y: 0 }
      for (const count of countsOf("rush")) {
        for (let seed = 0; seed < 1_000; seed++) {
          const rng = makeTestRng(`rush-${name}-${seed}`)
          rushPositions(
            count,
            HERO_X,
            HERO_Y,
            view,
            rng,
            outX,
            outY,
            heading,
            SPAWN_AREA_MIN,
            SPAWN_AREA_MAX
          )
          failuresOf(count, view, `count ${count} seed ${seed}`, failures)
        }
      }
      expect(failures.slice(0, 10)).toEqual([])
    })

    it(`keeps every swarm point in the area on a ${name} view (1,000 seeds)`, () => {
      const failures: string[] = []
      for (const count of countsOf("swarm")) {
        for (let seed = 0; seed < 1_000; seed++) {
          const rng = makeTestRng(`swarm-${name}-${seed}`)
          swarmPositions(
            count,
            view,
            rng,
            HERO_X,
            HERO_Y,
            outX,
            outY,
            SPAWN_AREA_MIN,
            SPAWN_AREA_MAX
          )
          failuresOf(count, view, `count ${count} seed ${seed}`, failures)
        }
      }
      expect(failures.slice(0, 10)).toEqual([])
    })

    it(`keeps every ring point in the area on a ${name} view`, () => {
      // The ring draws nothing, so one layout per count covers every seed.
      const failures: string[] = []
      for (const count of countsOf("ring")) {
        ringPositions(count, HERO_X, HERO_Y, view, SPAWN_AREA_MIN, SPAWN_AREA_MAX, outX, outY)
        failuresOf(count, view, `count ${count}`, failures)
      }
      expect(failures).toEqual([])
    })
  }

  it("gives the same rush and swarm for the same seed", () => {
    const first = { x: new Float32Array(200), y: new Float32Array(200) }
    const second = { x: new Float32Array(200), y: new Float32Array(200) }
    const view = VIEWS[0].view
    rushPositions(
      200,
      HERO_X,
      HERO_Y,
      view,
      makeTestRng("same"),
      first.x,
      first.y,
      { x: 0, y: 0 },
      SPAWN_AREA_MIN,
      SPAWN_AREA_MAX
    )
    rushPositions(
      200,
      HERO_X,
      HERO_Y,
      view,
      makeTestRng("same"),
      second.x,
      second.y,
      { x: 0, y: 0 },
      SPAWN_AREA_MIN,
      SPAWN_AREA_MAX
    )
    expect(Array.from(first.x)).toEqual(Array.from(second.x))
    expect(Array.from(first.y)).toEqual(Array.from(second.y))
    swarmPositions(
      200,
      view,
      makeTestRng("same"),
      HERO_X,
      HERO_Y,
      first.x,
      first.y,
      SPAWN_AREA_MIN,
      SPAWN_AREA_MAX
    )
    swarmPositions(
      200,
      view,
      makeTestRng("same"),
      HERO_X,
      HERO_Y,
      second.x,
      second.y,
      SPAWN_AREA_MIN,
      SPAWN_AREA_MAX
    )
    expect(Array.from(first.x)).toEqual(Array.from(second.x))
    expect(Array.from(first.y)).toEqual(Array.from(second.y))
  })
})
