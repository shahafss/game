import type {
  ChestIdentity,
  GearDropIdentity,
  LootSnapshot,
  SkillChestLootSnapshot,
} from "@/types/save"
import type { Item } from "@/types/item"
import type { MaterialId } from "@/types/material"

/** The systems that re-create saved loot; narrow so tests can pass plain stubs. */
export interface RunLootTargets {
  xpSystem: { spawnGem(x: number, y: number, value: number): void }
  gearDrops: {
    spawnDropFromSave(x: number, y: number, item: Item, identity: GearDropIdentity): void
    spawnStoneDropFromSave(x: number, y: number, identity: GearDropIdentity): void
    spawnScrollDropFromSave(x: number, y: number, identity: GearDropIdentity): void
    spawnSpilledMaterialFromSave(
      x: number,
      y: number,
      material: MaterialId,
      identity: GearDropIdentity
    ): void
  }
  bossDir: { spawnChest(x: number, y: number, identity: ChestIdentity): void }
  /** Feature 028: the ground skill chests come back through their own system. */
  skillChest: { restore(chests: ReadonlyArray<SkillChestLootSnapshot>): void }
}

/**
 * Restores XP gems, uncollected gear, stone and scroll drops and unopened chests from a saved loot array.
 * XP gems are re-spawned through XpSystem so they immediately home toward the player as
 * normal. Gear drops use the full saved Item so stats and id are identical. Drops and chests keep
 * their saved identity (kind, index, stage time), so a restored pickup or opening claims the same loot.
 * Chests are re-spawned closed, without the boss-death pop-in tween.
 */
export const hydrateRunLoot = (
  saved: ReadonlyArray<LootSnapshot>,
  { xpSystem, gearDrops, bossDir, skillChest }: RunLootTargets
): void => {
  const skillChests: SkillChestLootSnapshot[] = []
  for (const loot of saved) {
    if (loot.type === "xp") {
      xpSystem.spawnGem(loot.x, loot.y, loot.value)
    } else if (loot.type === "gear" && loot.item) {
      gearDrops.spawnDropFromSave(loot.x, loot.y, loot.item, {
        dropKind: loot.dropKind,
        dropIndex: loot.dropIndex,
        stageTimeMs: loot.stageTimeMs,
      })
    } else if (loot.type === "stone") {
      // A stone drop has no item; the material tells which of the two kinds it was.
      gearDrops.spawnStoneDropFromSave(loot.x, loot.y, {
        dropKind: loot.material === "purityStone" ? "purity" : "stone",
        dropIndex: loot.dropIndex,
        stageTimeMs: loot.stageTimeMs,
      })
    } else if (loot.type === "scroll") {
      // A scroll drop has no item and no saved rank: it is recomputed from the index at spawn.
      gearDrops.spawnScrollDropFromSave(loot.x, loot.y, {
        dropKind: "scroll",
        dropIndex: loot.dropIndex,
        stageTimeMs: loot.stageTimeMs,
      })
    } else if (loot.type === "spilledMaterial") {
      // A chest's stone or scroll: shown again on the ground (pulled when the hero is in range),
      // granting nothing (the chest report already did).
      gearDrops.spawnSpilledMaterialFromSave(loot.x, loot.y, loot.material, {
        dropKind: "chestSpill",
        dropIndex: loot.chestIndex,
        stageTimeMs: loot.stageTimeMs,
      })
    } else if (loot.type === "chest") {
      bossDir.spawnChest(loot.x, loot.y, {
        chestIndex: loot.chestIndex,
        stageTimeMs: loot.stageTimeMs,
        chestKind: loot.chestKind,
      })
    } else if (loot.type === "skillChest") {
      skillChests.push(loot)
    }
  }
  if (skillChests.length > 0) skillChest.restore(skillChests)
}
