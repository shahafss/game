// The named random streams of one run (feature 007, research R3). Keeping spawn, combat, level-up,
// skill and drop-chance randomness apart means a change in one system's draw count never shifts
// another system's numbers.
import { assertValidRngState, createRng, deriveSeed, fromState } from "@/data/rng"
import type { Rng, RngState, SeededRng } from "@/data/rng"

export const RUN_STREAM_NAMES = ["spawn", "combat", "levelup", "skills", "dropChance"] as const

export type RunStreamName = (typeof RUN_STREAM_NAMES)[number]

export interface RunRandom {
  /**
   * One `Rng` per stream. A stream function stays valid across `restore()`, so systems can keep
   * the reference they were constructed with.
   */
  readonly streams: Readonly<Record<RunStreamName, Rng>>
  snapshot: () => Record<RunStreamName, RngState>
  restore: (state: Readonly<Record<RunStreamName, RngState>>) => void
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
      for (const name of RUN_STREAM_NAMES) assertValidRngState(state[name])
      for (const name of RUN_STREAM_NAMES) generators[name] = fromState(state[name])
    },
  }
}
