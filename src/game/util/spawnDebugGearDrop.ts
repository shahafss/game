import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import type { Item } from "@/types/item"

/**
 * Dev hook: spawns a gear drop at (x, y). An explicit item becomes a debug drop (no claim); no
 * item spawns the next regular drop, so the server's claim grants what the seed says.
 */
export const spawnDebugGearDrop = (
  gearDrops: Pick<GearDropSystem, "spawnDebugItemAt" | "spawnNextRegularDropAt">,
  x: number,
  y: number,
  wave: number,
  item: Item | undefined
): void => {
  if (item === undefined) {
    gearDrops.spawnNextRegularDropAt(x, y, wave)
    return
  }
  gearDrops.spawnDebugItemAt(x, y, item, wave)
}
