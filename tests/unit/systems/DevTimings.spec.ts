import { describe, expect, it } from "vitest"
import { DevTimings, RollingAverage } from "@/game/systems/DevTimings"

// Feature 015 T041 (FR-027, SC-004): the DEV timing readout's rolling averages and throttle.

describe("RollingAverage", () => {
  it("is 0 while empty", () => {
    const average = new RollingAverage(4)
    expect(average.mean).toBe(0)
    expect(average.count).toBe(0)
  })

  it("averages the samples so far, then only the last `size` samples", () => {
    const average = new RollingAverage(3)
    average.push(2)
    average.push(4)
    expect(average.mean).toBe(3)
    expect(average.count).toBe(2)
    average.push(6)
    average.push(8)
    average.push(10)
    // Window is now 6, 8, 10.
    expect(average.mean).toBe(8)
    expect(average.count).toBe(3)
  })
})

describe("DevTimings", () => {
  it("measures the physics step from the frame start to the last step end of that frame", () => {
    const timings = new DevTimings()
    timings.markFrameStart(100)
    timings.recordPhysicsStepEnd(102)
    // A second step in the same frame: the whole span counts, not the sum of both.
    timings.recordPhysicsStepEnd(105)
    timings.markFrameStart(200)
    expect(timings.physics.count).toBe(1)
    expect(timings.physics.mean).toBe(5)
  })

  it("records nothing for a frame without a physics step", () => {
    const timings = new DevTimings()
    timings.markFrameStart(100)
    timings.markFrameStart(200)
    expect(timings.physics.count).toBe(0)
  })

  it("asks for a report at most every REPORT_INTERVAL_MS", () => {
    const timings = new DevTimings()
    expect(timings.tick(100)).toBe(false)
    expect(timings.tick(100)).toBe(false)
    expect(timings.tick(60)).toBe(true)
    expect(timings.tick(16)).toBe(false)
  })

  it("fills the payload with the averages and the counts", () => {
    const timings = new DevTimings()
    timings.separation.push(1.5)
    timings.enemyLoop.push(2.5)
    timings.frame.push(16)
    timings.holdingEnemies = 7
    const payload = {
      separationMs: 0,
      enemyLoopMs: 0,
      physicsMs: 0,
      frameMs: 0,
      holdingEnemies: 0,
    }
    timings.fillPayload(payload)
    expect(payload).toEqual({
      separationMs: 1.5,
      enemyLoopMs: 2.5,
      physicsMs: 0,
      frameMs: 16,
      holdingEnemies: 7,
    })
  })
})
