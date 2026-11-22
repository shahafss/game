import { describe, expect, it } from "vitest"
import {
  FRAME_TIME_CAP_MS,
  PHYSICS_SLICE_MAX_MS,
  capFrameTime,
  physicsSlices,
} from "@/data/runClock.rules"
import type { PhysicsSlices } from "@/data/runClock.rules"

// Feature 039 T001 (contracts/run-clock.md; research R1, R2): the pure clock rules. One frame
// advances the run by the real frame time, capped; the physics step is cut into equal slices.

describe("constants", () => {
  it("caps a frame at 100 ms and a physics slice at 20 ms", () => {
    expect(FRAME_TIME_CAP_MS).toBe(100)
    expect(PHYSICS_SLICE_MAX_MS).toBe(20)
  })
})

describe("capFrameTime", () => {
  it.each([
    [-5, 0],
    [Number.NaN, 0],
    [0, 0],
    [8.333, 8.333],
    [99.9, 99.9],
    [100, 100],
    [250, 100],
  ])("turns %s ms into %s ms", (rawMs, expected) => {
    expect(capFrameTime(rawMs)).toBe(expected)
  })
})

describe("physicsSlices", () => {
  const scratch = (): PhysicsSlices => ({ count: -1, sliceMs: -1 })

  it.each([
    [0, 0],
    [-3, 0],
    [Number.NaN, 0],
    [3.3, 1],
    [8.333, 1],
    [16, 1],
    [16.667, 1],
    [17, 1],
    [20, 1],
    [20.1, 2],
    [33.4, 2],
    [100, 5],
    [400, 20],
  ])("cuts %s ms into %s slices", (gameDeltaMs, expectedCount) => {
    const result = physicsSlices(gameDeltaMs, scratch())

    expect(result.count).toBe(expectedCount)
    if (expectedCount === 0) return
    expect(result.sliceMs).toBeLessThanOrEqual(PHYSICS_SLICE_MAX_MS)
    expect(Math.abs(result.count * result.sliceMs - gameDeltaMs)).toBeLessThan(1e-9)
  })

  it("returns the same object it was given", () => {
    const out = scratch()

    expect(physicsSlices(33.4, out)).toBe(out)
  })

  it("writes a zero slice length when there is nothing to step", () => {
    const out = physicsSlices(0, scratch())

    expect(out.count).toBe(0)
    expect(out.sliceMs).toBe(0)
  })
})
