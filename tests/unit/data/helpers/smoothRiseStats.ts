import {
  BOSS_HP_FACTOR,
  ELITE_BOSS_HP_SHARE,
  ENEMY_ARCHETYPE_STATS,
  TIME_HP_DAMAGE_RISE,
  TIME_SPEED_RISE,
  stageDamageScale,
  stageHpScale,
  stageSpeedMultiplier,
} from "@/data/enemies.config"
import type { EnemyArchetype, EnemyArchetypeStats } from "@/data/enemies.config"
import { stageLengthMs } from "@/data/stages.config"

// Feature 041 (research R2; FR-007, FR-009, SC-008): the enemy strength rule before feature 041,
// written out with its rounding so the tests can compare against it. Every archetype rose
// smoothly by TIME_HP_DAMAGE_RISE ** (share of the stage passed) in HP and damage. Bosses and
// elites keep this rule; regular enemies now rise in steps and must end near it.

/** Today's (pre-041) stats of an archetype at a stage time, in the same order of operations. */
export const smoothRiseStats = (
  archetype: EnemyArchetype,
  stageTimeMs: number,
  stageNumber: number
): EnemyArchetypeStats => {
  const base = ENEMY_ARCHETYPE_STATS[archetype]
  const fraction = Math.min(1, Math.max(0, stageTimeMs / stageLengthMs(stageNumber)))
  const timeAndStageHp = Math.pow(TIME_HP_DAMAGE_RISE, fraction) * stageHpScale(stageNumber)
  const damageScale = Math.pow(TIME_HP_DAMAGE_RISE, fraction) * stageDamageScale(stageNumber)
  const speedScale = Math.pow(TIME_SPEED_RISE, fraction) * stageSpeedMultiplier(stageNumber)
  const bossHp = Math.round(ENEMY_ARCHETYPE_STATS.boss.hp * timeAndStageHp * BOSS_HP_FACTOR)
  const hp =
    archetype === "boss"
      ? bossHp
      : archetype === "elite"
        ? Math.round(ELITE_BOSS_HP_SHARE * bossHp)
        : Math.round(base.hp * timeAndStageHp)
  return {
    hp,
    damage: Math.round(base.damage * damageScale),
    moveSpeed: Math.round(base.moveSpeed * speedScale),
    xpValue: base.xpValue,
    goldValue: base.goldValue,
  }
}
