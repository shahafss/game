// Stage unlock rule (feature 007, research R2; feature 013: clearing is the only unlock, FR-003).
// Pure: it takes the unlocked list and returns what is newly unlocked; the caller stores it.
import { STAGES } from "@/data/stages.config"
import type { StageId } from "@/types/ids"

/**
 * Called when the player beats the final boss of a stage. Returns the StageId of the next stage,
 * or null if the completed stage was the last one (or unknown, or the next stage is already
 * unlocked).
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
