import { describe, expect, it } from "vitest"
import {
  ARENA_RADIUS_PX,
  BOSS_VIEW_INSET_PX,
  arenaCentre,
  bossSpawnPoint,
  clampToCircle,
} from "@/data/arena.rules"
import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"

// Feature 015 T006 (research R5; FR-011): the boss arena as pure geometry.
const WORLD_MIN = -1500
const WORLD_MAX = 1500
/** Extra room kept between the arena wall and the world edge (the caller passes bounds shrunk by it). */
const PAD = 0

const fitsInWorld = (centre: { x: number; y: number }): boolean =>
  centre.x - ARENA_RADIUS_PX >= WORLD_MIN + PAD &&
  centre.x + ARENA_RADIUS_PX <= WORLD_MAX - PAD &&
  centre.y - ARENA_RADIUS_PX >= WORLD_MIN + PAD &&
  centre.y + ARENA_RADIUS_PX <= WORLD_MAX - PAD

describe("arenaCentre", () => {
  it("has a radius of 400 px", () => {
    expect(ARENA_RADIUS_PX).toBe(400)
  })

  it("keeps a hero at the map centre where it is", () => {
    const out = { x: 99, y: 99 }
    arenaCentre(0, 0, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX, out)
    expect(out).toEqual({ x: 0, y: 0 })
  })

  it("moves a hero 100 px from the edge inward so the arena fits", () => {
    const out = { x: 0, y: 0 }
    arenaCentre(-1400, 0, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX, out)
    expect(out).toEqual({ x: -1100, y: 0 })
    expect(fitsInWorld(out)).toBe(true)
    arenaCentre(1450, -1480, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX, out)
    expect(out).toEqual({ x: 1100, y: -1100 })
    expect(fitsInWorld(out)).toBe(true)
  })

  it("always fits for heroes anywhere in the world", () => {
    const out = { x: 0, y: 0 }
    for (let heroX = WORLD_MIN; heroX <= WORLD_MAX; heroX += 250) {
      for (let heroY = WORLD_MIN; heroY <= WORLD_MAX; heroY += 250) {
        arenaCentre(heroX, heroY, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX, out)
        expect(fitsInWorld(out), `${heroX},${heroY}`).toBe(true)
      }
    }
  })
})

describe("clampToCircle", () => {
  it("leaves a point inside unchanged and returns false", () => {
    const out = { x: 0, y: 0 }
    expect(clampToCircle(30, 40, 0, 0, 100, out)).toBe(false)
    expect(out).toEqual({ x: 30, y: 40 })
  })

  it("moves a point outside onto the circle and returns true", () => {
    const out = { x: 0, y: 0 }
    expect(clampToCircle(300, 400, 0, 0, 100, out)).toBe(true)
    expect(out.x).toBeCloseTo(60, 9)
    expect(out.y).toBeCloseTo(80, 9)
  })

  it("clamps around a centre that is not the origin", () => {
    const out = { x: 0, y: 0 }
    expect(clampToCircle(1000, 500, 500, 500, 100, out)).toBe(true)
    expect(out.x).toBeCloseTo(600, 9)
    expect(out.y).toBeCloseTo(500, 9)
  })

  it("treats a point on the circle as inside", () => {
    const out = { x: 0, y: 0 }
    expect(clampToCircle(100, 0, 0, 0, 100, out)).toBe(false)
  })
})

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

/** `view` shrunk by BOSS_VIEW_INSET_PX on every side. */
const shrunk = (view: ViewRect): ViewRect => ({
  left: view.left + BOSS_VIEW_INSET_PX,
  top: view.top + BOSS_VIEW_INSET_PX,
  right: view.right - BOSS_VIEW_INSET_PX,
  bottom: view.bottom - BOSS_VIEW_INSET_PX,
})

