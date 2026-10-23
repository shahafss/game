// Run plausibility limits (feature 007, research R5). Pure: they read only the wave rules, the
// stage list and the archetype gold values, so the server checks claims and end reports against
// the same numbers the game plays with. Nothing here depends on what a player does in a run.
//
// "Wave" always means the wave the player is on (SpawnDirector.currentWave). Wave definitions and
// enemy gold do not differ per stage yet, so `stageId` only matters where the stage's wave count
// does (`minMsForVictory`); it stays in every signature so callers do not change when stages get
// their own waves.
import { GEAR_DROP_CHANCE_ELITE, GEAR_DROP_CHANCE_REGULAR } from "@/data/loot.rules"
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
export const spawnTimeMs = (wave: number, difficulty: Difficulty): number => {
  const definition = effectiveWaveDefinition(wave, difficulty)
  return Math.ceil(definition.quantity / MAX_BATCH) * definition.spawnIntervalMs
}

/** The earliest, in ms since the run started, that a player can be on `targetWave`. */
export const minMsToReachWave = (
  _stageId: StageId,
  difficulty: Difficulty,
  targetWave: number
): number => {
  let totalMs = 0
  for (let wave = 1; wave < targetWave; wave++) {
    totalMs += spawnTimeMs(wave, difficulty) + BREAK_DURATION_MS
  }
  return TIMING_TOLERANCE * totalMs
}

/** The earliest a run can be won: on the last wave, and its enemies all spawned. */
export const minMsForVictory = (stageId: StageId, difficulty: Difficulty): number => {
  const stage = getStageById(stageId)
  if (!stage) throw new Error(`Unknown stage ${stageId}`)
  return (
    minMsToReachWave(stageId, difficulty, stage.waveCount) +
    TIMING_TOLERANCE * spawnTimeMs(stage.waveCount, difficulty)
  )
}

/** The most kill gold a run can have earned by `upToWave` (every enemy as valuable as it can be). */
export const maxKillGold = (
  _stageId: StageId,
  difficulty: Difficulty,
  upToWave: number
): number => {
  let totalGold = 0
  for (let wave = 1; wave <= upToWave; wave++) {
    const definition = effectiveWaveDefinition(wave, difficulty)
    const bestGoldValue = Math.max(
      ...definition.composition.map((entry) => ENEMY_ARCHETYPE_STATS[entry.archetype].goldValue)
    )
    totalGold += definition.quantity * bestGoldValue * Math.pow(GOLD_GROWTH_PER_WAVE, wave - 1)
  }
  return totalGold * GOLD_TOLERANCE
}

/** The most drops `kills` rolls of chance `chance` give, almost surely (mean + 4 deviations + 3). */
const dropLimit = (kills: number, chance: number): number =>
  kills * chance +
  DROP_STANDARD_DEVIATIONS * Math.sqrt(kills * chance * (1 - chance)) +
  DROP_FLAT_ALLOWANCE

/** Most regular gear drops by `upToWave`: every non-boss kill counts. */
export const maxGearDrops = (
  _stageId: StageId,
  difficulty: Difficulty,
  upToWave: number
): number => {
  let kills = 0
  for (let wave = 1; wave <= upToWave; wave++) {
    const definition = effectiveWaveDefinition(wave, difficulty)
    if (!definition.isBossWave) kills += definition.quantity
  }
  return dropLimit(kills, GEAR_DROP_CHANCE_REGULAR)
}

/** Most elite drops by `upToWave`: only elite waves count, every enemy of one as an elite. */
export const maxEliteDrops = (
  _stageId: StageId,
  difficulty: Difficulty,
  upToWave: number
): number => {
  let kills = 0
  for (let wave = 1; wave <= upToWave; wave++) {
    const definition = effectiveWaveDefinition(wave, difficulty)
    if (definition.isEliteWave) kills += definition.quantity
  }
  return dropLimit(kills, GEAR_DROP_CHANCE_ELITE)
}

/**
 * Most drops of one material kind by `upToWave` (feature 011, research R6; feature 012, R9): the
 * gear limit's formula (mean + 4 deviations + 3), with every non-boss enemy of a wave counted at
 * the wave's highest chance of the run's scales (an elite wave counts every enemy as an elite).
 * The scales come from the stage, the difficulty and the run's stored material `factor`. A boss
 * wave counts no kills: its chest is covered by the flat allowance.
 */
const maxMaterialDrops = (
  kind: DropMaterialKind,
  stageId: StageId,
  difficulty: Difficulty,
  upToWave: number,
  factor: number
): number => {
  const scales = materialDropScales(
    stageNumberOf(stageId),
    stageWaveTable(stageId, difficulty),
    difficulty,
    factor
  )
  let mean = 0
  let variance = 0
  for (let wave = 1; wave <= upToWave; wave++) {
    const definition = effectiveWaveDefinition(wave, difficulty)
    if (definition.isBossWave) continue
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
export const isEliteClaimWave = (wave: number): boolean =>
  effectiveWaveDefinition(wave, "normal").composition.some((entry) => entry.archetype === "elite")

/** How many bosses, and so boss chests, the wave has. */
export const bossesInWave = (wave: number, difficulty: Difficulty): number => {
  const definition = effectiveWaveDefinition(wave, difficulty)
  return definition.isBossWave ? definition.quantity : 0
}
