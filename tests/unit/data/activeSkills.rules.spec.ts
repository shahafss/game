import { describe, expect, it } from "vitest"
import {
  boomerangStep,
  densestCells,
  fanAngle,
  isInWardBand,
  isRehitReady,
  meteorFallPoint,
  meteorShadowAt,
  sparkTouchesTarget,
  ticksDue,
  typhoonPointAt,
  typhoonTicksDue,
  wardSparkAngle,
  wardSparkRehitMs,
  wardTouchHalfAngle,
} from "@/data/activeSkills.rules"
import type { MeteorShadow, Point2 } from "@/data/activeSkills.rules"
import type { BoomerangVelocity } from "@/data/activeSkills.rules"
import type { ViewRect } from "@/data/visibleView.rules"
import {
  BOOMERANG_OUT_END_SPEED_FACTOR,
  BOOMERANG_RETURN_SPEED_FACTOR,
  CATCH_RADIUS_PX,
  MAX_FLIGHT_MS,
  METEOR_SHADOW_ALPHA_END,
  METEOR_SHADOW_ALPHA_START,
  METEOR_SHADOW_SCALE_END,
  METEOR_SHADOW_SCALE_START,
  TYPHOON,
} from "@/data/activeSkills.config"
import { singleTargetRate } from "./helpers/singleTargetRate"
import type { FanRow } from "./helpers/singleTargetRate"

// Feature 028 T016 (research R4): the pure maths of the active skills.

const DEG = Math.PI / 180

describe("fanAngle", () => {
  it("flies a single projectile along the base angle", () => {
    expect(fanAngle(0, 1, 28, 0.7)).toBe(0.7)
    expect(fanAngle(0, 1, 360, 0.7)).toBe(0.7)
  })

  it("spreads a fan evenly and centred on the base angle (today's maths)", () => {
    const base = 0.5
    const angles = [0, 1, 2].map((index) => fanAngle(index, 3, 28, base))
    expect(angles[0]).toBeCloseTo(base - 14 * DEG, 12)
    expect(angles[1]).toBeCloseTo(base, 12)
    expect(angles[2]).toBeCloseTo(base + 14 * DEG, 12)
    const seven = [0, 3, 6].map((index) => fanAngle(index, 7, 24, 0))
    expect(seven[0]).toBeCloseTo(-12 * DEG, 12)
    expect(seven[1]).toBeCloseTo(0, 12)
    expect(seven[2]).toBeCloseTo(12 * DEG, 12)
  })

  it("makes 360 degrees an even ring that ignores the base angle", () => {
    for (let index = 0; index < 4; index++) {
      expect(fanAngle(index, 4, 360, 1.9)).toBeCloseTo((index / 4) * Math.PI * 2, 12)
    }
  })
})

describe("boomerangStep", () => {
  const OUT_MS = 500
  const SPEED = 600
  const RETURN_SPEED = SPEED * BOOMERANG_RETURN_SPEED_FACTOR
  const makeOut = (): BoomerangVelocity => ({ vx: 0, vy: 0, returning: false, caught: false })
  const step = (elapsedMs: number, x: number, y: number, out: BoomerangVelocity) =>
    boomerangStep(elapsedMs, OUT_MS, 1, 0, SPEED, RETURN_SPEED, x, y, 0, 0, out)

  it("flies out along the throw direction, slowing down", () => {
    const start = makeOut()
    const middle = makeOut()
    const late = makeOut()
    step(0, 0, 0, start)
    step(OUT_MS / 2, 100, 0, middle)
    step(OUT_MS - 1, 200, 0, late)

    expect(start.vx).toBeCloseTo(SPEED, 9)
    expect(start.vy).toBe(0)
    expect(start.returning).toBe(false)
    expect(middle.vx).toBeLessThan(start.vx)
    expect(late.vx).toBeLessThan(middle.vx)
    expect(late.vx).toBeGreaterThanOrEqual(SPEED * BOOMERANG_OUT_END_SPEED_FACTOR)
  })

  it("homes to the point at the return speed after the turn", () => {
    const out = makeOut()
    step(OUT_MS, 300, 400, out)
    expect(out.returning).toBe(true)
    expect(out.caught).toBe(false)
    expect(out.vx).toBeCloseTo(-0.6 * RETURN_SPEED, 9)
    expect(out.vy).toBeCloseTo(-0.8 * RETURN_SPEED, 9)
  })

  it("is caught within the catch radius, with no velocity left", () => {
    const out = makeOut()
    step(OUT_MS + 10, CATCH_RADIUS_PX, 0, out)
    expect(out.caught).toBe(true)
    expect(out.vx).toBe(0)
    expect(out.vy).toBe(0)
  })

  it("reaches the catch radius of a fixed point when stepped at 60 fps", () => {
    const out = makeOut()
    const deltaMs = 1000 / 60
    let x = 0
    let y = 0
    let elapsedMs = 0
    while (elapsedMs < MAX_FLIGHT_MS) {
      step(elapsedMs, x, y, out)
      if (out.caught) break
      x += (out.vx * deltaMs) / 1000
      y += (out.vy * deltaMs) / 1000
      elapsedMs += deltaMs
    }
    expect(out.caught).toBe(true)
    expect(elapsedMs).toBeLessThan(MAX_FLIGHT_MS)
  })
})

