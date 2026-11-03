import { describe, expect, it } from "vitest"
import { ARENA_RADIUS_PX, arenaCentre, bossSpawnPoint, clampToCircle } from "@/data/arena.rules"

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

describe("bossSpawnPoint", () => {
  it("is inside the circle and at least 0.6 x radius from the hero", () => {
    const centre = { x: 0, y: 0 }
    const out = { x: 0, y: 0 }
    for (let heroX = WORLD_MIN; heroX <= WORLD_MAX; heroX += 300) {
      for (let heroY = WORLD_MIN; heroY <= WORLD_MAX; heroY += 300) {
        arenaCentre(heroX, heroY, WORLD_MIN, WORLD_MAX, ARENA_RADIUS_PX, centre)
        bossSpawnPoint(heroX, heroY, centre.x, centre.y, ARENA_RADIUS_PX, out)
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
    bossSpawnPoint(10, 10, 10, 10, ARENA_RADIUS_PX, first)
    bossSpawnPoint(10, 10, 10, 10, ARENA_RADIUS_PX, second)
    expect(first).toEqual(second)
  })
})
