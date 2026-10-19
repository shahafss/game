// A background loop that asks "is the server back?" with a growing pause between attempts
// (feature 007 T078). It knows nothing about the API: the caller supplies the probe.

export const PROBE_FIRST_DELAY_MS = 3_000
export const PROBE_MAX_DELAY_MS = 30_000

export interface HealthProbeLoopOptions {
  /** Resolves true when the server answered. Called with at most one attempt in flight. */
  probe: () => Promise<boolean>
  /** Called once when a probe answered; the loop stops itself first. */
  onAnswered: () => void
}

export interface HealthProbeLoop {
  start: () => void
  stop: () => void
  /**
   * Probes at once instead of waiting out the pause (the page became visible again), then goes
   * on with the schedule. Does nothing while stopped or while a probe is in flight; the pause is
   * not reset.
   */
  probeNow: () => void
  /** Makes the next start begin with the first delay again (the pause otherwise keeps growing). */
  reset: () => void
}

export const createHealthProbeLoop = (options: HealthProbeLoopOptions): HealthProbeLoop => {
  let timerId: ReturnType<typeof setTimeout> | null = null
  // Bumped by every start and stop, so an attempt that was in flight when the loop stopped
  // drops its answer.
  let generation = 0
  let running = false
  // True from the moment a probe is sent until it settles, even when the loop was stopped and
  // started again meanwhile: a new attempt waits instead of sending a second probe.
  let inFlight = false
  // Survives stop and start: a loop that keeps being restarted (the server answers `/health` but
  // the follow-up fails) must not probe every few seconds.
  let nextDelayMs = PROBE_FIRST_DELAY_MS

  const schedule = (loopGeneration: number): void => {
    timerId = setTimeout(() => {
      timerId = null
      void attempt(loopGeneration)
    }, nextDelayMs)
  }

  const attempt = async (loopGeneration: number): Promise<void> => {
    if (inFlight) {
      schedule(loopGeneration)
      return
    }
    inFlight = true
    let answered: boolean
    try {
      answered = await options.probe()
    } catch {
      answered = false
    } finally {
      inFlight = false
    }
    if (loopGeneration !== generation) return
    nextDelayMs = Math.min(nextDelayMs * 2, PROBE_MAX_DELAY_MS)
    if (answered) {
      stop()
      options.onAnswered()
      return
    }
    schedule(loopGeneration)
  }

  const start = (): void => {
    if (running) return
    running = true
    generation += 1
    schedule(generation)
  }

  const stop = (): void => {
    running = false
    generation += 1
    if (timerId !== null) clearTimeout(timerId)
    timerId = null
  }

  const probeNow = (): void => {
    if (!running || inFlight) return
    if (timerId !== null) clearTimeout(timerId)
    timerId = null
    void attempt(generation)
  }

  const reset = (): void => {
    nextDelayMs = PROBE_FIRST_DELAY_MS
  }

  return { start, stop, probeNow, reset }
}
