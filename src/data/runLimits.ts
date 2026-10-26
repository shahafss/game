// Run plausibility limits (feature 007, research R5; feature 013, research R7). Pure: they read
// only the wave rules, the stage list and the archetype gold values, so the server checks claims
// and end reports against the same numbers the game plays with. Nothing here depends on what a
// player does in a run.
//
// "Wave" always means the wave the player is on (SpawnDirector.currentWave). Every limit reads the
// run's own stage: its wave count, its enemy counts and its bosses.
import { gearDropChance } from "@/data/loot.rules"
import { materialDropChance, materialDropScales, stageWaveTable } from "@/data/materialDrops.rules"
import { getStageById, stageNumberOf } from "@/data/stages.config"
import {
  BREAK_DURATION_MS,
  ENEMY_ARCHETYPE_STATS,
  MAX_BATCH,
  effectiveWaveDefinition,
} from "@/data/waves.config"
import type { StageId } from "@/types/ids"
import type { DropMaterialKind } from "@/types/material"
import type { Difficulty } from "@/types/stages"

/** Frame timing and tick granularity let a fast player beat the spawn clock by up to 20%. */
const TIMING_TOLERANCE = 0.8
/** Per-kill gold is rounded, so the cap carries 25% of room. */
const GOLD_TOLERANCE = 1.25
const GOLD_GROWTH_PER_WAVE = 1.08
/** Drop counts may exceed their mean by this many standard deviations... */
const DROP_STANDARD_DEVIATIONS = 4
/** ...plus this flat allowance for short runs. */
const DROP_FLAT_ALLOWANCE = 3

/** How long the wave takes to finish spawning: one batch per interval. */
export const spawnTimeMs = (stageNumber: number, wave: number, difficulty: Difficulty): number => {
  const definition = effectiveWaveDefinition(stageNumber, wave, difficulty)
  return Math.ceil(definition.quantity / MAX_BATCH) * definition.spawnIntervalMs
}

/** The earliest, in ms since the run started, that a player can be on `targetWave`. */
export const minMsToReachWave = (
  stageId: StageId,
  difficulty: Difficulty,
  targetWave: number
): number => {
  const stageNumber = stageNumberOf(stageId)
  let totalMs = 0
  for (let wave = 1; wave < targetWave; wave++) {
    totalMs += spawnTimeMs(stageNumber, wave, difficulty) + BREAK_DURATION_MS
  }
  return TIMING_TOLERANCE * totalMs
}

/** The earliest a run can be won: on the last wave, and its enemies all spawned. */
export const minMsForVictory = (stageId: StageId, difficulty: Difficulty): number => {
  const stage = getStageById(stageId)
  if (!stage) throw new Error(`Unknown stage ${stageId}`)
  return (
    minMsToReachWave(stageId, difficulty, stage.waveCount) +
    TIMING_TOLERANCE * spawnTimeMs(stage.stageNumber, stage.waveCount, difficulty)
  )
}

/**
 * The most kill gold a run can have earned by `upToWave` (every enemy as valuable as it can be).
 * Bosses are no longer in the composition, so each boss's gold is added on its own.
 */
export const maxKillGold = (
  stageId: StageId,
  difficulty: Difficulty,
  upToWave: number
): number => {
  const stageNumber = stageNumberOf(stageId)
  let totalGold = 0
  for (let wave = 1; wave <= upToWave; wave++) {
    const definition = effectiveWaveDefinition(stageNumber, wave, difficulty)
    const bestGoldValue = Math.max(
      ...definition.composition.map((entry) => ENEMY_ARCHETYPE_STATS[entry.archetype].goldValue)
    )
    const waveGrowth = Math.pow(GOLD_GROWTH_PER_WAVE, wave - 1)
    totalGold += definition.quantity * bestGoldValue * waveGrowth
    totalGold += definition.bossCount * ENEMY_ARCHETYPE_STATS.boss.goldValue * waveGrowth
  }
  return totalGold * GOLD_TOLERANCE
}

/** The most drops `kills` rolls of chance `chance` give, almost surely (mean + 4 deviations + 3). */
const dropLimit = (kills: number, chance: number): number =>
  kills * chance +
  DROP_STANDARD_DEVIATIONS * Math.sqrt(kills * chance * (1 - chance)) +
  DROP_FLAT_ALLOWANCE