describe("bossSpawnPoint", () => {
  // Feature 043 (research R8): bossSpawnPoint takes the visible view. With a desktop view (1920 x
  // 1080) on the hero, today's point is always inside it, so the feature 015 rule holds unchanged.
  it("is inside the circle and at least 0.6 x radius from the hero", () => {
    const centre = { x: 0, y: 0 }
    const out = { x: 0, y: 0 }
    for (let heroX = WORLD_MIN; heroX <= WORLD_MAX; heroX += 300) {
      for (let heroY = WORLD_MIN; heroY <= WORLD_MAX; heroY += 300) {
        arenaCentre(heroX, heroY, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX, centre)
        const desktop = centredView(heroX, heroY, 1_920, 1_080)
        bossSpawnPoint(heroX, heroY, centre.x, centre.y, ARENA_RADIUS_PX, desktop, out)
        const fromCentre = Math.hypot(out.x - centre.x, out.y - centre.y)
        const fromHero = Math.hypot(out.x - heroX, out.y - heroY)
        expect(fromCentre, `${heroX},${heroY}`).toBeLessThanOrEqual(ARENA_RADIUS_PX)
        expect(fromHero, `${heroX},${heroY}`).toBeGreaterThanOrEqual(0.6 * ARENA_RADIUS_PX - 1e-9)
      }
    }
  })

  it("is deterministic when the hero stands on the centre", () => {
    const first = { x: 0, y: 0 }
    const second = { x: 0, y: 0 }
    const view = centredView(10, 10, 390, 844)
    bossSpawnPoint(10, 10, 10, 10, ARENA_RADIUS_PX, view, first)
    bossSpawnPoint(10, 10, 10, 10, ARENA_RADIUS_PX, view, second)
    expect(first).toEqual(second)
  })
})

