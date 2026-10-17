import type { Difficulty } from "@/types/stages"

export type EnemyArchetype = "grunt" | "runner" | "brute" | "caster" | "elite" | "boss"

export interface WaveComposition {
  archetype: EnemyArchetype
  weight: number
}

export interface WaveDefinition {
  wave: number
  quantity: number
  spawnIntervalMs: number
  composition: WaveComposition[]
  isEliteWave: boolean
  isBossWave: boolean
}

export const BOSS_WAVE_INTERVAL = 10
export const ELITE_WAVE_INTERVAL = 5

export const isBossWaveNumber = (wave: number): boolean =>
  wave > 0 && wave % BOSS_WAVE_INTERVAL === 0

export const isEliteWaveNumber = (wave: number): boolean =>
  wave > 0 && wave % ELITE_WAVE_INTERVAL === 0 && !isBossWaveNumber(wave)

const compositionForWave = (wave: number): WaveComposition[] => {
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

export const buildWaveDefinition = (wave: number): WaveDefinition => {
  const bossWave = isBossWaveNumber(wave)
  const eliteWave = isEliteWaveNumber(wave)

  if (bossWave) {
    return {
      wave,
      quantity: 1,
      spawnIntervalMs: 0,
      composition: [{ archetype: "boss", weight: 100 }],
      isEliteWave: false,
      isBossWave: true,
    }
  }

  const baseQuantity = 20 + wave * 6
  const quantity = eliteWave ? Math.round(baseQuantity * 0.8) + 1 : baseQuantity

  const composition = eliteWave
    ? [...compositionForWave(wave), { archetype: "elite" as EnemyArchetype, weight: 20 }]
    : compositionForWave(wave)

  const spawnIntervalMs = Math.max(120, 800 - wave * 25)

  return {
    wave,
    quantity,
    spawnIntervalMs,
    composition,
    isEliteWave: eliteWave,
    isBossWave: false,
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
export const effectiveWaveDefinition = (wave: number, difficulty: Difficulty): WaveDefinition => {
  const definition = buildWaveDefinition(wave)
  if (difficulty !== "hard") return definition
  return {
    ...definition,
    quantity: definition.quantity * HARD_QUANTITY_MULTIPLIER,
    spawnIntervalMs: Math.max(
      HARD_INTERVAL_MIN_MS,
      Math.round(definition.spawnIntervalMs * HARD_INTERVAL_MULTIPLIER)
    ),
  }
}

export interface EnemyArchetypeStats {
  hp: number
  damage: number
  moveSpeed: number
  xpValue: number
  goldValue: number
}

export const ENEMY_ARCHETYPE_STATS: Record<EnemyArchetype, EnemyArchetypeStats> = {
  grunt: { hp: 12, damage: 6, moveSpeed: 70, xpValue: 1, goldValue: 1 },
  runner: { hp: 8, damage: 4, moveSpeed: 130, xpValue: 1, goldValue: 1 },
  brute: { hp: 40, damage: 14, moveSpeed: 55, xpValue: 3, goldValue: 4 },
  caster: { hp: 20, damage: 10, moveSpeed: 65, xpValue: 3, goldValue: 4 },
  elite: { hp: 120, damage: 22, moveSpeed: 75, xpValue: 5, goldValue: 20 },
  boss: { hp: 1200, damage: 35, moveSpeed: 60, xpValue: 25, goldValue: 200 },
}

/**
 * Exponential difficulty curve: Stat_New = Stat_Base × 1.15^(wave-1)
 * HP and speed both scale; speed is softer at 1.05^(wave-1) so enemies
 * don't become impossible to kite at high waves.
 */
export const scaleEnemyStats = (archetype: EnemyArchetype, wave: number): EnemyArchetypeStats => {
  const base = ENEMY_ARCHETYPE_STATS[archetype]
  const hpScale = Math.pow(1.15, wave - 1)
  const dmgScale = Math.pow(1.15, wave - 1)
  const spdScale = Math.pow(1.05, wave - 1)
  return {
    hp: Math.round(base.hp * hpScale),
    damage: Math.round(base.damage * dmgScale),
    moveSpeed: Math.round(base.moveSpeed * spdScale),
    xpValue: base.xpValue,
    goldValue: base.goldValue,
  }
}
