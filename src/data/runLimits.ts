// Run plausibility limits (feature 007, research R5; feature 015, research R7). Pure: they read
// only the spawn schedule, the timeline, the stage list and the archetype gold values, so the
// server checks claims and end reports against the same numbers the game plays with. Nothing here
// depends on what a player does in a run.
//
// `t` is the stage time in ms of the run (the game clock, which stops during boss fights). Every
// limit reads the run's own stage: its schedule, its events and its bosses.
import { gearDropChance } from "@/data/loot.rules"
import { materialDropChance, materialDropScales } from "@/data/materialDrops.rules"
import { ENEMY_ARCHETYPE_STATS, goldTimeScale } from "@/data/enemies.config"
import { compositionAt, scheduledSpawnsBy } from "@/data/spawnSchedule.rules"
import { bossesReachedBy, stageNumberOf } from "@/data/stages.config"
import { eventEnemiesBy, miniBossesBy } from "@/data/timeline.rules"
import type { StageId } from "@/types/ids"
import type { DropMaterialKind } from "@/types/material"
import type { Difficulty } from "@/types/stages"

/**
 * The largest stage time a report or claim may carry, in ms (one day). Only a sanity bound for
 * validation; the plausibility limits below are the real check.
 */
export const MAX_STAGE_TIME_MS = 86_400_000

/**
 * Stage time may exceed the server's wall time since the run started by at most 2% + 3 s. The
 * game's stage time only runs while the game runs, so honest runs are always below the wall time.
 */
export const STAGE_TIME_TOLERANCE = { ratio: 1.02, flatMs: 3_000 } as const
/** Per-kill gold is rounded, so the cap carries 25% of room. */
const GOLD_TOLERANCE = 1.25
/** Drop counts may exceed their mean by this many standard deviations... */
const DROP_STANDARD_DEVIATIONS = 4
/** ...plus this flat allowance for short runs. */
const DROP_FLAT_ALLOWANCE = 3

/** The most stage time a run can have after `elapsedMs` of wall time since it started. */
export const maxStageTimeFor = (elapsedMs: number): number =>
  elapsedMs * STAGE_TIME_TOLERANCE.ratio + STAGE_TIME_TOLERANCE.flatMs

/** The most regular enemies a run can have killed by stage time `t`: every scheduled one. */
export const maxRegularKillsBy = (
  stageNumber: number,
  difficulty: Difficulty,
  stageTimeMs: number
): number =>
  scheduledSpawnsBy(stageNumber, difficulty, stageTimeMs) +
  eventEnemiesBy(stageNumber, difficulty, stageTimeMs)

/**
 * The most kill gold a run can have earned by stage time `t` (every enemy as valuable as it can
 * be, killed as late as `t`): regular kills at the best gold value of the mix, mini-bosses at the
 * elite value, and every boss reached at the end-of-stage gold scale, times the tolerance. It is
 * an upper bound because the mix and the gold scale only grow with time.
 */
export const maxKillGold = (
  stageId: StageId,
  difficulty: Difficulty,
  stageTimeMs: number
): number => {
  const stageNumber = stageNumberOf(stageId)
  const goldScale = goldTimeScale(stageNumber, stageTimeMs)
  let bestGoldValue = 0
  for (const entry of compositionAt(stageNumber, stageTimeMs)) {
    bestGoldValue = Math.max(bestGoldValue, ENEMY_ARCHETYPE_STATS[entry.archetype].goldValue)
  }
  const regularGold =
    maxRegularKillsBy(stageNumber, difficulty, stageTimeMs) * bestGoldValue * goldScale
  const miniBossGold =
    miniBossesBy(stageNumber, difficulty, stageTimeMs) *
    ENEMY_ARCHETYPE_STATS.elite.goldValue *
    goldScale
  const bossGold =
    bossesReachedBy(stageNumber, stageTimeMs) *
    ENEMY_ARCHETYPE_STATS.boss.goldValue *
    goldTimeScale(stageNumber, Number.POSITIVE_INFINITY)
  return (regularGold + miniBossGold + bossGold) * GOLD_TOLERANCE
}

/** The most drops `kills` rolls of chance `chance` give, almost surely (mean + 4 deviations + 3). */
const dropLimit = (kills: number, chance: number): number =>
  kills * chance +
  DROP_STANDARD_DEVIATIONS * Math.sqrt(kills * chance * (1 - chance)) +
  DROP_FLAT_ALLOWANCE

/** Most regular gear drops by stage time `t`: every scheduled kill counts. */
export const maxGearDrops = (
  stageId: StageId,
  difficulty: Difficulty,
  stageTimeMs: number
): number => {
  const stageNumber = stageNumberOf(stageId)
  return dropLimit(
    maxRegularKillsBy(stageNumber, difficulty, stageTimeMs),
    gearDropChance(false, difficulty, stageNumber)
  )
}

/**
 * Most drops of one material kind from kills by stage time `t` (feature 011, research R6; feature
 * 015, R7): the gear limit's formula (mean + 4 deviations + 3), with every scheduled kill counted
 * at the best chance of the mix at `t` (the chance only grows with time). The scales come from
 * the stage, the difficulty and the run's stored material `factor`. Chests are covered by the
 * flat allowance.
 */
const maxMaterialDrops = (
  kind: DropMaterialKind,
  stageId: StageId,
  difficulty: Difficulty,
  stageTimeMs: number,
  factor: number
): number => {
  const stageNumber = stageNumberOf(stageId)
  const scales = materialDropScales(stageNumber, difficulty, factor)
  let bestChance = 0
  for (const entry of compositionAt(stageNumber, stageTimeMs)) {
    bestChance = Math.max(
      bestChance,
      materialDropChance(scales, kind, entry.archetype, stageTimeMs, stageNumber)
    )
  }
  return dropLimit(maxRegularKillsBy(stageNumber, difficulty, stageTimeMs), bestChance)
}

/** Most scrolls (any rank) from enemies by stage time `t`. */
export const maxScrollDrops = (
  stageId: StageId,
  difficulty: Difficulty,
  stageTimeMs: number,
  factor: number
): number => maxMaterialDrops("scroll", stageId, difficulty, stageTimeMs, factor)

/** Most Enhancement Stones from enemies by stage time `t`. */
export const maxStoneDrops = (
  stageId: StageId,
  difficulty: Difficulty,
  stageTimeMs: number,
  factor: number
): number => maxMaterialDrops("stone", stageId, difficulty, stageTimeMs, factor)

/** Most Purity Stones from enemies by stage time `t`. */
export const maxPurityDrops = (
  stageId: StageId,
  difficulty: Difficulty,
  stageTimeMs: number,
  factor: number
): number => maxMaterialDrops("purity", stageId, difficulty, stageTimeMs, factor)

/** Most small chests by stage time `t`: one for every mini-boss that has started. */
export const maxMiniChests = (
  stageId: StageId,
  difficulty: Difficulty,
  stageTimeMs: number
): number => miniBossesBy(stageNumberOf(stageId), difficulty, stageTimeMs)

/** Most boss chests by stage time `t`: one for every boss time that has been reached. */
export const maxBossChests = (stageId: StageId, stageTimeMs: number): number =>
  bossesReachedBy(stageNumberOf(stageId), stageTimeMs)
