// Feature 039 (contracts/run-clock.md; research R1, R2): the pure rules of the run clock. One frame
// advances the run by the real frame time, capped; the physics step takes the same game time, cut
// into equal slices. No Phaser import; nothing here allocates.

/** The longest game time one frame may advance, in milliseconds. */
export const FRAME_TIME_CAP_MS = 100

/**
 * The longest physics step, in milliseconds. 20 ms rather than 16.67 so that a 60 Hz frame of
 * 16 to 17 ms stays one step (research R2).
 */
export const PHYSICS_SLICE_MAX_MS = 20

/** Real frame time clamped to [0, FRAME_TIME_CAP_MS]. A negative or NaN raw value gives 0; values above the cap give the cap. */
export function capFrameTime(rawMs: number): number {
  if (!(rawMs > 0)) return 0
  return rawMs > FRAME_TIME_CAP_MS ? FRAME_TIME_CAP_MS : rawMs
}

export interface PhysicsSlices {
  count: number
  sliceMs: number
}

/**
 * Equal slices of at most PHYSICS_SLICE_MAX_MS that sum to `gameDeltaMs`. Writes into `out` and
 * returns it. A zero, negative or NaN delta gives no slice (count 0, sliceMs 0).
 */
export function physicsSlices(gameDeltaMs: number, out: PhysicsSlices): PhysicsSlices {
  if (!(gameDeltaMs > 0)) {
    out.count = 0
    out.sliceMs = 0
    return out
  }
  const count = Math.ceil(gameDeltaMs / PHYSICS_SLICE_MAX_MS)
  out.count = count
  out.sliceMs = gameDeltaMs / count
  return out
}
