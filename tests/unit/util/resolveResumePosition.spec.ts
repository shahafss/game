import { describe, it, expect } from "vitest"
import { resolveResumePosition } from "@/game/util/resolveResumePosition"

const WORLD_MIN = -2000
const WORLD_MAX = 2000

describe("resolveResumePosition", () => {
  it("returns an in-bounds point unchanged", () => {
    expect(resolveResumePosition({ x: 400, y: -300 }, WORLD_MIN, WORLD_MAX)).toEqual({
      x: 400,
      y: -300,
    })
  })

  it("clamps out-of-bounds coordinates per axis", () => {
    expect(resolveResumePosition({ x: 5000, y: -9000 }, WORLD_MIN, WORLD_MAX)).toEqual({
      x: WORLD_MAX,
      y: WORLD_MIN,
    })
    expect(resolveResumePosition({ x: -2500, y: 100 }, WORLD_MIN, WORLD_MAX)).toEqual({
      x: WORLD_MIN,
      y: 100,
    })
  })

  it("falls back to the origin when the saved position is missing", () => {
    expect(resolveResumePosition(undefined, WORLD_MIN, WORLD_MAX)).toEqual({ x: 0, y: 0 })
  })

  it("falls back to the origin when a coordinate is not finite", () => {
    expect(resolveResumePosition({ x: NaN, y: 10 }, WORLD_MIN, WORLD_MAX)).toEqual({ x: 0, y: 0 })
    expect(resolveResumePosition({ x: 10, y: Infinity }, WORLD_MIN, WORLD_MAX)).toEqual({
      x: 0,
      y: 0,
    })
    expect(resolveResumePosition({ x: -Infinity, y: 10 }, WORLD_MIN, WORLD_MAX)).toEqual({
      x: 0,
      y: 0,
    })
  })

  it("falls back to the origin when a coordinate is missing", () => {
    const partial = { x: 10 } as unknown as { x: number; y: number }
    expect(resolveResumePosition(partial, WORLD_MIN, WORLD_MAX)).toEqual({ x: 0, y: 0 })
  })
})
