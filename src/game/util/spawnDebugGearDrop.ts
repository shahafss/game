import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import type { Item } from "@/types/item"
import type { StoneDropKind } from "@/types/save"

/**
 * Dev hook: spawns a gear drop at (x, y). An explicit item becomes a debug drop (no claim); no
 * item spawns the next regular drop, so the server's claim grants what the seed says. The kinds
 * `stone` and `purity` (feature 011) spawn the run's next drop of that kind instead.
 */
export const spawnDebugGearDrop = (
  gearDrops: Pick<
    GearDropSystem,
    "spawnDebugItemAt" | "spawnNextRegularDropAt" | "spawnNextStoneDropAt"
  >,
  x: number,
  y: number,
  wave: number,
  item: Item | undefined,
  kind: "gear" | StoneDropKind = "gear"
): void => {
  if (kind !== "gear") {
    gearDrops.spawnNextStoneDropAt(x, y, kind, wave)
    return
  }
  if (item === undefined) {
    gearDrops.spawnNextRegularDropAt(x, y, wave)
    return
  }
  gearDrops.spawnDebugItemAt(x, y, item, wave)
}
