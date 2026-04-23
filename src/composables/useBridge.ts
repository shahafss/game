import { onBeforeUnmount } from "vue";
import { phaserBridge } from "@/game/PhaserBridge";
import type {
  BridgeEvent,
  BridgeEventHandler,
  BridgeEventType,
} from "@/types/events";

/**
 * Vue-facing thin wrapper around the PhaserBridge singleton.
 * Subscriptions registered via `on()` auto-dispose on component unmount.
 */
export const useBridge = () => {
  const unsubs: Array<() => void> = [];

  const on = <T extends BridgeEventType>(
    type: T,
    handler: BridgeEventHandler<T>,
  ): (() => void) => {
    const unsub = phaserBridge.on(type, handler);
    unsubs.push(unsub);
    return unsub;
  };

  const emit = <E extends BridgeEvent>(event: E): void => {
    phaserBridge.emit(event);
  };

  onBeforeUnmount(() => {
    for (const unsub of unsubs) unsub();
    unsubs.length = 0;
  });

  return { on, emit, bridge: phaserBridge };
};