describe("ticksDue", () => {
  it("counts the tick boundaries inside a step", () => {
    expect(ticksDue(500, 16, 500)).toBe(1)
    expect(ticksDue(499, 16, 500)).toBe(0)
    expect(ticksDue(520, 16, 500)).toBe(0)
    expect(ticksDue(1000, 16, 500)).toBe(1)
  })

  it("counts several ticks of one long step and none before the first tick", () => {
    expect(ticksDue(1600, 1600, 500)).toBe(3)
    expect(ticksDue(100, 100, 500)).toBe(0)
    expect(ticksDue(2000, 1000, 500)).toBe(2)
  })

  it("never counts the same tick twice over consecutive steps", () => {
    let total = 0
    const stepMs = 16.7
    for (let elapsedMs = stepMs; elapsedMs < 3000; elapsedMs += stepMs) {
      total += ticksDue(elapsedMs, stepMs, 450)
    }
    expect(total).toBe(Math.floor((3000 - stepMs) / 450))
  })

  it("is zero for a tick length of zero", () => {
    expect(ticksDue(1000, 16, 0)).toBe(0)
  })
})

// The test-only single-target helper (data-model §5) against the hand-checked rows of that table.
describe("singleTargetRate (test helper)", () => {
  const twinFang = (
    cooldownMs: number,
    multiplier: number,
    count: number,
    spreadDeg: number,
    bodyRadiusPx: number
  ): FanRow => ({
    kind: "fan",
    cooldownMs,
    multiplier,
    count,
    spreadDeg,
    bodyRadiusPx,
    hitsPerProjectile: 1,
  })

  it("matches the Twin Fang rows: the centre dagger only, and 3 of 7 at Blade Fury", () => {
    expect(singleTargetRate(twinFang(900, 0.6, 3, 28, 8))).toBeCloseTo(0.67, 2)
    expect(singleTargetRate(twinFang(600, 0.95, 5, 44, 8))).toBeCloseTo(1.58, 2)
    expect(singleTargetRate(twinFang(500, 1.2, 7, 24, 9))).toBeCloseTo(7.2, 2)
  })

  it("matches the other kinds", () => {
    expect(
      singleTargetRate({ kind: "explosion", cooldownMs: 1600, multiplier: 2.2, count: 2 })
    ).toBeCloseTo(2.75, 2)
    expect(
      singleTargetRate({ kind: "explosion", cooldownMs: 1800, multiplier: 4, count: 4 })
    ).toBeCloseTo(8.89, 2)
    expect(
      singleTargetRate({
        kind: "pool",
        cooldownMs: 3000,
        tickMultiplier: 0.35,
        tickMs: 500,
        durationMs: 3000,
        poolsPerCast: 1,
      })
    ).toBeCloseTo(0.7, 2)
    // Two sparks of 1.05 at 1.6 rad/s: 2 x 1.05 x 1.6 / 2 PI; the Divine Halo adds a band of 0.7 per 250 ms
    expect(
      singleTargetRate({
        kind: "ward",
        sparkCount: 2,
        multiplier: 1.05,
        spinRadPerS: 1.6,
        bandMultiplier: 0,
        bandRehitMs: 250,
      })
    ).toBeCloseTo(0.535, 3)
    expect(
      singleTargetRate({
        kind: "ward",
        sparkCount: 3,
        multiplier: 1,
        spinRadPerS: 3,
        bandMultiplier: 0.7,
        bandRehitMs: 250,
      })
    ).toBeCloseTo(4.232, 3)
    expect(
      singleTargetRate({
        kind: "fan",
        cooldownMs: 1800,
        multiplier: 0.8,
        count: 1,
        spreadDeg: 0,
        bodyRadiusPx: 20,
        hitsPerProjectile: 2,
      })
    ).toBeCloseTo(0.89, 2)
  })
})

