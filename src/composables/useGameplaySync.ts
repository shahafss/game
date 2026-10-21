import { subscribe } from "@/composables/useGameState"
import { phaserBridge } from "@/game/PhaserBridge"

// Feature 007 (T040): run writes are server-owned. Every grant, the active run record and the
// run's result belong to `useRunSync`; this file only keeps Phaser's copy of the hero current.

/** Disposer of the current install, or null while nothing is installed. */
let activeDisposer: (() => void) | null = null

/**
 * Pushes the hero's loadout to Phaser (`cmd:sync-loadout`) now and after every state change. Safe
 * to call more than once: while an install is active, the existing disposer is returned and
 * nothing is registered again. The disposer unsubscribes and allows a later re-install.
 */
export const installGameplaySync = (): (() => void) => {
  if (activeDisposer) return activeDisposer

  // Fires immediately on subscribe, then after every state change: Phaser always holds the
  // current hero data (cached by PhaserBridge.getLoadout()).
  const unsubscribe = subscribe((snapshot) => {
    phaserBridge.emit("cmd:sync-loadout", {
      heroId: snapshot.selectedHeroId,
      stats: snapshot.stats,
      inventory: snapshot.inventory,
      equipped: snapshot.equipped,
      effects: snapshot.effects,
    })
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
