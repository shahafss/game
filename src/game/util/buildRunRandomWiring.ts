import { materialDropScales } from "@/data/materialDrops.rules"
import type { RunRandom } from "@/data/runRandom"
import { stageNumberOf } from "@/data/stages.config"
import { toStageId } from "@/types/ids"
import type { StageId } from "@/types/ids"
import type { MaterialDropScales } from "@/types/material"
import type { MidRunSnapshot } from "@/types/save"
import type { Difficulty } from "@/types/stages"
import { buildRunRandom } from "@/game/util/buildRunRandom"

/** Seed of the idle lobby scene, which never plays a run. */
export const IDLE_SEED = "00000000000000000000000000000000"

export interface RunRandomWiringInput {
  /** The seed from cmd:start-run; null on the cold boot. */
  seed: string | null
  resumeSnapshot: MidRunSnapshot | null
  /** True when the scene data asked to begin a run right away. */
  autoStart: boolean
  /** The run's stage and difficulty, for the drop scales. Missing: stage 1, normal. */
  stageId?: StageId | null
  difficulty?: Difficulty | null
  /** The server's material factor (feature 012, research R17). Missing: 1. */
  materialFactor?: number
}

export interface RunRandomWiring {
  runRandom: RunRandom
  runSeed: string
  /** Drop counters for the GearDropSystem; undefined on a fresh run. */
  dropIndices:
    | {
        nextGearDropIndex: number
        nextStoneDropIndex: number
        nextPurityDropIndex: number
        nextScrollDropIndex: number
      }
    | undefined
  /** The run's share of the material drops, 1 down to 0.1. */
  materialFactor: number
  /** The run's drop chance scales, built once here (feature 012, research R7). */
  materialDropScales: MaterialDropScales
  /** Chest counter for the BossDirector; undefined on a fresh run. */
  chestIndex: number | undefined
  /** Mini-boss chest counter for the BossDirector (feature 015); undefined on a fresh run. */
  miniChestIndex: number | undefined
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
  const idle = input.seed === null
  const stageId = input.stageId ?? toStageId("stage_1")
  const difficulty = input.difficulty ?? "normal"
  // The idle wiring never plays, so it always uses factor 1.
  const materialFactor = idle ? 1 : (input.materialFactor ?? 1)
  const scales = materialDropScales(stageNumberOf(stageId), difficulty, materialFactor)
  if (input.seed === null) {
    return {
      runRandom: buildRunRandom(IDLE_SEED, null),
      runSeed: IDLE_SEED,
      dropIndices: undefined,
      materialFactor,
      materialDropScales: scales,
      chestIndex: undefined,
      miniChestIndex: undefined,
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
          // A snapshot saved before feature 011 has no stone counters: they start at 0.
          nextStoneDropIndex: resume.nextStoneDropIndex ?? 0,
          nextPurityDropIndex: resume.nextPurityDropIndex ?? 0,
          // A snapshot saved before feature 012 has no scroll counter.
          nextScrollDropIndex: resume.nextScrollDropIndex ?? 0,
        }
      : undefined,
    materialFactor,
    materialDropScales: scales,
    chestIndex: resume?.nextChestIndex,
    miniChestIndex: resume?.nextMiniChestIndex,
    canStart: input.autoStart,
    missingSeed: false,
  }
}
