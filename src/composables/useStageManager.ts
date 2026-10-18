import { computed } from "vue"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import { useGameState } from "@/composables/useGameState"
import { refuseWhileRunElsewhere, usePlayerActions } from "@/composables/usePlayerActions"
import type { ActionOutcome } from "@/composables/usePlayerActions"
import { STAGES, getStageById } from "@/data/stages.config"

/**
 * Derived composable over useGameState that exposes stage selection and unlock logic. Selections
 * are server actions (usePlayerActions). Unlocking a stage is the server's, at the end of a run.
 */
export const useStageManager = () => {
  const game = useGameState()
  const actions = usePlayerActions()

  const unlockedStages = computed(() => game.state.unlockedStages)
  const selectedStage = computed(() => game.state.selectedStage)
  const selectedDifficulty = computed(() => game.state.selectedDifficulty)

  const isStageUnlocked = (stageId: StageId): boolean => game.state.unlockedStages.includes(stageId)

  const selectStage = async (stageId: StageId): Promise<ActionOutcome | null> => {
    // The view-only check comes first, before the lock check (R17).
    const viewOnly = refuseWhileRunElsewhere("stage")
    if (viewOnly) return viewOnly
    // A locked stage is never sent: the player can look at it, but not select it.
    if (!isStageUnlocked(stageId)) return null
    return actions.selectStage(stageId)
  }

  const selectDifficulty = (difficulty: Difficulty): Promise<ActionOutcome> =>
    actions.selectDifficulty(difficulty)

  const allStages = STAGES

  const getStage = getStageById

  return {
    allStages,
    unlockedStages,
    selectedStage,
    selectedDifficulty,
    isStageUnlocked,
    selectStage,
    selectDifficulty,
    getStage,
  }
}

export type UseStageManagerApi = ReturnType<typeof useStageManager>
