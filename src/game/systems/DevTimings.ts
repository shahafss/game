import type { BridgeEventMap } from "@/types/events"

// Feature 015 T041 (FR-027, SC-004): DEV-only frame timings for the dev Performance overlay. Everything
// is allocated once; the callers only touch this class under `import.meta.env.DEV`.

/** Frames each rolling average covers. */
const AVERAGE_WINDOW_FRAMES = 30
/** The readout is sent over the bridge at most this often. */
export const REPORT_INTERVAL_MS = 250

/** Mean of the last `size` samples, in a ring buffer that never reallocates. */
export class RollingAverage {
  private readonly samples: Float64Array
  private filled = 0
  private cursor = 0
  private total = 0

  constructor(size: number) {
    this.samples = new Float64Array(size)
  }

  push(value: number): void {
    if (this.filled === this.samples.length) this.total -= this.samples[this.cursor]
    else this.filled++
    this.samples[this.cursor] = value
    this.total += value
    this.cursor = (this.cursor + 1) % this.samples.length
  }

  /** Mean of the samples in the window; 0 while empty. */
  get mean(): number {
    return this.filled === 0 ? 0 : this.total / this.filled
  }

  /** Samples currently in the window. */
  get count(): number {
    return this.filled
  }
}

/** The timing sources of the DEV readout and the throttle that decides when to send it. */
export class DevTimings {
  /** The EnemyPool's crowd separation pass, ms per frame. */
  readonly separation = new RollingAverage(AVERAGE_WINDOW_FRAMES)
  /** The EnemyPool's whole enemy loop (separation included), ms per frame. */
  readonly enemyLoop = new RollingAverage(AVERAGE_WINDOW_FRAMES)
  /**
   * The scene's own Arcade physics step of a frame (feature 039: every slice of it, so body
   * integration, colliders and overlaps), ms per stepped frame. A frame without a step adds nothing.
   */
  readonly physics = new RollingAverage(AVERAGE_WINDOW_FRAMES)
  /**
   * The real time between frames (the whole frame, drawing included), uncapped so a hitch shows in
   * full, averaged over 30 frames, ms.
   */
  readonly frame = new RollingAverage(AVERAGE_WINDOW_FRAMES)
  /** Enemies holding their place after the last enemy loop. */
  holdingEnemies = 0

  private sinceReportMs = 0

  /** Call once per stepped frame with the time the physics step took (all its slices), ms. */
  recordPhysics(ms: number): void {
    this.physics.push(ms)
  }

  /** True when a report is due after `deltaMs` more game time. */
  tick(deltaMs: number): boolean {
    this.sinceReportMs += deltaMs
    if (this.sinceReportMs < REPORT_INTERVAL_MS) return false
    this.sinceReportMs = 0
    return true
  }

  /** Writes the current averages and counts into `payload` (reused, so nothing is allocated). */
  fillPayload(payload: BridgeEventMap["run:dev-timings"]): void {
    payload.separationMs = this.separation.mean
    payload.enemyLoopMs = this.enemyLoop.mean
    payload.physicsMs = this.physics.mean
    payload.frameMs = this.frame.mean
    payload.holdingEnemies = this.holdingEnemies
  }
}
