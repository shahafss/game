import { describe, expect, it } from "vitest"
import { healArrowPlacement } from "@/data/healArrow.rules"
import type { HealArrowPlacement } from "@/data/healArrow.rules"
import {
  HEAL_ARROW_BOTTOM_MARGIN_PX,
  HEAL_ARROW_ICON_GAP_PX,
  HEAL_ARROW_SIDE_MARGIN_PX,
  HEAL_ARROW_TOP_MARGIN_PX,
} from "@/data/healing.config"

// Feature 043 Revision 3 T017 (FR-032, SC-010): the screen-space edge arrow of an off-screen pickup.

const WIDTH = 390
const HEIGHT = 844
const ORIGIN_X = WIDTH / 2
const ORIGIN_Y = HEIGHT / 2
const RIGHT = WIDTH - HEAL_ARROW_SIDE_MARGIN_PX
const LEFT = HEAL_ARROW_SIDE_MARGIN_PX
const TOP = HEAL_ARROW_TOP_MARGIN_PX
const BOTTOM = HEIGHT - HEAL_ARROW_BOTTOM_MARGIN_PX

const makeOut = (): HealArrowPlacement => ({ x: -1, y: -1, angle: -1, iconX: -1, iconY: -1 })

const place = (targetX: number, targetY: number, originX = ORIGIN_X, originY = ORIGIN_Y) => {
  const out = makeOut()
  const shown = healArrowPlacement(originX, originY, targetX, targetY, WIDTH, HEIGHT, out)
  return { shown, out }
}

const degreesApart = (a: number, b: number): number => {
  const twoPi = Math.PI * 2
  const diff = Math.abs(((((a - b) % twoPi) + twoPi * 1.5) % twoPi) - Math.PI)
  return (diff * 180) / Math.PI
}

