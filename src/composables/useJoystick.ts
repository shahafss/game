import { readonly, ref } from "vue";
import { phaserBridge } from "@/game/PhaserBridge";

export interface JoystickVector {
  x: number;
  y: number;
}

/**
 * Virtual joystick source of truth. The overlay component writes here via
 * `setVector()` and the bridge is notified so the Phaser scene can consume
 * the command each frame.
 */
const vector = ref<JoystickVector>({ x: 0, y: 0 });
const active = ref(false);

const clampUnit = (n: number): number => {
  if (n > 1) return 1;
  if (n < -1) return -1;
  return n;
};

const setVector = (x: number, y: number): void => {
  const cx = clampUnit(x);
  const cy = clampUnit(y);
  vector.value = { x: cx, y: cy };
  phaserBridge.emit({ type: "cmd:apply-joystick", x: cx, y: cy });
};

const reset = (): void => {
  active.value = false;
  setVector(0, 0);
};

const setActive = (value: boolean): void => {
  active.value = value;
  if (!value) setVector(0, 0);
};

export const useJoystick = () => ({
  vector: readonly(vector),
  active: readonly(active),
  setVector,
  setActive,
  reset,
});

export type UseJoystickApi = ReturnType<typeof useJoystick>;
