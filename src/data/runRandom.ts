// The named random streams of one run (feature 007, research R3). Keeping spawn, combat, level-up,
// skill and drop-chance randomness apart means a change in one system's draw count never shifts
// another system's numbers.
import { assertValidRngState, createRng, deriveSeed, fromState } from "@/data/rng"
import type { Rng, RngState, SeededRng } from "@/data/rng"

/** The streams every snapshot carries (feature 007). */
export const REQUIRED_RUN_STREAM_NAMES = [
  "spawn",
  "combat",
  "levelup",
  "skills",
  "dropChance",
] as const

/**
 * Streams added by feature 011 (research R13) and by feature 012 (`scrollDrops`, one draw per
 * non-boss kill for a scroll drop). A snapshot saved before them lacks them; a restore then starts
 * them fresh from the seed instead of refusing the resume.
 */
export const OPTIONAL_RUN_STREAM_NAMES = ["stoneDrops", "effects", "scrollDrops"] as const

export const RUN_STREAM_NAMES = [
  ...REQUIRED_RUN_STREAM_NAMES,
  ...OPTIONAL_RUN_STREAM_NAMES,
] as const

export type RunStreamName = (typeof RUN_STREAM_NAMES)[number]
type RequiredStreamName = (typeof REQUIRED_RUN_STREAM_NAMES)[number]
type OptionalStreamName = (typeof OPTIONAL_RUN_STREAM_NAMES)[number]

/** The saved state of the streams: the optional ones may be missing in an older snapshot. */
export type RunStreamStates = Record<RequiredStreamName, RngState> &
  Partial<Record<OptionalStreamName, RngState>>

export interface RunRandom {
  /**
   * One `Rng` per stream. A stream function stays valid across `restore()`, so systems can keep
   * the reference they were constructed with.
   */
  readonly streams: Readonly<Record<RunStreamName, Rng>>
  snapshot: () => Record<RunStreamName, RngState>
  restore: (state: Readonly<RunStreamStates>) => void
}

export const createRunRandom = (seed: string): RunRandom => {
  const generators = {} as Record<RunStreamName, SeededRng>
  const streams = {} as Record<RunStreamName, Rng>
  for (const name of RUN_STREAM_NAMES) {
    generators[name] = createRng(deriveSeed(seed, name))
    streams[name] = () => generators[name].next()
  }

  return {
    streams,
    snapshot: () => {
      const state = {} as Record<RunStreamName, RngState>
      for (const name of RUN_STREAM_NAMES) state[name] = generators[name].getState()
      return state
    },
    restore: (state) => {
      // Validate every stream first, so a bad snapshot never leaves the streams half restored.
      for (const name of REQUIRED_RUN_STREAM_NAMES) assertValidRngState(state[name])
      for (const name of OPTIONAL_RUN_STREAM_NAMES) {
        if (state[name] !== undefined) assertValidRngState(state[name])
      }
      for (const name of REQUIRED_RUN_STREAM_NAMES) generators[name] = fromState(state[name])
      for (const name of OPTIONAL_RUN_STREAM_NAMES) {
        const saved = state[name]
        // A missing new stream starts fresh from the seed it was built with.
        generators[name] =
          saved === undefined ? createRng(deriveSeed(seed, name)) : fromState(saved)
      }
    },
  }
}
