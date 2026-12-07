import { describe, expect, it } from "vitest"
import {
  HEAL_FIELD_PAD_PX,
  HEAL_MIN_HERO_DIST_PX,
  HEAL_OBJECT_CLEARANCE_PX,
  HEAL_OBSTACLE_CLEARANCE_PX,
  HEAL_PLACEMENT_TRIES,
  HEAL_TOUCH_RADIUS_PX,
} from "@/data/healing.config"
import { healEntryRng, pickHealSpot } from "@/data/healPlacement.rules"
import type { HealPlacementInput } from "@/data/healPlacement.rules"
import { buildObstacleLayout } from "@/data/obstacleLayout.rules"
import { createObstacleField, obstacleOverlapsCircle } from "@/data/obstacleCollision.rules"
import { buildPropBoxes, buildPropLayout } from "@/data/stageLayout.rules"
import { LOOKS } from "@/data/stageLooks.config"
import { STAGES } from "@/data/stages.config"
import { createRng, deriveSeed } from "@/data/rng"
import { WORLD_MAX_PX, WORLD_MIN_PX } from "@/data/world.config"
import { lookFrameSizes } from "tests/helpers/meadowFrameSizes"

// Feature 043 T002 (FR-007, SC-003, SC-004; research R2): where a meat lands.

const RUN_SEED = "0123456789abcdef0123456789abcdef"
const SEED_COUNT = 1000
const SAMPLE_OBJECTS = new Float32Array([300, 300, -400, 250, 700, -600, -900, -900, 1100, 1000])
const spot = () => ({ x: 0, y: 0 })

const seedOf = (index: number): string => deriveSeed(RUN_SEED, `seed:${index}`)
const rngFor = (index: number) => healEntryRng(seedOf(index), 0)

const emptyInput = (heroX = 0, heroY = 0): HealPlacementInput => ({
  heroX,
  heroY,
  worldMin: WORLD_MIN_PX,
  worldMax: WORLD_MAX_PX,
  overlapsObstacle: () => false,
  propBoxes: new Float32Array(0),
  objects: new Float32Array(0),
  objectCount: 0,
})

describe("healEntryRng", () => {
  it("is the rng of the derived heal seed", () => {
    const expected = createRng(deriveSeed(RUN_SEED, "heal:3")).next
    const actual = healEntryRng(RUN_SEED, 3)
    expect([actual(), actual(), actual()]).toEqual([expected(), expected(), expected()])
  })
})

