import type { Difficulty } from "@/types/stages"
import { waveCountForStage } from "@/data/stages.config"

export type EnemyArchetype = "grunt" | "runner" | "brute" | "caster" | "elite" | "boss"

/** The types that make up a wave's composition: bosses are counted by `bossCount`, never drawn. */
export type RegularArchetype = "grunt" | "runner" | "brute" | "caster"

export interface WaveComposition {
  archetype: EnemyArchetype
  weight: number
}

export interface WaveDefinition {
  wave: number
  /** Regular enemies of the wave (bosses are not included). */
  quantity: number
  spawnIntervalMs: number
  composition: WaveComposition[]
  isEliteWave: boolean
  isBossWave: boolean
  /** Bosses spawned at the start of the wave: 0 on regular waves. */
  bossCount: number
}

export const BOSS_WAVE_INTERVAL = 10
export const ELITE_WAVE_INTERVAL = 5

// Feature 013 (research R2). Per-stage scaling; all named so the Phase D retune changes only these.
/** Regular quantity grows 4% of stage 1's per stage... */
export const STAGE_COUNT_GROWTH = 0.04
/** ...up to x2.5 (reached at stage 39). */
export const STAGE_COUNT_CAP = 2.5
/**
 * Enemy HP grows 1.0372 per stage (feature 014, FR-013): stage 20 has twice the HP of stage 1
 * (2^(1/19)), so a 3-hit enemy on stage 1 takes 6 hits on stage 20.
 */
export const STAGE_HP_GROWTH = 1.0372
/** Enemy damage grows 6% per stage (unchanged since feature 013). */
export const STAGE_DAMAGE_GROWTH = 1.06
/** Enemy speed grows 0.5% of stage 1's per stage... */
export const STAGE_SPEED_GROWTH = 0.005
/** ...up to x1.2 (reached at stage 41). */
export const STAGE_SPEED_CAP = 1.2
/** Bosses on a hard boss wave never exceed this. */
export const HARD_MAX_BOSSES = 5
/** A boss wave brings this share of the wave's regular quantity as company. */
export const BOSS_WAVE_COMPANY_SHARE = 0.5
/**
 * Smallest spawn interval. It sits just above one 60 fps frame (16.7 ms) because SpawnDirector
 * spawns at most one batch per frame. The rule below never gets there (smallest: 24 ms on hard,
 * stage 39+), so the floor only guards a later retune of the count cap (research R2).
 */
export const SPAWN_INTERVAL_FLOOR_MS = 20

/** First stage on which each regular type appears (FR-007). Feature 014 adds rows. */
export const ENEMY_START_STAGE: Readonly<Record<RegularArchetype, number>> = {
  grunt: 1,
  runner: 1,
  brute: 1,
  caster: 1,
}

export const stageCountMultiplier = (stageNumber: number): number =>
  Math.min(STAGE_COUNT_CAP, 1 + STAGE_COUNT_GROWTH * (stageNumber - 1))

/** HP multiplier of the stage, unrounded. */
export const stageHpScale = (stageNumber: number): number =>
  Math.pow(STAGE_HP_GROWTH, stageNumber - 1)

/** Damage multiplier of the stage, unrounded. */
export const stageDamageScale = (stageNumber: number): number =>
  Math.pow(STAGE_DAMAGE_GROWTH, stageNumber - 1)

export const stageSpeedMultiplier = (stageNumber: number): number =>
  Math.min(STAGE_SPEED_CAP, 1 + STAGE_SPEED_GROWTH * (stageNumber - 1))

/** Boss waves are the round waves that fit inside the stage. */
export const isBossWaveNumber = (wave: number, waveCount: number): boolean =>
  wave > 0 && wave <= waveCount && wave % BOSS_WAVE_INTERVAL === 0

export const isEliteWaveNumber = (wave: number, waveCount: number): boolean =>
  wave > 0 && wave % ELITE_WAVE_INTERVAL === 0 && !isBossWaveNumber(wave, waveCount)

