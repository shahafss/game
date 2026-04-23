import type {
  BridgeEvent,
  BridgeEventHandler,
  BridgeEventOf,
  BridgeEventType,
} from "@/types/events";

type UnknownHandler = (event: BridgeEvent) => void;

/**
 * Typed, Vue/Phaser-agnostic event bus. The ONE allowed channel between the
 * Vue (UI) and Phaser (simulation) halves of the app.
 *
 * Usage:
 *   phaserBridge.on("cmd:apply-joystick", (e) => moveVector.set(e.x, e.y));
 *   phaserBridge.emit({ type: "run:hp-changed", hp: 50, max: 100 });
 */
class PhaserBridge {
  private readonly handlers = new Map<BridgeEventType, Set<UnknownHandler>>();

  on<T extends BridgeEventType>(
    type: T,
    handler: BridgeEventHandler<T>,
  ): () => void {
    let bucket = this.handlers.get(type);
    if (!bucket) {
      bucket = new Set();
      this.handlers.set(type, bucket);
    }
    bucket.add(handler as UnknownHandler);
    return () => {
      bucket!.delete(handler as UnknownHandler);
    };
  }

  off<T extends BridgeEventType>(
    type: T,
    handler: BridgeEventHandler<T>,
  ): void {
    const bucket = this.handlers.get(type);
    if (!bucket) return;
    bucket.delete(handler as UnknownHandler);
  }

  emit<E extends BridgeEvent>(event: E): void {
    const bucket = this.handlers.get(event.type);
    if (!bucket || bucket.size === 0) return;
    for (const handler of bucket) handler(event);
  }

  once<T extends BridgeEventType>(
    type: T,
    handler: BridgeEventHandler<T>,
  ): () => void {
    const unsub = this.on(type, (event) => {
      unsub();
      handler(event as BridgeEventOf<T>);
    });
    return unsub;
  }

  clear(type?: BridgeEventType): void {
    if (type) this.handlers.delete(type);
    else this.handlers.clear();
  }
}

export const phaserBridge = new PhaserBridge();
export type PhaserBridgeApi = PhaserBridge;