/** Most regular gear drops by `upToWave`: every non-boss kill counts, a boss wave's company too. */
export const maxGearDrops = (
  stageId: StageId,
  difficulty: Difficulty,
  upToWave: number
): number => {
  const stageNumber = stageNumberOf(stageId)
  let kills = 0
  for (let wave = 1; wave <= upToWave; wave++) {
    kills += effectiveWaveDefinition(stageNumber, wave, difficulty).quantity
  }
  return dropLimit(kills, gearDropChance(false, difficulty, stageNumber))
}

/** Most elite drops by `upToWave`: only elite waves count, every enemy of one as an elite. */
export const maxEliteDrops = (
  stageId: StageId,
  difficulty: Difficulty,
  upToWave: number
): number => {
  const stageNumber = stageNumberOf(stageId)
  let kills = 0
  for (let wave = 1; wave <= upToWave; wave++) {
    const definition = effectiveWaveDefinition(stageNumber, wave, difficulty)
    if (definition.isEliteWave) kills += definition.quantity
  }
  return dropLimit(kills, gearDropChance(true, difficulty, stageNumber))
}

/**
 * Most drops of one material kind by `upToWave` (feature 011, research R6; feature 012, R9): the
 * gear limit's formula (mean + 4 deviations + 3), with every non-boss enemy of a wave counted at
 * the wave's highest chance of the run's scales (an elite wave counts every enemy as an elite).
 * The scales come from the stage, the difficulty and the run's stored material `factor`. A boss
 * wave's regular enemies count like any other wave's (feature 013); its chests are covered by the
 * flat allowance.
 */
const maxMaterialDrops = (
  kind: DropMaterialKind,
  stageId: StageId,
  difficulty: Difficulty,
  upToWave: number,
  factor: number
): number => {
  const stageNumber = stageNumberOf(stageId)
  const scales = materialDropScales(
    stageNumber,
    stageWaveTable(stageId, difficulty),
    difficulty,
    factor
  )
  let mean = 0
  let variance = 0
  for (let wave = 1; wave <= upToWave; wave++) {
    const definition = effectiveWaveDefinition(stageNumber, wave, difficulty)
    const bestChance = Math.max(
      ...definition.composition.map((entry) =>
        materialDropChance(scales, kind, entry.archetype, wave)
      )
    )
    mean += definition.quantity * bestChance
    variance += definition.quantity * bestChance * (1 - bestChance)
  }
  return mean + DROP_STANDARD_DEVIATIONS * Math.sqrt(variance) + DROP_FLAT_ALLOWANCE
}

/** Most scrolls (any rank) from enemies by `upToWave`. */
export const maxScrollDrops = (
  stageId: StageId,
  difficulty: Difficulty,
  upToWave: number,
  factor: number
): number => maxMaterialDrops("scroll", stageId, difficulty, upToWave, factor)

/** Most Enhancement Stones from enemies by `upToWave`. */
export const maxStoneDrops = (
  stageId: StageId,
  difficulty: Difficulty,
  upToWave: number,
  factor: number
): number => maxMaterialDrops("stone", stageId, difficulty, upToWave, factor)

/** Most Purity Stones from enemies by `upToWave`. */
export const maxPurityDrops = (
  stageId: StageId,
  difficulty: Difficulty,
  upToWave: number,
  factor: number
): number => maxMaterialDrops("purity", stageId, difficulty, upToWave, factor)

/** Whether enemies of this wave can be elites, so an elite claim at this wave can be real. */
export const isEliteClaimWave = (stageId: StageId, wave: number): boolean =>
  effectiveWaveDefinition(stageNumberOf(stageId), wave, "normal").composition.some(
    (entry) => entry.archetype === "elite"
  )

/** How many bosses, and so boss chests, the wave has. */
export const bossesInWave = (stageId: StageId, wave: number, difficulty: Difficulty): number =>
  effectiveWaveDefinition(stageNumberOf(stageId), wave, difficulty).bossCount

/** The most bosses that can have died by the end of `wave`: the sum over waves 1..wave. */
export const bossesUpToWave = (stageId: StageId, wave: number, difficulty: Difficulty): number => {
  const stageNumber = stageNumberOf(stageId)
  let bosses = 0
  for (let current = 1; current <= wave; current++) {
    bosses += effectiveWaveDefinition(stageNumber, current, difficulty).bossCount
  }
  return bosses
}