/** Bosses of a normal-difficulty wave: 1, or 2 / 3 on the last boss wave of stages 21-40 / 41-50. */
export const bossCountForWave = (stageNumber: number, wave: number): number => {
  const waveCount = waveCountForStage(stageNumber)
  if (!isBossWaveNumber(wave, waveCount)) return 0
  const lastBossWave = Math.floor(waveCount / BOSS_WAVE_INTERVAL) * BOSS_WAVE_INTERVAL
  if (wave !== lastBossWave) return 1
  if (stageNumber >= 41) return 3
  if (stageNumber >= 21) return 2
  return 1
}

const baseCompositionForWave = (wave: number): WaveComposition[] => {
  if (wave < 3) {
    return [{ archetype: "grunt", weight: 100 }]
  }
  if (wave < 6) {
    return [
      { archetype: "grunt", weight: 70 },
      { archetype: "runner", weight: 30 },
    ]
  }
  if (wave < 12) {
    return [
      { archetype: "grunt", weight: 55 },
      { archetype: "runner", weight: 30 },
      { archetype: "brute", weight: 15 },
    ]
  }
  return [
    { archetype: "grunt", weight: 40 },
    { archetype: "runner", weight: 30 },
    { archetype: "brute", weight: 20 },
    { archetype: "caster", weight: 10 },
  ]
}

/** The wave's regular mix, without the types that have not started yet on this stage. */
export const compositionForWave = (
  stageNumber: number,
  wave: number,
  startStages: Readonly<Record<RegularArchetype, number>> = ENEMY_START_STAGE
): WaveComposition[] =>
  baseCompositionForWave(wave).filter(
    (entry) => startStages[entry.archetype as RegularArchetype] <= stageNumber
  )

/** Spawn interval of the difficulty on stage 1; the stage divides it afterwards. */
const difficultyIntervalMs = (wave: number, difficulty: Difficulty): number => {
  const normalInterval = Math.max(120, 800 - wave * 25)
  return difficulty === "hard"
    ? Math.max(HARD_INTERVAL_MIN_MS, Math.round(normalInterval * HARD_INTERVAL_MULTIPLIER))
    : normalInterval
}

/** Research R2: quantity and interval both scale, so the wave's spawn time stays about the same. */
const stageIntervalMs = (stageNumber: number, wave: number, difficulty: Difficulty): number =>
  Math.max(
    SPAWN_INTERVAL_FLOOR_MS,
    Math.round(difficultyIntervalMs(wave, difficulty) / stageCountMultiplier(stageNumber))
  )

export const buildWaveDefinition = (stageNumber: number, wave: number): WaveDefinition => {
  const waveCount = waveCountForStage(stageNumber)
  const bossWave = isBossWaveNumber(wave, waveCount)
  const eliteWave = isEliteWaveNumber(wave, waveCount)

  const baseQuantity = (20 + wave * 6) * stageCountMultiplier(stageNumber)
  const quantity = bossWave
    ? Math.round(baseQuantity * BOSS_WAVE_COMPANY_SHARE)
    : eliteWave
      ? Math.round(baseQuantity * 0.8) + 1
      : Math.round(baseQuantity)

  const regularComposition = compositionForWave(stageNumber, wave)
  const composition = eliteWave
    ? [...regularComposition, { archetype: "elite" as EnemyArchetype, weight: 20 }]
    : regularComposition

  return {
    wave,
    quantity,
    spawnIntervalMs: stageIntervalMs(stageNumber, wave, "normal"),
    composition,
    isEliteWave: eliteWave,
    isBossWave: bossWave,
    bossCount: bossCountForWave(stageNumber, wave),
  }
}

// Spawn rules shared by SpawnDirector and the server's run limits (feature 007, research R5).

