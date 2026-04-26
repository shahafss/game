import { readonly, ref } from "vue";

/**
 * Tracks whether a run is currently active. Shared as a module-level
 * singleton so both the NavigationShell (which hides during a run) and
 * the RunResultModal (which ends the run) can coordinate without prop
 * drilling or a bridge event loop.
 */
const inRun = ref(false);
const activeTab = ref<"home" | "character" | "shop" | "blacksmith" | "upgrades">("home");

export const useRunSession = () => {
  /**
   * Reset the Vue-side run state to its initial values. Called before
   * every new run so residual flags from a previous run can never leak
   * into the next one. Matches the "Fresh Boot" contract in RunScene.
   */
  const resetRunState = (): void => {
    inRun.value = false;
    activeTab.value = "home";
  };

  const startRun = (): void => {
    resetRunState();
    inRun.value = true;
  };

  const endRun = (): void => {
    resetRunState();
  };

  const setActiveTab = (
    tab: "home" | "character" | "shop" | "blacksmith" | "upgrades",
  ): void => {
    activeTab.value = tab;
  };

  return {
    inRun: readonly(inRun),
    activeTab: readonly(activeTab),
    startRun,
    endRun,
    resetRunState,
    setActiveTab,
  };
};

export type UseRunSessionApi = ReturnType<typeof useRunSession>;