// Feature 028 T018 (research R6): Meteor Strike's aim and fall.
describe("densestCells", () => {
  const HALF = 480
  const CELL = 96
  const makeBuffers = () => ({
    counts: new Int32Array(100),
    out: new Float64Array(8),
  })
  /**
   * Feature 043 T009 (research R7): a view that holds the whole grid, for the cases that are about
   * the cells and not about the view.
   */
  const WIDE_VIEW: ViewRect = { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 }
  const run = (
    points: Array<[number, number, number]>,
    wanted = 4,
    origin: [number, number] = [0, 0],
    view: ViewRect = WIDE_VIEW
  ) => {
    const { counts, out } = makeBuffers()
    const found = densestCells(
      points.map((point) => point[0]),
      points.map((point) => point[1]),
      points.map((point) => point[2]),
      points.length,
      origin[0],
      origin[1],
      HALF,
      CELL,
      counts,
      out,
      wanted,
      view
    )
    return { found, out }
  }

  it("returns none for an empty field", () => {
    expect(run([]).found).toBe(0)
  })

  it("puts the cell centre of the fullest cluster first", () => {
    // Cell (5, 5) of the grid spans x, y in [0, 96): its centre is (48, 48)
    const cluster: Array<[number, number, number]> = [
      [10, 10, 1],
      [20, 30, 1],
      [90, 90, 1],
    ]
    const { found, out } = run([[-300, -300, 1], ...cluster])
    expect(found).toBe(2)
    expect([out[0], out[1]]).toEqual([48, 48])
    // The lone enemy's cell: x, y in [-384, -288): centre (-336, -336)
    expect([out[2], out[3]]).toEqual([-336, -336])
  })

  it("breaks ties by the cell nearest to the hero", () => {
    const { found, out } = run([
      [300, 0, 1],
      [-100, 0, 1],
    ])
    expect(found).toBe(2)
    // The cell of x = -100 is [-192, -96) -> centre -144; the cell of x = 300 is [288, 384) -> 336
    expect(out[0]).toBe(-144)
    expect(out[2]).toBe(336)
  })

  it("counts a boss BOSS_CELL_WEIGHT times", () => {
    const { found, out } = run(
      [
        [-200, 0, 1],
        [-210, 0, 1],
        [-220, 0, 1],
        [350, 350, 10],
      ],
      1
    )
    expect(found).toBe(1)
    // The boss cell [288, 384) in both axes
    expect([out[0], out[1]]).toEqual([336, 336])
  })

  it("ignores points outside the grid and returns at most `wanted` cells", () => {
    const outside = run([[500, 0, 1]])
    expect(outside.found).toBe(0)
    const many = run(
      Array.from({ length: 10 }, (_unused, index): [number, number, number] => [
        -400 + index * 96,
        0,
        1,
      ]),
      4
    )
    expect(many.found).toBe(4)
  })

  it("writes into the given buffers, reuses them, and does not read stale counts", () => {
    const { counts, out } = makeBuffers()
    const xs = [10]
    const ys = [10]
    const weights = [1]
    expect(densestCells(xs, ys, weights, 1, 0, 0, HALF, CELL, counts, out, 4, WIDE_VIEW)).toBe(1)
    // A second call over an empty field must not see the first call's counts
    expect(densestCells(xs, ys, weights, 0, 0, 0, HALF, CELL, counts, out, 4, WIDE_VIEW)).toBe(0)
    expect(counts.every((count) => count === 0)).toBe(true)
  })

  it("allocates nothing: it reads the inputs by index only", () => {
    const guard = <T extends object>(list: T): T =>
      new Proxy(list, {
        get(listTarget, property) {
          if (typeof property === "string" && /^\d+$/.test(property)) {
            return (listTarget as Record<string, unknown>)[property]
          }
          throw new Error(`densestCells read ${String(property)}`)
        },
      })
    const { counts, out } = makeBuffers()
    const xs = guard([10, 20, 30])
    const ys = guard([10, 20, 30])
    const weights = guard([1, 1, 1])
    expect(densestCells(xs, ys, weights, 3, 0, 0, HALF, CELL, counts, out, 4, WIDE_VIEW)).toBe(1)
  })

  // Feature 043 T009 (FR-019, SC-007, research R7): the meteor aims only at what is on screen
  describe("with the visible view", () => {
    /** A phone portrait view (390 x 844) centred on the hero at the origin. */
    const PHONE_VIEW: ViewRect = { left: -195, top: -422, right: 195, bottom: 422 }

    it("skips a crowd 300 px to the side on a phone even though it is inside the grid", () => {
      const offViewCrowd: Array<[number, number, number]> = [
        [300, 10, 1],
        [310, 20, 1],
        [320, 30, 1],
      ]
      expect(run(offViewCrowd, 4, [0, 0], PHONE_VIEW).found).toBe(0)
    })

    it("aims at the in-view enemy, not the bigger crowd off the view", () => {
      const { found, out } = run(
        [
          [300, 10, 1],
          [310, 20, 1],
          [320, 30, 1],
          [-100, 0, 1],
        ],
        4,
        [0, 0],
        PHONE_VIEW
      )
      expect(found).toBe(1)
      // The cell of x = -100 is [-192, -96) -> centre -144; y = 0 is [0, 96) -> 48
      expect([out[0], out[1]]).toEqual([-144, 48])
    })

    it("counts a crowd once it is 20 px inside the view", () => {
      const { found, out } = run(
        [
          [175, 10, 1],
          [175, 20, 1],
        ],
        4,
        [0, 0],
        PHONE_VIEW
      )
      expect(found).toBe(1)
      // x = 175 is in [96, 192) -> centre 144
      expect([out[0], out[1]]).toEqual([144, 48])
    })

    it("counts a point on the view edge, and still drops an in-view point outside the grid", () => {
      expect(run([[195, 0, 1]], 4, [0, 0], PHONE_VIEW).found).toBe(1)
      // A desktop view holds x = 500, but the grid (480 px each side) does not
      const desktopView: ViewRect = { left: -960, top: -540, right: 960, bottom: 540 }
      expect(run([[500, 0, 1]], 4, [0, 0], desktopView).found).toBe(0)
    })
  })
})

