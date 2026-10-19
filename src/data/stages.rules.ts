// Stage unlock rules (feature 007, research R2). Pure: they take the unlocked list and return what
// is newly unlocked; the caller stores it.
import { STAGES } from "@/data/stages.config"
import type { StageId } from "@/types/ids"

/**
 * Called when the player beats the final wave of a stage. Unlocks the next stage in the ordered
 * STAGES list regardless of the `highestWave` threshold so victory always rewards progression.
 * Returns the StageId that was unlocked, or null if the completed stage was the last one (or the
 * next stage is already unlocked).
 */
export const markStageCompleted = (
  unlocked: readonly StageId[],
  stageId: StageId
): StageId | null => {
  const index = STAGES.findIndex((stage) => stage.id === stageId)
  if (index < 0 || index >= STAGES.length - 1) return null
  const nextStageId = STAGES[index + 1].id
  return unlocked.includes(nextStageId) ? null : nextStageId
}

/**
 * Checks every stage unlock condition against the highest wave and the stages unlocked so far, and
 * returns the newly eligible stages in stage order. A stage unlocked earlier in the same call
 * counts for the stages after it, so one call can unlock several stages in a row.
 */
export const evaluateUnlocks = (unlocked: readonly StageId[], highestWave: number): StageId[] => {
  const unlockedNow = new Set<StageId>(unlocked)
  const newlyUnlocked: StageId[] = []
  for (const stage of STAGES) {
    if (unlockedNow.has(stage.id)) continue
    const condition = stage.unlockCondition
    if (condition === null) continue
    const conditionMet =
      ("highestWave" in condition && highestWave >= condition.highestWave) ||
      ("stageId" in condition && unlockedNow.has(condition.stageId))
    if (!conditionMet) continue
    unlockedNow.add(stage.id)
    newlyUnlocked.push(stage.id)
  }
  return newlyUnlocked
}