describe("pickHealSpot", () => {
  it("gives the same spot for the same seed, entry and input, and another for another entry", () => {
    const first = spot()
    const second = spot()
    const other = spot()
    pickHealSpot(healEntryRng(RUN_SEED, 0), emptyInput(), first)
    pickHealSpot(healEntryRng(RUN_SEED, 0), emptyInput(), second)
    pickHealSpot(healEntryRng(RUN_SEED, 1), emptyInput(), other)
    expect(second).toEqual(first)
    expect(other).not.toEqual(first)
  })

  it("uses exactly the tries when nothing can succeed", () => {
    const out = spot()
    const input = { ...emptyInput(), overlapsObstacle: () => true }
    expect(pickHealSpot(rngFor(0), input, out)).toBe(HEAL_PLACEMENT_TRIES)
    expect(Number.isFinite(out.x) && Number.isFinite(out.y)).toBe(true)
  })

  it("writes the last try when every try fails", () => {
    const rng = rngFor(5)
    const expectedRng = rngFor(5)
    let lastX = 0
    let lastY = 0
    const low = WORLD_MIN_PX + HEAL_FIELD_PAD_PX
    const span = WORLD_MAX_PX - HEAL_FIELD_PAD_PX - low
    for (let attempt = 0; attempt < HEAL_PLACEMENT_TRIES; attempt++) {
      lastX = low + expectedRng() * span
      lastY = low + expectedRng() * span
    }
    const out = spot()
    pickHealSpot(rng, { ...emptyInput(), overlapsObstacle: () => true }, out)
    expect(out.x).toBeCloseTo(lastX, 6)
    expect(out.y).toBeCloseTo(lastY, 6)
  })

  it("rejects a spot inside a prop box grown by the touch radius", () => {
    // One box covering the whole field leaves no room.
    const input = { ...emptyInput(), propBoxes: new Float32Array([0, 0, 5000, 5000]) }
    expect(pickHealSpot(rngFor(1), input, spot())).toBe(HEAL_PLACEMENT_TRIES)
  })

  it("rejects a spot near an object and ignores objects past objectCount", () => {
    // The hero stands far away, so only the object clearance can reject a try. The points form a grid
    // under 80 px apart over the whole field: almost every try lands within 40 px of one of them.
    const grid: number[] = []
    for (let x = WORLD_MIN_PX; x <= WORLD_MAX_PX; x += 60) {
      for (let y = WORLD_MIN_PX; y <= WORLD_MAX_PX; y += 60) grid.push(x, y)
    }
    const objects = new Float32Array(grid)
    const hero = { heroX: 1400, heroY: 1400 }
    for (let seedIndex = 0; seedIndex < 5; seedIndex++) {
      const blocked = { ...emptyInput(), ...hero, objects, objectCount: objects.length / 2 }
      const out = spot()
      const tries = pickHealSpot(rngFor(seedIndex), blocked, out)
      expect(tries).toBeGreaterThan(1)
      if (tries < HEAL_PLACEMENT_TRIES) {
        for (let index = 0; index < objects.length; index += 2) {
          expect(
            Math.hypot(out.x - objects[index], out.y - objects[index + 1])
          ).toBeGreaterThanOrEqual(HEAL_OBJECT_CLEARANCE_PX)
        }
      }
      // The same layout counted as zero objects blocks nothing.
      const ignored = { ...emptyInput(), ...hero, objects, objectCount: 0 }
      expect(pickHealSpot(rngFor(seedIndex), ignored, spot())).toBe(1)
    }
  })

  const FIRST_MID_LAST = [1, 26, 46, 2, 27, 47, 3, 28, 48, 4, 29, 49, 5, 30, 50]
  it.each(FIRST_MID_LAST)("stage %i: every spot is valid over 1,000 seeds", (stageNumber) => {
    const { lookId } = STAGES[stageNumber - 1]
    const art = LOOKS[lookId].art
    if (art === null) throw new Error("Every look has art")
    const frameSizes = lookFrameSizes(lookId)
    const obstacles = buildObstacleLayout(stageNumber, lookId, art)
    const field = createObstacleField(obstacles, art.obstacles)
    const propBoxes = buildPropBoxes(
      buildPropLayout(stageNumber, lookId, art, obstacles, frameSizes),
      art,
      frameSizes
    )
    const overlapsObstacle = (x: number, y: number, radius: number): boolean => {
      for (let index = 0; index < field.count; index++) {
        if (obstacleOverlapsCircle(field, index, x, y, radius)) return true
      }
      return false
    }
    const heroRng = createRng(deriveSeed(RUN_SEED, `hero:${stageNumber}`)).next
    const low = WORLD_MIN_PX + HEAL_FIELD_PAD_PX
    const high = WORLD_MAX_PX - HEAL_FIELD_PAD_PX
    const quadrants = new Set<string>()
    let farthest = 0
    let skippedPlacements = 0

    for (let seedIndex = 0; seedIndex < SEED_COUNT; seedIndex++) {
      const heroPositions = [
        [0, 0],
        [low + heroRng() * (high - low), low + heroRng() * (high - low)],
      ]
      for (const [heroX, heroY] of heroPositions) {
        const input: HealPlacementInput = {
          heroX,
          heroY,
          worldMin: WORLD_MIN_PX,
          worldMax: WORLD_MAX_PX,
          overlapsObstacle,
          propBoxes,
          objects: SAMPLE_OBJECTS,
          objectCount: SAMPLE_OBJECTS.length / 2,
        }
        const out = spot()
        const tries = pickHealSpot(rngFor(seedIndex), input, out)
        // A placement that ran out of tries is resolved by the caller; R2 says it never happens on
        // the real layouts, so count it and expect none.
        if (tries >= HEAL_PLACEMENT_TRIES) {
          skippedPlacements++
          continue
        }

        expect(out.x).toBeGreaterThanOrEqual(low)
        expect(out.x).toBeLessThanOrEqual(high)
        expect(out.y).toBeGreaterThanOrEqual(low)
        expect(out.y).toBeLessThanOrEqual(high)
        expect(Math.hypot(out.x - heroX, out.y - heroY)).toBeGreaterThanOrEqual(
          HEAL_MIN_HERO_DIST_PX
        )
        expect(overlapsObstacle(out.x, out.y, HEAL_OBSTACLE_CLEARANCE_PX)).toBe(false)
        for (let box = 0; box < propBoxes.length; box += 4) {
          const inside =
            Math.abs(out.x - propBoxes[box]) <= propBoxes[box + 2] + HEAL_TOUCH_RADIUS_PX &&
            Math.abs(out.y - propBoxes[box + 1]) <= propBoxes[box + 3] + HEAL_TOUCH_RADIUS_PX
          expect(inside).toBe(false)
        }
        for (let index = 0; index < SAMPLE_OBJECTS.length; index += 2) {
          expect(
            Math.hypot(out.x - SAMPLE_OBJECTS[index], out.y - SAMPLE_OBJECTS[index + 1])
          ).toBeGreaterThanOrEqual(HEAL_OBJECT_CLEARANCE_PX)
        }
        if (heroX === 0 && heroY === 0) {
          quadrants.add(`${Math.sign(out.x)},${Math.sign(out.y)}`)
          farthest = Math.max(farthest, Math.hypot(out.x, out.y))
        }
      }
    }
    expect(skippedPlacements).toBe(0)
    expect(quadrants.size).toBe(4)
    expect(farthest).toBeGreaterThanOrEqual(1000)
  })
})
