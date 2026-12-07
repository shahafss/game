// Hard lock rule (feature 042, data-model "Hard lock rule"). Pure and shared with the server: Hard
// opens on a stage only after a server-accepted Normal victory on it.
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"

/** True when the player has won `stageId` on Normal, which opens Hard on it. */
export const isHardUnlocked = (normalWonStages: readonly StageId[], stageId: StageId): boolean =>
  normalWonStages.includes(stageId)

/** The difficulty to show and start with: the stored Hard only counts on a stage that unlocked it. */
export const shownDifficulty = (
  selected: Difficulty,
  stageId: StageId,
  normalWonStages: readonly StageId[]
): Difficulty =>
  selected === "hard" && isHardUnlocked(normalWonStages, stageId) ? "hard" : "normal"