describe("meteorFallPoint and meteorShadowAt", () => {
  const target = { x: 100, y: 200 }
  const offset = { x: -260, y: -420 }

  it("starts at the target plus the offset, ends on the target, in a straight line", () => {
    const out = { x: 0, y: 0 }
    meteorFallPoint(0, target, offset, out)
    expect(out).toEqual({ x: -160, y: -220 })
    meteorFallPoint(1, target, offset, out)
    expect(out).toEqual({ x: 100, y: 200 })
    meteorFallPoint(0.5, target, offset, out)
    expect(out).toEqual({ x: -30, y: -10 })
  })

  it("clamps the progress", () => {
    const out = { x: 0, y: 0 }
    meteorFallPoint(-1, target, offset, out)
    expect(out).toEqual({ x: -160, y: -220 })
    meteorFallPoint(2, target, offset, out)
    expect(out).toEqual({ x: 100, y: 200 })
  })

  it("ramps the shadow scale and alpha linearly from start to end", () => {
    const shadow: MeteorShadow = { scale: 0, alpha: 0 }
    meteorShadowAt(0, shadow)
    expect(shadow.scale).toBeCloseTo(METEOR_SHADOW_SCALE_START, 12)
    expect(shadow.alpha).toBeCloseTo(METEOR_SHADOW_ALPHA_START, 12)
    meteorShadowAt(1, shadow)
    expect(shadow.scale).toBeCloseTo(METEOR_SHADOW_SCALE_END, 12)
    expect(shadow.alpha).toBeCloseTo(METEOR_SHADOW_ALPHA_END, 12)
    meteorShadowAt(0.5, shadow)
    expect(shadow.scale).toBeCloseTo(0.6, 12)
    expect(shadow.alpha).toBeCloseTo(0.3, 12)
    meteorShadowAt(7, shadow)
    expect(shadow.scale).toBeCloseTo(METEOR_SHADOW_SCALE_END, 12)
  })
})

