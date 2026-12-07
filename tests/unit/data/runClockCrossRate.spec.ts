import { describe, expect, it } from "vitest"
import { PHYSICS_SLICE_MAX_MS, capFrameTime, physicsSlices } from "@/data/runClock.rules"
import type { PhysicsSlices } from "@/data/runClock.rules"
import { createRng } from "@/data/rng"

// Feature 039 T006 (SC-002, FR-005, FR-006; research R2): a pure frame loop at several screen rates,
// through the same two helpers RunScene uses (`capFrameTime`, then `physicsSlices`), with point bodies
// integrated once per slice. Checks that every rate steps the same total time in slices of at most
// 20 ms, and that a fast projectile never jumps over a body. The "same kills at every rate" part of
// SC-002 is a manual check (quickstart step 6).

/** The raw frame times under test, in ms. 10 fps sits on the 100 ms frame cap. */
const FRAME_RATES: ReadonlyArray<readonly [string, number]> = [
  ["30 fps", 1000 / 30],
  ["60 fps", 1000 / 60],
  ["120 fps", 1000 / 120],
  ["144 fps", 1000 / 144],
  ["10 fps (100 ms cap)", 1000 / 10],
]

/** Real time each rate is run for, in ms. */
const SIMULATED_MS = 10_000
/** The fastest projectile the slice length is sized for (research R2). */
const PROJECTILE_SPEED_PX_PER_S = 900
/** The narrowest enemy body the slice length is sized for (research R2). */
const BODY_WIDTH_PX = 24
const CROSSINGS_PER_RATE = 1_000
/** How far before the body's near edge a projectile may start, so it reaches the body at any phase of a slice. */
const MAX_START_GAP_PX = 120
const CROSSING_SEED = "039c10c4039c10c4039c10c4039c10c4"

describe("one clock at every screen rate", () => {
  it.each(FRAME_RATES)(
    "%s: every slice is at most 20 ms and the slices sum to the frame time",
    (_name, rawFrameMs) => {
      const slices: PhysicsSlices = { count: 0, sliceMs: 0 }
      let frameTimeTotalMs = 0
      let sliceTimeTotalMs = 0
      let longestSliceMs = 0
      let realTimeMs = 0
      while (realTimeMs < SIMULATED_MS) {
        realTimeMs += rawFrameMs
        const frameMs = capFrameTime(rawFrameMs)
        frameTimeTotalMs += frameMs
        physicsSlices(frameMs, slices)
        for (let slice = 0; slice < slices.count; slice++) {
          sliceTimeTotalMs += slices.sliceMs
          if (slices.sliceMs > longestSliceMs) longestSliceMs = slices.sliceMs
        }
      }

      expect(longestSliceMs).toBeGreaterThan(0)
      expect(longestSliceMs).toBeLessThanOrEqual(PHYSICS_SLICE_MAX_MS)
      // FR-005: no time lost or added between the frame and the physics.
      expect(Math.abs(sliceTimeTotalMs - frameTimeTotalMs)).toBeLessThan(1e-6)
    }
  )

  it.each(FRAME_RATES)(
    "%s: a 900 px/s projectile crossing a 24 px body is caught by a per-slice overlap check every time",
    (_name, rawFrameMs) => {
      const rng = createRng(CROSSING_SEED)
      const slices: PhysicsSlices = { count: 0, sliceMs: 0 }
      const bodyNearEdgePx = -BODY_WIDTH_PX / 2
      const bodyFarEdgePx = BODY_WIDTH_PX / 2
      let caughtCrossings = 0

      for (let crossing = 0; crossing < CROSSINGS_PER_RATE; crossing++) {
        // A random start before the body puts the crossing at a random phase of the frames and slices.
        let projectileX = bodyNearEdgePx - rng.next() * MAX_START_GAP_PX
        let caught = false
        while (!caught && projectileX <= bodyFarEdgePx) {
          physicsSlices(capFrameTime(rawFrameMs), slices)
          for (let slice = 0; slice < slices.count && !caught; slice++) {
            projectileX += (PROJECTILE_SPEED_PX_PER_S * slices.sliceMs) / 1000
            // Arcade runs the overlaps after each step's integration.
            caught = projectileX >= bodyNearEdgePx && projectileX <= bodyFarEdgePx
          }
        }
        if (caught) caughtCrossings++
      }

      expect(caughtCrossings).toBe(CROSSINGS_PER_RATE)
    }
  )
})
