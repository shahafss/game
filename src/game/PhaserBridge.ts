import type { BridgeEventMap, BridgeEventKey, BridgeEventHandler } from "@/types/events"

// Internal type used to store handlers in a heterogeneous Map bucket.
// The cast in on()/off()/emit() is the only place variance is bridged.
type AnyPayload = BridgeEventMap[BridgeEventKey]
type AnyHandler = (payload: AnyPayload) => void

/**
 * Strictly-typed, Vue/Phaser-agnostic event bus. The ONE allowed channel
 * between the Vue (UI) and Phaser (simulation) halves of the app.
 *
 * Usage:
 *   phaserBridge.on("cmd:apply-joystick", (p) => moveVector.set(p.x, p.y));
 *   phaserBridge.emit("run:hp-changed", { hp: 50, max: 100 });
 */
class PhaserBridge {
  private readonly handlers = new Map<BridgeEventKey, Set<AnyHandler>>()

  on<K extends BridgeEventKey>(event: K, handler: BridgeEventHandler<K>): () => void {
    let bucket = this.handlers.get(event)
    if (!bucket) {
      bucket = new Set()
      this.handlers.set(event, bucket)
    }
    bucket.add(handler as AnyHandler)
    return () => {
      bucket!.delete(handler as AnyHandler)
    }
  }

  off<K extends BridgeEventKey>(event: K, handler: BridgeEventHandler<K>): void {
    this.handlers.get(event)?.delete(handler as AnyHandler)
  }

  emit<K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]): void {
    const bucket = this.handlers.get(event)
    if (!bucket || bucket.size === 0) return
    for (const handler of bucket) handler(payload as AnyPayload)
  }

  once<K extends BridgeEventKey>(event: K, handler: BridgeEventHandler<K>): () => void {
    const unsub = this.on(event, (payload) => {
      unsub()
      handler(payload)
    })
    return unsub
  }

  clear(event?: BridgeEventKey): void {
    if (event) this.handlers.delete(event)
    else this.handlers.clear()
  }
}

export const phaserBridge = new PhaserBridge()
export type PhaserBridgeApi = PhaserBridge
