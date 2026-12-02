import { ENEMY_ARCHETYPE_STATS } from "@/data/enemies.config"
import { compositionAt, scheduledSpawnsBy, slotsPerDraw } from "@/data/spawnSchedule.rules"
import { stageLengthMs } from "@/data/stages.config"
import { stageTimeline } from "@/data/timeline.rules"
import type { Difficulty } from "@/types/stages"

// Feature 028 (FR-018, FR-019; research R8): the in-run level curve. Pure, so the director and the
// tests share the same numbers. The whole curve is scaled by how much XP the run's stage offers, so
// every stage levels at about the same pace.
//
// Feature 041 (research R4, FR-011): the curve has two straight parts. Levels 1 to 6 need little
// XP and grow slowly (6, 14, 22, 30, 38, 46), so the first level-up comes at about 9 s and the run
// reaches level 6 or 7 by 2:00; from level 7 each level adds RUN_XP_STEP, so the run still ends at
// about level 20 as before (feature 028's curve was 30 + 15 a level).

/** XP for level 1 -> 2 before the stage scale. */
export const RUN_XP_BASE = 6
/** XP each level adds before the stage scale, for levels 2 to RUN_XP_EARLY_LEVELS. */
export const RUN_XP_EARLY_STEP = 8
/** The last level that uses the early step. */
export const RUN_XP_EARLY_LEVELS = 6
/** XP each level adds before the stage scale, from level RUN_XP_EARLY_LEVELS + 1 on. */
export const RUN_XP_STEP = 27

const MS_PER_SECOND = 1_000
/** XP needed to leave the last early level (46). */
const LAST_EARLY_XP = RUN_XP_BASE + RUN_XP_EARLY_STEP * (RUN_XP_EARLY_LEVELS - 1)

/** XP needed to leave `level`, before the stage scale. Strictly rising. */
export const baseXpRequired = (level: number): number =>
  level <= RUN_XP_EARLY_LEVELS
    ? RUN_XP_BASE + RUN_XP_EARLY_STEP * (level - 1)
    : LAST_EARLY_XP + RUN_XP_STEP * (level - RUN_XP_EARLY_LEVELS)

/** XP needed to leave `level` with the stage's scale. */
export const runXpRequired = (level: number, scale: number): number =>
  Math.round(baseXpRequired(level) * scale)

/**
 * XP above the level's need, kept for the next level: `Math.max(0, xp - required)` (feature 036,
 * FR-006). XP is never lost: a level-up takes exactly its need.
 */
export const carriedXp = (xp: number, required: number): number => Math.max(0, xp - required)

/** True when the XP reaches the level's need; never for a need of 0 or less (feature 036). */
export const isLevelUpDue = (xp: number, required: number): boolean =>
  required > 0 && xp >= required

/** Mean XP of one scheduled slot at stage time `stageTimeMs` (a swarmer draw fills several slots). */
const meanSlotXp = (stageNumber: number, stageTimeMs: number): number => {
  let weightedXp = 0
  let totalSlots = 0
  for (const entry of compositionAt(stageNumber, stageTimeMs)) {
    const slotWeight = entry.weight * slotsPerDraw(entry.archetype)
    weightedXp += slotWeight * ENEMY_ARCHETYPE_STATS[entry.archetype].xpValue
    totalSlots += slotWeight
  }
  return totalSlots > 0 ? weightedXp / totalSlots : 0
}

const expectedCache = new Map<number, number>()

/**
 * The XP of every scheduled regular enemy and every event enemy over the full stage (mini-bosses
 * and bosses are not counted). Cached per stage and difficulty.
 */
export const expectedStageXp = (stageNumber: number, difficulty: Difficulty): number => {
  const key = stageNumber * 2 + (difficulty === "hard" ? 1 : 0)
  const cached = expectedCache.get(key)
  if (cached !== undefined) return cached
  const lengthSeconds = Math.floor(stageLengthMs(stageNumber) / MS_PER_SECOND)
  let total = 0
  let previousSpawns = 0
  for (let second = 1; second <= lengthSeconds; second++) {
    const stageTimeMs = second * MS_PER_SECOND
    const spawns = scheduledSpawnsBy(stageNumber, difficulty, stageTimeMs)
    total += (spawns - previousSpawns) * meanSlotXp(stageNumber, stageTimeMs)
    previousSpawns = spawns
  }
  for (const event of stageTimeline(stageNumber, difficulty)) {
    if (event.kind === "miniBoss") continue
    const perEnemy =
      event.archetype === "mix" || event.archetype === "elite"
        ? meanSlotXp(stageNumber, event.startMs)
        : ENEMY_ARCHETYPE_STATS[event.archetype].xpValue
    total += event.count * perEnemy
  }
  expectedCache.set(key, total)
  return total
}

/** The stage's XP relative to stage 1 on normal (stage 1 normal = 1). */
export const stageXpScale = (stageNumber: number, difficulty: Difficulty): number =>
  expectedStageXp(stageNumber, difficulty) / expectedStageXp(1, "normal")