// Feature 043 T012 (research R8; contracts/rules.md "Boss"; FR-024): the boss starts inside the
// visible view shrunk by BOSS_VIEW_INSET_PX.
describe("bossSpawnPoint in the visible view (feature 043)", () => {
  it("names the 48 px inset", () => {
    expect(BOSS_VIEW_INSET_PX).toBe(48)
  })

  it("puts the boss 280 px above a hero on the arena centre on a phone view", () => {
    // Today's point (280 px right) is outside the 390 px wide view; up is the next candidate.
    const out = { x: 0, y: 0 }
    const phone = centredView(0, 0, 390, 844)
    bossSpawnPoint(0, 0, 0, 0, ARENA_RADIUS_PX, phone, out)
    expect(out).toEqual({ x: 0, y: -280 })
    expect(isInView(out.x, out.y, shrunk(phone))).toBe(true)
  })

  it("keeps today's point (280 px right) on a desktop view", () => {
    const out = { x: 0, y: 0 }
    bossSpawnPoint(0, 0, 0, 0, ARENA_RADIUS_PX, centredView(0, 0, 1_920, 1_080), out)
    expect(out).toEqual({ x: 280, y: 0 })
  })

  it("keeps today's direction towards the centre when it lies in the view", () => {
    // The hero 100 px above the centre: today's point is 280 px straight down, inside the phone view.
    const out = { x: 0, y: 0 }
    bossSpawnPoint(0, -100, 0, 0, ARENA_RADIUS_PX, centredView(0, -100, 390, 844), out)
    expect(out.x).toBeCloseTo(0, 9)
    expect(out.y).toBeCloseTo(180, 9)
  })

  it("takes down, then left, when the earlier candidates fail", () => {
    // A landscape view 1000 x 500 on a hero on the centre: right is in view, so it wins...
    const out = { x: 0, y: 0 }
    bossSpawnPoint(0, 0, 0, 0, ARENA_RADIUS_PX, centredView(0, 0, 1_000, 500), out)
    expect(out).toEqual({ x: 280, y: 0 })
    // ...but with the view's right part cut off (a view from -700 to 200), right fails, up and down
    // are outside the 500 px tall view, and left wins.
    const leftView: ViewRect = { left: -700, top: -250, right: 200, bottom: 250 }
    bossSpawnPoint(0, 0, 0, 0, ARENA_RADIUS_PX, leftView, out)
    expect(out).toEqual({ x: -280, y: 0 })
    // A tall view cut off above the hero: right and up fail, down wins.
    const downView: ViewRect = { left: -195, top: -100, right: 195, bottom: 700 }
    bossSpawnPoint(0, 0, 0, 0, ARENA_RADIUS_PX, downView, out)
    expect(out).toEqual({ x: 0, y: 280 })
  })

  it("skips a candidate outside the arena (more than radius - 60 from its centre)", () => {
    // Hero 1,400 px left of the world centre: the arena centre is (-1_100, 0). Up and down lie
    // 300 px across and 280 px along from the centre (410 px), outside the arena; left leaves the
    // view. Today's point (-1_120, 0) is clamped into the shrunk phone view instead.
    const out = { x: 0, y: 0 }
    const centre = { x: 0, y: 0 }
    arenaCentre(-1_400, 0, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX, centre)
    expect(centre).toEqual({ x: -1_100, y: 0 })
    const phone = centredView(-1_400, 0, 390, 844)
    bossSpawnPoint(-1_400, 0, centre.x, centre.y, ARENA_RADIUS_PX, phone, out)
    expect(out).toEqual({ x: -1_400 + 195 - BOSS_VIEW_INSET_PX, y: 0 })
  })

  it("puts the boss inside the shrunk view for a hero near any border or corner", () => {
    const centre = { x: 0, y: 0 }
    const out = { x: 0, y: 0 }
    const NEAR = 1_400
    for (const heroX of [-NEAR, 0, NEAR]) {
      for (const heroY of [-NEAR, 0, NEAR]) {
        for (const [width, height] of [
          [390, 844],
          [1_920, 1_080],
        ]) {
          arenaCentre(heroX, heroY, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX, centre)
          const view = centredView(heroX, heroY, width, height)
          bossSpawnPoint(heroX, heroY, centre.x, centre.y, ARENA_RADIUS_PX, view, out)
          expect(isInView(out.x, out.y, shrunk(view)), `${heroX},${heroY} ${width}`).toBe(true)
        }
      }
    }
  })

  it("stays at least 0.6 x radius from the hero whenever a candidate fits (phone view)", () => {
    // Away from the border the arena centre is the hero, so up always fits on a phone.
    const centre = { x: 0, y: 0 }
    const out = { x: 0, y: 0 }
    for (let heroX = -1_000; heroX <= 1_000; heroX += 250) {
      for (let heroY = -1_000; heroY <= 1_000; heroY += 250) {
        arenaCentre(heroX, heroY, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX, centre)
        bossSpawnPoint(
          heroX,
          heroY,
          centre.x,
          centre.y,
          ARENA_RADIUS_PX,
          centredView(heroX, heroY, 390, 844),
          out
        )
        expect(Math.hypot(out.x - heroX, out.y - heroY)).toBeGreaterThanOrEqual(
          0.6 * ARENA_RADIUS_PX
        )
        expect(Math.hypot(out.x - centre.x, out.y - centre.y)).toBeLessThanOrEqual(ARENA_RADIUS_PX)
      }
    }
  })

  it("treats a zero-size view as the 390 x 844 view centred on the hero", () => {
    const fromZero = { x: 0, y: 0 }
    const fromPhone = { x: 0, y: 0 }
    const zero: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    bossSpawnPoint(50, -30, 50, -30, ARENA_RADIUS_PX, zero, fromZero)
    bossSpawnPoint(50, -30, 50, -30, ARENA_RADIUS_PX, centredView(50, -30, 390, 844), fromPhone)
    expect(fromZero).toEqual(fromPhone)
    expect(fromZero).toEqual({ x: 50, y: -310 })
  })

  it("keeps today's point when the view shrunk by 48 px is still empty", () => {
    // A 60 x 60 view: shrunk by 48 px on every side it is inverted.
    const out = { x: 0, y: 0 }
    bossSpawnPoint(0, 0, 0, 0, ARENA_RADIUS_PX, centredView(0, 0, 60, 60), out)
    expect(out).toEqual({ x: 280, y: 0 })
  })
})
