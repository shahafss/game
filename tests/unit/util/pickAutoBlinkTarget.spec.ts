import { describe, it, expect, vi } from "vitest"
import { pickAutoBlinkTarget } from "@/game/util/pickAutoBlinkTarget"

// FR-020: where the Mage lands when Void Blink targeting times out. Every case uses a seeded
// deterministic `random`; Math.random is never touched.

const WORLD_CLAMP = 1450
const MIN_DISTANCE = 200
const MARGIN = 24
const SEED_COUNT = 50
const MAX_CANDIDATES = 16

interface View {
  left: number
  right: number
  top: number
  bottom: number
}

/** Small deterministic generator (mulberry32). Returns values in [0, 1). */
const createSeededRandom = (seed: number): (() => number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = state
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

const seeds = Array.from({ length: SEED_COUNT }, (_, index) => index + 1)

const distanceBetween = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y)

/** A 390x844 phone view centred on the point (centreX, centreY). */
const phoneViewAround = (centreX: number, centreY: number): View => ({
  left: centreX - 195,
  right: centreX + 195,
  top: centreY - 422,
  bottom: centreY + 422,
})

describe("pickAutoBlinkTarget", () => {
  it("(a) lands inside the inset phone view, at least 200 px from the hero", () => {
    const hero = { x: 0, y: 0 }
    const view = phoneViewAround(0, 0)
    for (const seed of seeds) {
      const target = pickAutoBlinkTarget({
        view,
        margin: MARGIN,
        worldClamp: WORLD_CLAMP,
        hero,
        minDistance: MIN_DISTANCE,
        random: createSeededRandom(seed),
      })
      expect(target.x, `seed ${seed} x`).toBeGreaterThanOrEqual(view.left + MARGIN)
      expect(target.x, `seed ${seed} x`).toBeLessThanOrEqual(view.right - MARGIN)
      expect(target.y, `seed ${seed} y`).toBeGreaterThanOrEqual(view.top + MARGIN)
      expect(target.y, `seed ${seed} y`).toBeLessThanOrEqual(view.bottom - MARGIN)
      expect(distanceBetween(target, hero), `seed ${seed} distance`).toBeGreaterThanOrEqual(
        MIN_DISTANCE
      )
    }
  })

  it("(b) is deterministic for the same inputs and seed", () => {
    const run = () =>
      pickAutoBlinkTarget({
        view: phoneViewAround(0, 0),
        margin: MARGIN,
        worldClamp: WORLD_CLAMP,
        hero: { x: 0, y: 0 },
        minDistance: MIN_DISTANCE,
        random: createSeededRandom(7),
      })
    expect(run()).toEqual(run())
  })

  it("(c) works when the hero stands outside the allowed rectangle (camera pinned at the edge)", () => {
    const hero = { x: 1480, y: 0 }
    const view: View = { left: 1110, right: 1500, top: -422, bottom: 422 }
    for (const seed of seeds) {
      const target = pickAutoBlinkTarget({
        view,
        margin: MARGIN,
        worldClamp: WORLD_CLAMP,
        hero,
        minDistance: MIN_DISTANCE,
        random: createSeededRandom(seed),
      })
      expect(target.x, `seed ${seed} x`).toBeGreaterThanOrEqual(1134)
      expect(target.x, `seed ${seed} x`).toBeLessThanOrEqual(1450)
      expect(target.y, `seed ${seed} y`).toBeGreaterThanOrEqual(-398)
      expect(target.y, `seed ${seed} y`).toBeLessThanOrEqual(398)
      expect(distanceBetween(target, hero), `seed ${seed} distance`).toBeGreaterThanOrEqual(
        MIN_DISTANCE
      )
    }
  })

  it("(d) returns the 16th candidate when no spot 200 px away fits in a tiny view", () => {
    const view: View = { left: -50, right: 50, top: -50, bottom: 50 }
    const hero = { x: 10, y: 5 }
    const inset = 50 - MARGIN
    for (let seed = 1; seed <= 20; seed++) {
      const target = pickAutoBlinkTarget({
        view,
        margin: MARGIN,
        worldClamp: WORLD_CLAMP,
        hero,
        minDistance: MIN_DISTANCE,
        random: createSeededRandom(seed),
      })

      // Replay the same random sequence: two values (x, then y) per candidate.
      const replay = createSeededRandom(seed)
      let expected = { x: 0, y: 0 }
      for (let candidate = 0; candidate < MAX_CANDIDATES; candidate++) {
        expected = {
          x: -inset + replay() * (2 * inset),
          y: -inset + replay() * (2 * inset),
        }
      }

      expect(target.x, `seed ${seed} x`).toBeGreaterThanOrEqual(-inset)
      expect(target.x, `seed ${seed} x`).toBeLessThanOrEqual(inset)
      expect(target.y, `seed ${seed} y`).toBeGreaterThanOrEqual(-inset)
      expect(target.y, `seed ${seed} y`).toBeLessThanOrEqual(inset)
      expect(target.x, `seed ${seed} x`).toBeCloseTo(expected.x, 9)
      expect(target.y, `seed ${seed} y`).toBeCloseTo(expected.y, 9)
    }
  })

  it("(e) falls back to the un-inset view when the inset rectangle is empty", () => {
    const view: View = { left: -20, right: 20, top: -20, bottom: 20 }
    for (const seed of seeds) {
      const target = pickAutoBlinkTarget({
        view,
        margin: MARGIN,
        worldClamp: WORLD_CLAMP,
        hero: { x: 0, y: 0 },
        minDistance: MIN_DISTANCE,
        random: createSeededRandom(seed),
      })
      expect(target.x, `seed ${seed} x`).toBeGreaterThanOrEqual(view.left)
      expect(target.x, `seed ${seed} x`).toBeLessThanOrEqual(view.right)
      expect(target.y, `seed ${seed} y`).toBeGreaterThanOrEqual(view.top)
      expect(target.y, `seed ${seed} y`).toBeLessThanOrEqual(view.bottom)
    }
  })

  it("(f) stops after 16 samples when every candidate is the hero's own position", () => {
    const random = vi.fn(() => 0.5)
    const target = pickAutoBlinkTarget({
      view: phoneViewAround(0, 0),
      margin: MARGIN,
      worldClamp: WORLD_CLAMP,
      hero: { x: 0, y: 0 },
      minDistance: MIN_DISTANCE,
      random,
    })
    expect(random).toHaveBeenCalledTimes(MAX_CANDIDATES * 2)
    expect(target).toEqual({ x: 0, y: 0 })
  })

  it("(g) returns the hero position clamped to the world when the view is entirely outside it", () => {
    const view: View = { left: 1460, right: 1500, top: 0, bottom: 40 }
    const target = pickAutoBlinkTarget({
      view,
      margin: MARGIN,
      worldClamp: WORLD_CLAMP,
      hero: { x: 1487, y: -1490 },
      minDistance: MIN_DISTANCE,
      random: createSeededRandom(3),
    })
    expect(target).toEqual({ x: WORLD_CLAMP, y: -WORLD_CLAMP })
  })
})
