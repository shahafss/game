import { computed, readonly, ref } from "vue"
import type { StageId } from "@/types/ids"
import type { Difficulty, StageBlock } from "@/types/stages"
import { onStateCleared, useGameState } from "@/composables/useGameState"
import { refuseWhileRunElsewhere, usePlayerActions } from "@/composables/usePlayerActions"
import type { ActionOutcome } from "@/composables/usePlayerActions"
import { STAGES, STAGE_COUNT, getStageById, stageNumberOf } from "@/data/stages.config"
import { highestUnlockedStageNumber } from "@/data/materialDrops.rules"

const STAGES_PER_BLOCK = 10

// Feature 032 (FR-011, research R8): the stage the Home carousel showed last, locked or not. One
// value per page, in memory only (never saved or sent). The scroll tooltip reads it for the odds.
const viewedStage = ref<StageId | null>(null)
const viewedStageId = readonly(viewedStage)

// App-lifetime registration, like usePlayerActions: an account change forgets the shown stage.
onStateCleared(() => {
  viewedStage.value = null
})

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

  // Feature 013 (FR-018): the data behind the jump bar. The frontier is the highest unlocked stage
  // by number, whatever the order of the unlocked list.
  const frontierStageId = computed(
    (): StageId => STAGES[highestUnlockedStageNumber(game.state.unlockedStages) - 1].id
  )

  const stageBlocks = computed((): StageBlock[] => {
    const unlockedNumbers = game.state.unlockedStages
      .filter((stageId) => getStageById(stageId) !== undefined)
      .map((stageId) => stageNumberOf(stageId))
    const blocks: StageBlock[] = []
    for (let firstNumber = 1; firstNumber <= STAGE_COUNT; firstNumber += STAGES_PER_BLOCK) {
      blocks.push({
        label: `${firstNumber}–${firstNumber + STAGES_PER_BLOCK - 1}`,
        firstStageId: STAGES[firstNumber - 1].id,
        hasUnlocked: unlockedNumbers.some(
          (stageNumber) => stageNumber >= firstNumber && stageNumber < firstNumber + STAGES_PER_BLOCK
        ),
      })
    }
    return blocks
  })

  const setViewedStage = (stageId: StageId): void => {
    viewedStage.value = stageId
  }

  const allStages = STAGES

  const getStage = getStageById

  return {
    allStages,
    frontierStageId,
    viewedStageId,
    setViewedStage,
    stageBlocks,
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
