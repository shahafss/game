import { readonly, ref } from "vue"

/**
 * Tracks whether a run is currently active. Shared as a module-level
 * singleton so both the NavigationShell (which hides during a run) and
 * the RunResultModal (which ends the run) can coordinate without prop
 * drilling or a bridge event loop.
 */
const inRun = ref(false)
/** True while the run is paused because the connection was lost (feature 007, Story 3). */
const connectionLost = ref(false)
/**
 * True while the run is paused because its session ended (feature 007, Story 4). It is set along
 * with `connectionLost`, but only a sign-in lifts it, never the connection coming back.
 */
const sessionEnded = ref(false)
const activeTab = ref<"battle" | "character" | "shop" | "blacksmith" | "skills">("battle")

export const useRunSession = () => {
  /**
   * Reset the Vue-side run state to its initial values. Called before
   * every new run so residual flags from a previous run can never leak
   * into the next one. Matches the "Fresh Boot" contract in RunScene.
   */
  const resetRunState = (): void => {
    inRun.value = false
    connectionLost.value = false
    sessionEnded.value = false
    activeTab.value = "battle"
  }

  const setConnectionLost = (lost: boolean): void => {
    if (connectionLost.value !== lost) connectionLost.value = lost
  }

  const setSessionEnded = (ended: boolean): void => {
    if (sessionEnded.value !== ended) sessionEnded.value = ended
  }

  const startRun = (): void => {
    resetRunState()
    inRun.value = true
  }

  const endRun = (): void => {
    resetRunState()
  }

  const setActiveTab = (tab: "battle" | "character" | "shop" | "blacksmith" | "skills"): void => {
    activeTab.value = tab
  }

  return {
    inRun: readonly(inRun),
    connectionLost: readonly(connectionLost),
    setConnectionLost,
    sessionEnded: readonly(sessionEnded),
    setSessionEnded,
    activeTab: readonly(activeTab),
    startRun,
    endRun,
    resetRunState,
    setActiveTab,
  }
}

export type UseRunSessionApi = ReturnType<typeof useRunSession>
