import {
  HEAL_FIELD_PAD_PX,
  HEAL_MIN_HERO_DIST_PX,
  HEAL_OBJECT_CLEARANCE_PX,
  HEAL_OBSTACLE_CLEARANCE_PX,
  HEAL_PLACEMENT_TRIES,
  HEAL_TOUCH_RADIUS_PX,
} from "@/data/healing.config"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"

// Feature 043 (contracts/rules.md "healPlacement.rules.ts"; research R2): where a meat lands.
// Pure and seeded; the same rng state and input give the same spot. Nothing allocates.

export interface HealPlacementInput {
  heroX: number
  heroY: number
  worldMin: number
  worldMax: number
  /** True when a circle at (x, y, radius) overlaps any obstacle (active flag ignored). */
  overlapsObstacle: (x: number, y: number, radius: number) => boolean
  /** Prop boxes as [centreX, centreY, halfWidth, halfHeight] quadruples. */
  propBoxes: Float32Array | readonly number[]
  /** Objects on the ground as [x, y] pairs. */
  objects: Float32Array | readonly number[]
  objectCount: number
}

const BOX_STRIDE = 4
const MIN_HERO_DIST_SQUARED = HEAL_MIN_HERO_DIST_PX * HEAL_MIN_HERO_DIST_PX
const OBJECT_CLEARANCE_SQUARED = HEAL_OBJECT_CLEARANCE_PX * HEAL_OBJECT_CLEARANCE_PX

const insideAnyPropBox = (x: number, y: number, boxes: Float32Array | readonly number[]): boolean => {
  for (let index = 0; index + BOX_STRIDE <= boxes.length; index += BOX_STRIDE) {
    if (
      Math.abs(x - boxes[index]) <= boxes[index + 2] + HEAL_TOUCH_RADIUS_PX &&
      Math.abs(y - boxes[index + 1]) <= boxes[index + 3] + HEAL_TOUCH_RADIUS_PX
    ) {
      return true
    }
  }
  return false
}

const nearAnyObject = (
  x: number,
  y: number,
  objects: Float32Array | readonly number[],
  objectCount: number
): boolean => {
  for (let index = 0; index < objectCount; index++) {
    const deltaX = x - objects[index * 2]
    const deltaY = y - objects[index * 2 + 1]
    if (deltaX * deltaX + deltaY * deltaY < OBJECT_CLEARANCE_SQUARED) return true
  }
  return false
}

/**
 * A seeded spot anywhere on the padded field. Each try draws x then y; a try is rejected when it is
 * near the hero, within the obstacle clearance of an obstacle, inside a prop box grown by the touch
 * radius, or near an object on the ground. After `HEAL_PLACEMENT_TRIES` failures the last try is
 * written (the caller pushes it out of obstacles). Returns the number of tries used.
 */
export const pickHealSpot = (
  rng: Rng,
  input: HealPlacementInput,
  out: { x: number; y: number }
): number => {
  const low = input.worldMin + HEAL_FIELD_PAD_PX
  const span = input.worldMax - HEAL_FIELD_PAD_PX - low
  for (let attempt = 1; attempt <= HEAL_PLACEMENT_TRIES; attempt++) {
    const x = low + rng() * span
    const y = low + rng() * span
    out.x = x
    out.y = y
    const heroDeltaX = x - input.heroX
    const heroDeltaY = y - input.heroY
    if (heroDeltaX * heroDeltaX + heroDeltaY * heroDeltaY < MIN_HERO_DIST_SQUARED) continue
    if (input.overlapsObstacle(x, y, HEAL_OBSTACLE_CLEARANCE_PX)) continue
    if (insideAnyPropBox(x, y, input.propBoxes)) continue
    if (nearAnyObject(x, y, input.objects, input.objectCount)) continue
    return attempt
  }
  return HEAL_PLACEMENT_TRIES
}

/** The rng of schedule entry `entryIndex` of a run. */
export const healEntryRng = (runSeed: string, entryIndex: number): Rng =>
  createRng(deriveSeed(runSeed, `heal:${entryIndex}`)).next