// Feature 028 T034 (data-model section 5 Revision 1): the geometry and the re-hit rule of the ward.
describe("Golden Ward geometry", () => {
  it("isInWardBand: a target is in the band within reach of the orbit circle, edges included", () => {
    expect(isInWardBand(60, 60, 32)).toBe(true)
    expect(isInWardBand(92, 60, 32)).toBe(true)
    expect(isInWardBand(28, 60, 32)).toBe(true)
    expect(isInWardBand(92.01, 60, 32)).toBe(false)
    expect(isInWardBand(27.99, 60, 32)).toBe(false)
    // A big body on the hero spans the orbit
    expect(isInWardBand(0, 60, 68)).toBe(true)
  })

  it("wardTouchHalfAngle: the angle at which two circles just touch", () => {
    // Target on the orbit: the spark touches it while within 2 asin(reach / 2R) of its direction
    const onOrbit = wardTouchHalfAngle(60, 60, 32)
    expect(onOrbit).toBeCloseTo(2 * Math.asin(32 / 120), 9)
    // Verify against the plain distance between the two centres
    const orbX = 60 * Math.cos(onOrbit)
    const orbY = 60 * Math.sin(onOrbit)
    expect(Math.hypot(60 - orbX, 0 - orbY)).toBeCloseTo(32, 9)
  })

  it("wardTouchHalfAngle: -1 outside the band, PI when the body spans the orbit", () => {
    expect(wardTouchHalfAngle(93, 60, 32)).toBe(-1)
    expect(wardTouchHalfAngle(27, 60, 32)).toBe(-1)
    expect(wardTouchHalfAngle(0, 60, 68)).toBe(Math.PI)
    expect(wardTouchHalfAngle(5, 60, 68)).toBe(Math.PI)
    // A small body exactly on the hero touches nothing
    expect(wardTouchHalfAngle(0, 60, 32)).toBe(-1)
    // At the band edge the half angle is zero
    expect(wardTouchHalfAngle(92, 60, 32)).toBeCloseTo(0, 6)
  })

  it("wardSparkAngle: sparks are evenly spaced and turn together", () => {
    expect(wardSparkAngle(0, 4, 0)).toBe(0)
    expect(wardSparkAngle(1, 4, 0)).toBeCloseTo(Math.PI / 2, 9)
    expect(wardSparkAngle(3, 4, 1)).toBeCloseTo((3 * Math.PI) / 2 + 1, 9)
  })

  it("sparkTouchesTarget: within the half angle either side, across the +-PI seam", () => {
    expect(sparkTouchesTarget(0.2, 0, 0.3)).toBe(true)
    expect(sparkTouchesTarget(-0.3, 0, 0.3)).toBe(true)
    expect(sparkTouchesTarget(0.31, 0, 0.3)).toBe(false)
    // 3.0 and -3.0 are 0.283 rad apart through the seam
    expect(sparkTouchesTarget(3.0, -3.0, 0.3)).toBe(true)
    expect(sparkTouchesTarget(3.0, -3.0, 0.25)).toBe(false)
    // An angle far beyond one turn is folded
    expect(sparkTouchesTarget(0.1 + 4 * Math.PI, 0, 0.2)).toBe(true)
    expect(sparkTouchesTarget(1, 5, Math.PI)).toBe(true)
  })

  it("wardSparkRehitMs: 0.9 of a turn at the effective spin (Focus makes it shorter)", () => {
    expect(wardSparkRehitMs(3.5, 1)).toBeCloseTo((0.9 * 2 * Math.PI * 1000) / 3.5, 6)
    // Cooldown factor 0.7: the sparks turn 3.5 / 0.7 = 5 rad/s
    expect(wardSparkRehitMs(3.5, 0.7)).toBeCloseTo((0.9 * 2 * Math.PI * 1000) / 5, 6)
  })

  it("isRehitReady: never hit is ready; otherwise the window must have passed", () => {
    expect(isRehitReady(0, Number.NEGATIVE_INFINITY, 1000)).toBe(true)
    expect(isRehitReady(1249, 1000, 250)).toBe(false)
    expect(isRehitReady(1250, 1000, 250)).toBe(true)
  })
})

