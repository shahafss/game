import type { GearDropSystem } from "@/game/systems/GearDropSystem"
import type { Item } from "@/types/item"
import type { MaterialId } from "@/types/material"
import type { StoneDropKind } from "@/types/save"

/**
 * Dev hook: spawns a gear drop at (x, y). An explicit item becomes a debug drop (no claim); no
 * item spawns the next regular drop, so the server's claim grants what the seed says. The kinds
 * `stone` and `purity` (feature 011) and `scroll` (feature 012) spawn the run's next drop of that
 * kind instead. The kind `material` (feature 025) spawns a display-only drop of the given material.
 */
export const spawnDebugGearDrop = (
  gearDrops: Pick<
    GearDropSystem,
    | "spawnDebugItemAt"
    | "spawnNextRegularDropAt"
    | "spawnNextStoneDropAt"
    | "spawnNextScrollDropAt"
    | "spawnDisplayMaterialAt"
  >,
  x: number,
  y: number,
  stageTimeMs: number,
  item: Item | undefined,
  kind: "gear" | StoneDropKind | "scroll" | "material" = "gear",
  material?: MaterialId
): void => {
  if (kind === "material") {
    if (material !== undefined) gearDrops.spawnDisplayMaterialAt(x, y, material, stageTimeMs)
    return
  }
  if (kind === "scroll") {
    gearDrops.spawnNextScrollDropAt(x, y, stageTimeMs)
    return
  }
  if (kind !== "gear") {
    gearDrops.spawnNextStoneDropAt(x, y, kind, stageTimeMs)
    return
  }
  if (item === undefined) {
    gearDrops.spawnNextRegularDropAt(x, y, stageTimeMs)
    return
  }
  gearDrops.spawnDebugItemAt(x, y, item, stageTimeMs)
}
