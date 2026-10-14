import { vi } from "vitest"
import { phaserBridge } from "@/game/PhaserBridge"
import type { BridgeEventKey, BridgeEventMap } from "@/types/events"

/**
 * Register a spy on a bridge event for the duration of the current test.
 * Returns the spy fn, which accumulates every payload received.
 *
 * Usage:
 *   const spy = spyOnBridge("run:enemy-killed")
 *   // ... trigger action ...
 *   expect(spy).toHaveBeenCalledWith({ x: 0, y: 0, xp: 5 })
 */
export const spyOnBridge = <K extends BridgeEventKey>(event: K) => {
  const spy = vi.fn<(payload: BridgeEventMap[K]) => void>()
  phaserBridge.on(event, spy)
  return spy
}

/**
 * Emit a bridge event and return a promise that resolves with the first
 * matching response event payload, or rejects after `timeoutMs`.
 *
 * Usage:
 *   const result = await emitAndWait("cmd:pause", {}, "run:paused", 100)
 */
export const emitAndWait = <
  Req extends BridgeEventKey,
  Res extends BridgeEventKey,
>(
  reqEvent: Req,
  reqPayload: BridgeEventMap[Req],
  resEvent: Res,
  timeoutMs = 100
): Promise<BridgeEventMap[Res]> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for bridge event "${resEvent}"`)),
      timeoutMs
    )
    phaserBridge.once(resEvent, (payload) => {
      clearTimeout(timer)
      resolve(payload)
    })
    phaserBridge.emit(reqEvent, reqPayload)
  })

/**
 * Collect all payloads emitted on `event` while `fn` runs synchronously.
 * Useful for asserting multiple emissions in a single action.
 */
export const collectEmissions = <K extends BridgeEventKey>(
  event: K,
  fn: () => void
): BridgeEventMap[K][] => {
  const collected: BridgeEventMap[K][] = []
  const unsub = phaserBridge.on(event, (payload) => collected.push(payload))
  fn()
  unsub()
  return collected
}
