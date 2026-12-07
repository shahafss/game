import { subscribe } from "@/composables/useGameState"
import type { UseGameStateApi } from "@/composables/useGameState"
import { useRunSession } from "@/composables/useRunSession"
import { phaserBridge } from "@/game/PhaserBridge"
import type { HeroLoadout } from "@/types/events"

// Feature 007 (T040): run writes are server-owned. Every grant, the active run record and the
// run's result belong to `useRunSync`; this file only keeps the idle scene's copy of the lobby's
// hero current. A run gets its own loadout on cmd:start-run (feature 038).

/** The lobby fields `lobbyLoadout` reads, from a `useGameState().snapshot()`. */
type LobbySnapshot = Pick<
  ReturnType<UseGameStateApi["snapshot"]>,
  "selectedHeroId" | "stats" | "inventory" | "equipped" | "effects"
>

/**
 * The lobby's copy of the selected hero as a loadout: what cmd:sync-loadout sends, and what the
 * resume of a record saved before feature 038 (which has no loadout of its own) plays with.
 */
export const lobbyLoadout = (snapshot: LobbySnapshot): HeroLoadout => ({
  heroId: snapshot.selectedHeroId,
  stats: snapshot.stats,
  inventory: snapshot.inventory,
  equipped: snapshot.equipped,
  effects: snapshot.effects,
})

/** Disposer of the current install, or null while nothing is installed. */
let activeDisposer: (() => void) | null = null

/**
 * Pushes the lobby's hero loadout to Phaser (`cmd:sync-loadout`) now and after every state change
 * while no run is active. Safe to call more than once: while an install is active, the existing
 * disposer is returned and nothing is registered again. The disposer unsubscribes and allows a
 * later re-install.
 */
export const installGameplaySync = (): (() => void) => {
  if (activeDisposer) return activeDisposer

  const { inRun } = useRunSession()
  // Fires immediately on subscribe, then after every state change. The bridge cache
  // (PhaserBridge.getLoadout()) is read only by the idle cold boot, so nothing is pushed during a
  // run (feature 038, FR-005): saves, claims and refreshes never reach the running hero, and no
  // push is owed at the run end because every later scene start carries its own loadout.
  const unsubscribe = subscribe((snapshot) => {
    if (inRun.value) return
    phaserBridge.emit("cmd:sync-loadout", lobbyLoadout(snapshot))
  })

  const disposer = (): void => {
    // A second call, or a stale disposer from an earlier install, must not clear a live install.
    if (activeDisposer !== disposer) return
    unsubscribe()
    activeDisposer = null
  }
  activeDisposer = disposer
  return disposer
}
