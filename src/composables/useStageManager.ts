import { computed } from "vue";
import type { StageId } from "@/types/ids";
import type { Difficulty } from "@/types/stages";
import { useGameState } from "@/composables/useGameState";
import { STAGES, getStageById } from "@/data/stages.config";

/**
 * Derived composable over useGameState that exposes stage selection
 * and unlock logic. All writes go through useGameState actions so
 * persistence is handled transparently.
 */
export const useStageManager = () => {
  const game = useGameState();

  const unlockedStages = computed(() => game.state.unlockedStages);
  const selectedStage = computed(() => game.state.selectedStage);
  const selectedDifficulty = computed(() => game.state.selectedDifficulty);

  const isStageUnlocked = (stageId: StageId): boolean =>
    game.state.unlockedStages.includes(stageId);

  const canStartRun = computed(
    () => isStageUnlocked(selectedStage.value),
  );

  const selectStage = (stageId: StageId): void => {
    if (isStageUnlocked(stageId)) {
      game.setSelectedStage(stageId);
    }
  };

  const selectDifficulty = (difficulty: Difficulty): void => {
    game.setSelectedDifficulty(difficulty);
  };

  /**
   * Check all stage unlock conditions against the current highestWave
   * and previously completed stages, then unlock any newly eligible stages.
   * Call this after a run ends.
   */
  const evaluateUnlocks = (): StageId[] => {
    const newlyUnlocked: StageId[] = [];
    for (const stage of STAGES) {
      if (isStageUnlocked(stage.id)) continue;
      const cond = stage.unlockCondition;
      if (cond === null) continue;
      if ("highestWave" in cond && game.state.highestWave >= cond.highestWave) {
        game.unlockStage(stage.id);
        newlyUnlocked.push(stage.id);
      } else if ("stageId" in cond && isStageUnlocked(cond.stageId)) {
        game.unlockStage(stage.id);
        newlyUnlocked.push(stage.id);
      }
    }
    return newlyUnlocked;
  };

  /**
   * Called when the player beats the final wave of a stage. Unlocks the
   * next stage in the ordered STAGES list regardless of the `highestWave`
   * threshold so victory always rewards progression. Returns the StageId
   * that was unlocked, or null if the completed stage was the last one
   * (or the next stage is already unlocked).
   */
  const markStageCompleted = (stageId: StageId): StageId | null => {
    const idx = STAGES.findIndex((s) => s.id === stageId);
    if (idx < 0 || idx >= STAGES.length - 1) return null;
    const next = STAGES[idx + 1];
    if (isStageUnlocked(next.id)) return null;
    game.unlockStage(next.id);
    return next.id;
  };

  const allStages = STAGES;

  const getStage = getStageById;

  return {
    allStages,
    unlockedStages,
    selectedStage,
    selectedDifficulty,
    canStartRun,
    isStageUnlocked,
    selectStage,
    selectDifficulty,
    evaluateUnlocks,
    markStageCompleted,
    getStage,
  };
};

export type UseStageManagerApi = ReturnType<typeof useStageManager>;