/** Most enemies SpawnDirector spawns in one tick. */
export const MAX_BATCH = 5
/** Pause between the last kill of a wave and the start of the next one. */
export const BREAK_DURATION_MS = 3_000
export const HARD_QUANTITY_MULTIPLIER = 5
/** Faster spawning on hard (a 60 % reduction of the interval). */
export const HARD_INTERVAL_MULTIPLIER = 0.4
export const HARD_INTERVAL_MIN_MS = 60

/** The wave as it is played: the base definition with the difficulty's multipliers applied. */
export const effectiveWaveDefinition = (
  stageNumber: number,
  wave: number,
  difficulty: Difficulty
): WaveDefinition => {
  const definition = buildWaveDefinition(stageNumber, wave)
  if (difficulty !== "hard") return definition
  return {
    ...definition,
    quantity: definition.quantity * HARD_QUANTITY_MULTIPLIER,
    spawnIntervalMs: stageIntervalMs(stageNumber, wave, "hard"),
    bossCount: Math.min(HARD_MAX_BOSSES, definition.bossCount * HARD_QUANTITY_MULTIPLIER),
  }
}

/**
 * How many enemies the spawner may spawn now: the batch cap, what is left of the wave and the
 * free slots of the pool. 0 when the pool is full or the wave is spawned (FR-006, research R2).
 */
export const spawnBatchSize = (state: {
  spawned: number
  total: number
  freeSlots: number
}): number => Math.max(0, Math.min(MAX_BATCH, state.total - state.spawned, state.freeSlots))

export interface EnemyArchetypeStats {
  hp: number
  damage: number
  moveSpeed: number
  xpValue: number
  goldValue: number
}

/**
 * Every archetype's HP is its old value times this (feature 014, FR-013): a stage-1 grunt takes
 * 3 hits instead of 1. Elites and bosses keep their proportion. Rounded per archetype below.
 */
export const ENEMY_HP_MULTIPLIER = 88 / 12

const withBaseHp = (oldHp: number): number => Math.round(oldHp * ENEMY_HP_MULTIPLIER)

export const ENEMY_ARCHETYPE_STATS: Record<EnemyArchetype, EnemyArchetypeStats> = {
  grunt: { hp: withBaseHp(12), damage: 6, moveSpeed: 70, xpValue: 1, goldValue: 1 },
  runner: { hp: withBaseHp(8), damage: 4, moveSpeed: 130, xpValue: 1, goldValue: 1 },
  brute: { hp: withBaseHp(40), damage: 14, moveSpeed: 55, xpValue: 3, goldValue: 4 },
  caster: { hp: withBaseHp(20), damage: 10, moveSpeed: 65, xpValue: 3, goldValue: 4 },
  elite: { hp: withBaseHp(120), damage: 22, moveSpeed: 75, xpValue: 5, goldValue: 20 },
  boss: { hp: withBaseHp(1200), damage: 35, moveSpeed: 60, xpValue: 25, goldValue: 200 },
}

/**
 * Exponential difficulty curve: Stat_New = Stat_Base × 1.15^(wave-1) × stage scale, where HP uses
 * 1.0372^(stage-1) and damage 1.06^(stage-1) (feature 014, FR-013). Speed is softer: 1.05^(wave-1) × min(1.2, 1 + 0.005 (stage-1)), so enemies don't become
 * impossible to kite at high waves (feature 013, research R2).
 */
export const scaleEnemyStats = (
  archetype: EnemyArchetype,
  wave: number,
  stageNumber: number
): EnemyArchetypeStats => {
  const base = ENEMY_ARCHETYPE_STATS[archetype]
  const hpScale = Math.pow(1.15, wave - 1) * stageHpScale(stageNumber)
  const dmgScale = Math.pow(1.15, wave - 1) * stageDamageScale(stageNumber)
  const spdScale = Math.pow(1.05, wave - 1) * stageSpeedMultiplier(stageNumber)
  return {
    hp: Math.round(base.hp * hpScale),
    damage: Math.round(base.damage * dmgScale),
    moveSpeed: Math.round(base.moveSpeed * spdScale),
    xpValue: base.xpValue,
    goldValue: base.goldValue,
  }
}
