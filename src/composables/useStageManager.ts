import { computed } from "vue"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import { useGameState } from "@/composables/useGameState"
import { refuseWhileRunElsewhere, usePlayerActions } from "@/composables/usePlayerActions"
import type { ActionOutcome } from "@/composables/usePlayerActions"
import { STAGES, getStageById } from "@/data/stages.config"
import {
  isHardUnlocked as isHardUnlockedRule,
  shownDifficulty as shownDifficultyRule,
} from "@/data/hardLock.rules"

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

  // Feature 042 (FR-001): Hard opens on a stage only after a Normal win on it.
  const isHardUnlocked = (stageId: StageId): boolean =>
    isHardUnlockedRule(game.state.normalWonStages, stageId)

  // The difficulty the lobby shows and starts with: a stored Hard only counts where it is open.
  const shownDifficulty = computed((): Difficulty =>
    shownDifficultyRule(
      game.state.selectedDifficulty,
      game.state.selectedStage,
      game.state.normalWonStages
    )
  )

  const selectDifficulty = async (difficulty: Difficulty): Promise<ActionOutcome | null> => {
    const viewOnly = refuseWhileRunElsewhere("stage")
    if (viewOnly) return viewOnly
    // A locked Hard is never sent: the server would refuse it with HARD_LOCKED.
    if (difficulty === "hard" && !isHardUnlocked(game.state.selectedStage)) return null
    return actions.selectDifficulty(difficulty)
  }

  const allStages = STAGES

  const getStage = getStageById

  return {
    allStages,
    unlockedStages,
    selectedStage,
    selectedDifficulty,
    shownDifficulty,
    isHardUnlocked,
    isStageUnlocked,
    selectStage,
    selectDifficulty,
    getStage,
  }
}

export type UseStageManagerApi = ReturnType<typeof useStageManager>
