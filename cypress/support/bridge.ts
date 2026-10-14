// Typed access to window.__bridge__ (exposed by PhaserBridge in dev/test builds).
// Only `import type` from src/: the Cypress bundler does not resolve "@/" at run time.
import type { BridgeEventKey, BridgeEventMap } from "../../src/types/events"

type TestBridgeHandler<K extends BridgeEventKey> = (payload: BridgeEventMap[K]) => void

/** Mirrors the public event API of PhaserBridge (on/once return an unsubscribe). */
export interface TestBridge {
  on<K extends BridgeEventKey>(event: K, handler: TestBridgeHandler<K>): () => void
  once<K extends BridgeEventKey>(event: K, handler: TestBridgeHandler<K>): () => void
  emit<K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]): void
}

interface WindowWithBridge extends Window {
  __bridge__?: TestBridge
}

export const getBridge = (win: Window): TestBridge => {
  const bridge = (win as WindowWithBridge).__bridge__
  if (!bridge) throw new Error("window.__bridge__ is not exposed (dev/test build required)")
  return bridge
}
