import { onBeforeUnmount } from "vue"
import { phaserBridge } from "@/game/PhaserBridge"
import type { BridgeEventMap, BridgeEventHandler, BridgeEventKey } from "@/types/events"

/**
 * Vue-facing thin wrapper around the PhaserBridge singleton.
 * Subscriptions registered via `on()` auto-dispose on component unmount.
 */
export const useBridge = () => {
  const unsubs: Array<() => void> = []

  const on = <K extends BridgeEventKey>(event: K, handler: BridgeEventHandler<K>): (() => void) => {
    const unsub = phaserBridge.on(event, handler)
    unsubs.push(unsub)
    return unsub
  }

  const emit = <K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]): void => {
    phaserBridge.emit(event, payload)
  }

  onBeforeUnmount(() => {
    for (const unsub of unsubs) unsub()
    unsubs.length = 0
  })

  return { on, emit, bridge: phaserBridge }
}
