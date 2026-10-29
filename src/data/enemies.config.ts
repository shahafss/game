import type { Difficulty } from "@/types/stages"
import { bossTimesMs, stageLengthMs } from "@/data/stages.config"

// Feature 015 T008 (research R2): enemy types and their strength. Renamed from the old
// per-stage spawn config; enemy strength now rises with stage time.

export type EnemyArchetype = "grunt" | "runner" | "brute" | "caster" | "elite" | "boss"

/** The types of the regular stream: bosses and mini-bosses are placed by the timeline, never drawn. */
export type RegularArchetype = "grunt" | "runner" | "brute" | "caster"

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

/** HP and damage rise by this factor over the whole stage, on every stage (FR-007). */
export const TIME_HP_DAMAGE_RISE = 1.15 ** 9
/** Speed rises by this factor over the whole stage. */
export const TIME_SPEED_RISE = 1.05 ** 9
/** Kill gold rises by this factor over the whole stage (FR-009). */
export const TIME_GOLD_RISE = 1.08 ** 9
/** A hard boss has this many times a normal boss's HP (FR-016). */
export const HARD_BOSS_HP_MULTIPLIER = 2.0
/** A hard boss hits this many times as hard as a normal boss. */
export const HARD_BOSS_DAMAGE_MULTIPLIER = 1.5

/** Share of the stage that has passed at stage time `stageTimeMs`, from 0 to 1. */
export const stageFraction = (stageNumber: number, stageTimeMs: number): number =>
  Math.min(1, Math.max(0, stageTimeMs / stageLengthMs(stageNumber)))

/** Kill gold multiplier at stage time `stageTimeMs`: 1 at the start, about 2 at the end. */
export const goldTimeScale = (stageNumber: number, stageTimeMs: number): number =>
  Math.pow(TIME_GOLD_RISE, stageFraction(stageNumber, stageTimeMs))

/**
 * Stat_New = Stat_Base x rise^f x stage scale, where f is the share of the stage that has passed
 * (0..1), HP uses 1.0372^(stage-1) and damage 1.06^(stage-1) (feature 014, FR-013). Speed is
 * softer: 1.05^9 over the stage x min(1.2, 1 + 0.005 (stage-1)), so enemies do not become
 * impossible to kite (feature 013, research R2). At stage time 0 this is the start strength.
 */
export const scaleEnemyStats = (
  archetype: EnemyArchetype,
  stageTimeMs: number,
  stageNumber: number
): EnemyArchetypeStats => {
  const base = ENEMY_ARCHETYPE_STATS[archetype]
  const fraction = stageFraction(stageNumber, stageTimeMs)
  const hpScale = Math.pow(TIME_HP_DAMAGE_RISE, fraction) * stageHpScale(stageNumber)
  const damageScale = Math.pow(TIME_HP_DAMAGE_RISE, fraction) * stageDamageScale(stageNumber)
  const speedScale = Math.pow(TIME_SPEED_RISE, fraction) * stageSpeedMultiplier(stageNumber)
  return {
    hp: Math.round(base.hp * hpScale),
    damage: Math.round(base.damage * damageScale),
    moveSpeed: Math.round(base.moveSpeed * speedScale),
    xpValue: base.xpValue,
    goldValue: base.goldValue,
  }
}

/**
 * Stats of boss `bossIndex` (1..3): a boss scales with the stage time of its own boss minute
 * (FR-015). On hard HP is doubled and damage is x1.5 (FR-016).
 */
export const bossStats = (
  bossIndex: 1 | 2 | 3,
  stageNumber: number,
  difficulty: Difficulty
): EnemyArchetypeStats => {
  const normal = scaleEnemyStats("boss", bossTimesMs(stageNumber)[bossIndex - 1], stageNumber)
  if (difficulty !== "hard") return normal
  return {
    ...normal,
    hp: Math.round(normal.hp * HARD_BOSS_HP_MULTIPLIER),
    damage: Math.round(normal.damage * HARD_BOSS_DAMAGE_MULTIPLIER),
  }
}