describe("healArrowPlacement", () => {
  it("returns false and leaves out untouched for a target inside the screen, edges included", () => {
    const targets: Array<[number, number]> = [
      [ORIGIN_X, ORIGIN_Y],
      [0, 0],
      [WIDTH, HEIGHT],
      [0, HEIGHT],
      [WIDTH, 0],
      [WIDTH / 2, 0],
    ]
    for (const [targetX, targetY] of targets) {
      const { shown, out } = place(targetX, targetY)
      expect(shown).toBe(false)
      expect(out).toEqual(makeOut())
    }
  })

  it("returns true for a target just outside the screen", () => {
    expect(place(WIDTH + 0.5, ORIGIN_Y).shown).toBe(true)
    expect(place(ORIGIN_X, HEIGHT + 0.5).shown).toBe(true)
    expect(place(-0.5, ORIGIN_Y).shown).toBe(true)
    expect(place(ORIGIN_X, -0.5).shown).toBe(true)
  })

  it("puts the arrow on the right, left, top and bottom edge of the inner rectangle", () => {
    const right = place(WIDTH + 400, ORIGIN_Y).out
    expect(right.x).toBeCloseTo(RIGHT, 6)
    expect(right.y).toBeCloseTo(ORIGIN_Y, 6)
    expect(right.angle).toBeCloseTo(0, 6)

    const left = place(-400, ORIGIN_Y).out
    expect(left.x).toBeCloseTo(LEFT, 6)
    expect(left.y).toBeCloseTo(ORIGIN_Y, 6)
    expect(Math.abs(left.angle)).toBeCloseTo(Math.PI, 6)

    const up = place(ORIGIN_X, -600).out
    expect(up.x).toBeCloseTo(ORIGIN_X, 6)
    expect(up.y).toBeCloseTo(TOP, 6)
    expect(up.angle).toBeCloseTo(-Math.PI / 2, 6)

    const down = place(ORIGIN_X, HEIGHT + 600).out
    expect(down.x).toBeCloseTo(ORIGIN_X, 6)
    expect(down.y).toBeCloseTo(BOTTOM, 6)
    expect(down.angle).toBeCloseTo(Math.PI / 2, 6)
  })

  it("handles the four diagonals: on the inner rectangle, angle within 1 degree of atan2", () => {
    const diagonals: Array<[number, number]> = [
      [WIDTH + 500, HEIGHT + 500],
      [-500, HEIGHT + 500],
      [WIDTH + 500, -500],
      [-500, -500],
    ]
    for (const [targetX, targetY] of diagonals) {
      const { shown, out } = place(targetX, targetY)
      expect(shown).toBe(true)
      expect(out.x).toBeGreaterThanOrEqual(LEFT - 1e-6)
      expect(out.x).toBeLessThanOrEqual(RIGHT + 1e-6)
      expect(out.y).toBeGreaterThanOrEqual(TOP - 1e-6)
      expect(out.y).toBeLessThanOrEqual(BOTTOM + 1e-6)
      const onVerticalEdge = Math.abs(out.x - LEFT) < 1e-6 || Math.abs(out.x - RIGHT) < 1e-6
      const onHorizontalEdge = Math.abs(out.y - TOP) < 1e-6 || Math.abs(out.y - BOTTOM) < 1e-6
      expect(onVerticalEdge || onHorizontalEdge).toBe(true)
      const expected = Math.atan2(targetY - ORIGIN_Y, targetX - ORIGIN_X)
      expect(degreesApart(out.angle, expected)).toBeLessThan(1)
    }
  })

  it("keeps the arrow on the line from the origin to the target", () => {
    const targetX = WIDTH + 300
    const targetY = ORIGIN_Y - 200
    const { out } = place(targetX, targetY)
    const lineAngle = Math.atan2(out.y - ORIGIN_Y, out.x - ORIGIN_X)
    expect(degreesApart(lineAngle, out.angle)).toBeLessThan(0.01)
  })

  it("never lets the arrow rise above HEAL_ARROW_TOP_MARGIN_PX", () => {
    for (let step = 0; step < 36; step++) {
      const heading = (step / 36) * Math.PI * 2
      const targetX = ORIGIN_X + Math.cos(heading) * 2_000
      const targetY = ORIGIN_Y + Math.sin(heading) * 2_000
      const { out } = place(targetX, targetY)
      expect(out.y).toBeGreaterThanOrEqual(HEAL_ARROW_TOP_MARGIN_PX - 1e-6)
    }
  })

  it("places the icon HEAL_ARROW_ICON_GAP_PX back from the arrow towards the origin", () => {
    const { out } = place(WIDTH + 500, ORIGIN_Y - 300)
    expect(Math.hypot(out.iconX - out.x, out.iconY - out.y)).toBeCloseTo(HEAL_ARROW_ICON_GAP_PX, 6)
    expect(out.iconX).toBeCloseTo(out.x - Math.cos(out.angle) * HEAL_ARROW_ICON_GAP_PX, 6)
    expect(out.iconY).toBeCloseTo(out.y - Math.sin(out.angle) * HEAL_ARROW_ICON_GAP_PX, 6)
  })

  it("still points at the target from an off-centre origin (camera lag)", () => {
    const originX = 250
    const originY = 300
    const targetX = -200
    const targetY = 100
    const { shown, out } = place(targetX, targetY, originX, originY)
    expect(shown).toBe(true)
    expect(out.x).toBeCloseTo(LEFT, 6)
    expect(degreesApart(out.angle, Math.atan2(targetY - originY, targetX - originX))).toBeLessThan(
      1
    )
    const lineAngle = Math.atan2(out.y - originY, out.x - originX)
    expect(degreesApart(lineAngle, out.angle)).toBeLessThan(0.01)
  })

  it("clamps an origin outside the inner rectangle into it", () => {
    // Origin in the top margin strip and past the right margin; the target far to the right.
    const { shown, out } = place(WIDTH + 500, 60, WIDTH - 5, 60)
    expect(shown).toBe(true)
    expect(out.x).toBeCloseTo(RIGHT, 6)
    expect(out.y).toBeGreaterThanOrEqual(TOP - 1e-6)
    expect(out.y).toBeLessThanOrEqual(BOTTOM + 1e-6)
    // The angle is measured from the clamped origin (the left strip x stays, y moves down to TOP).
    const clampedX = RIGHT
    const clampedY = TOP
    expect(degreesApart(out.angle, Math.atan2(60 - clampedY, WIDTH + 500 - clampedX))).toBeLessThan(
      1
    )
  })

  it("produces no NaN on a screen smaller than the margins", () => {
    const out = makeOut()
    const shown = healArrowPlacement(20, 20, 400, 300, 40, 60, out)
    expect(shown).toBe(true)
    for (const value of [out.x, out.y, out.angle, out.iconX, out.iconY]) {
      expect(Number.isFinite(value)).toBe(true)
    }
    // The inner rectangle collapses to its centre.
    expect(out.x).toBeCloseTo(20, 6)
  })

  it("writes into the given out object and allocates no result", () => {
    const out = makeOut()
    const first = healArrowPlacement(ORIGIN_X, ORIGIN_Y, WIDTH + 100, ORIGIN_Y, WIDTH, HEIGHT, out)
    const afterFirst = { ...out }
    const second = healArrowPlacement(ORIGIN_X, ORIGIN_Y, -100, ORIGIN_Y, WIDTH, HEIGHT, out)
    expect(first).toBe(true)
    expect(second).toBe(true)
    expect(out.x).not.toBe(afterFirst.x)
  })
})
