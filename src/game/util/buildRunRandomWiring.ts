import type { RunRandom } from "@/data/runRandom"
import type { MidRunSnapshot } from "@/types/save"
import { buildRunRandom } from "@/game/util/buildRunRandom"

/** Seed of the idle lobby scene, which never plays a run. */
export const IDLE_SEED = "00000000000000000000000000000000"

export interface RunRandomWiringInput {
  /** The seed from cmd:start-run; null on the cold boot. */
  seed: string | null
  resumeSnapshot: MidRunSnapshot | null
  /** True when the scene data asked to begin a run right away. */
  autoStart: boolean
}

export interface RunRandomWiring {
  runRandom: RunRandom
  runSeed: string
  /** Drop counters for the GearDropSystem; undefined on a fresh run. */
  dropIndices:
    | {
        nextGearDropIndex: number
        nextEliteDropIndex: number
        nextStoneDropIndex: number
        nextPurityDropIndex: number
      }
    | undefined
  /** Chest counter for the BossDirector; undefined on a fresh run. */
  chestIndex: number | undefined
  /** False when the scene must stay idle: the cold boot, or a run that arrived without a seed. */
  canStart: boolean
  /** True when a run was requested but no seed arrived; the scene reports it and stays idle. */
  missingSeed: boolean
}

/**
 * Decides the seed and the random options of every system that rolls from the run seed. A run
 * is only started with a real seed: an auto-start without one falls back to the idle wiring
 * (the all-zero seed, no resume state) and is flagged as `missingSeed`.
 */
export const buildRunRandomWiring = (input: RunRandomWiringInput): RunRandomWiring => {
  if (input.seed === null) {
    return {
      runRandom: buildRunRandom(IDLE_SEED, null),
      runSeed: IDLE_SEED,
      dropIndices: undefined,
      chestIndex: undefined,
      canStart: false,
      missingSeed: input.autoStart,
    }
  }
  const resume = input.resumeSnapshot
  return {
    runRandom: buildRunRandom(input.seed, resume),
    runSeed: input.seed,
    dropIndices: resume
      ? {
          nextGearDropIndex: resume.nextGearDropIndex,
          nextEliteDropIndex: resume.nextEliteDropIndex,
          // A snapshot saved before feature 011 has no stone counters: they start at 0.
          nextStoneDropIndex: resume.nextStoneDropIndex ?? 0,
          nextPurityDropIndex: resume.nextPurityDropIndex ?? 0,
        }
      : undefined,
    chestIndex: resume?.nextChestIndex,
    canStart: input.autoStart,
    missingSeed: false,
  }
}