// ─── Typhoon (data-model §5 Revision 2; plan review W1) ───────────────────────────────────────────

describe("typhoonPointAt", () => {
  it("moves in a straight line at speedPxPerS from the start (an offset)", () => {
    const out: Point2 = { x: 99, y: 99 }

    typhoonPointAt(0, 1, 0, out)
    expect([out.x, out.y]).toEqual([0, 0])

    typhoonPointAt(1_000, 0, 1, out)
    expect(out.x).toBeCloseTo(0, 9)
    expect(out.y).toBeCloseTo(TYPHOON.speedPxPerS, 9)

    const dirX = Math.cos(0.6)
    const dirY = Math.sin(0.6)
    typhoonPointAt(TYPHOON.lifeMs, dirX, dirY, out)
    const travelled = (TYPHOON.speedPxPerS * TYPHOON.lifeMs) / 1_000
    expect(out.x).toBeCloseTo(dirX * travelled, 9)
    expect(out.y).toBeCloseTo(dirY * travelled, 9)
    expect(travelled).toBe(165)
  })
})

describe("typhoonTicksDue", () => {
  it("the spawn frame (previous -1, age 0) counts the tick at 0 ms exactly once", () => {
    expect(typhoonTicksDue(-1, 0)).toBe(1)
    expect(typhoonTicksDue(0, 10)).toBe(0)
  })

  it("ticks fall at 250 ms steps: a step counts the ticks in (previous, age]", () => {
    expect(typhoonTicksDue(240, 250)).toBe(1)
    expect(typhoonTicksDue(250, 260)).toBe(0)
    expect(typhoonTicksDue(0, 500)).toBe(2)
    expect(typhoonTicksDue(0, 249)).toBe(0)
    // One long step delivers every tick it covers
    expect(typhoonTicksDue(0, 1_000)).toBe(4)
  })

  it("a whole life sums to 6 ticks (0, 250, ..., 1250), none at 1500", () => {
    for (const stepMs of [7, 16.7, 33]) {
      let total = typhoonTicksDue(-1, 0)
      let previousMs = 0
      while (previousMs < TYPHOON.lifeMs) {
        const ageMs = Math.min(TYPHOON.lifeMs, previousMs + stepMs)
        total += typhoonTicksDue(previousMs, ageMs)
        previousMs = ageMs
      }
      expect(total).toBe(6)
    }
    expect(typhoonTicksDue(1_250, 1_500)).toBe(0)
    expect(typhoonTicksDue(1_240, 1_250)).toBe(1)
  })

  it("past the end of the life nothing more is due", () => {
    expect(typhoonTicksDue(1_500, 2_000)).toBe(0)
    // Only the tick at 1,250 ms is left in (1,000, 5,000]
    expect(typhoonTicksDue(1_000, 5_000)).toBe(1)
  })
})
