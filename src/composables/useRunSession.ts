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
  const startRun = (): void => {
    inRun.value = true;
  };

  const endRun = (): void => {
    inRun.value = false;
    activeTab.value = "home";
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
    setActiveTab,
  };
};

export type UseRunSessionApi = ReturnType<typeof useRunSession>;
