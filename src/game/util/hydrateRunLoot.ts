import type {
  ChestIdentity,
  ChestPieceLootSnapshot,
  GearDropIdentity,
  HealLootSnapshot,
  LootSnapshot,
  SkillChestLootSnapshot,
} from "@/types/save"
import type { Item } from "@/types/item"
import type { MaterialId } from "@/types/material"
import { chestPieces, rollChestByIdentity } from "@/data/loot.rules"
import { chestPieceContent } from "@/game/util/chestPieceContent"
import type { ChestPieceContent } from "@/game/util/chestPieceContent"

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
    /** Feature 037: an unpicked chest piece comes back grounded, with its rebuilt content. */
    spawnChestPieceFromSave(
      x: number,
      y: number,
      content: ChestPieceContent,
      identity: GearDropIdentity
    ): void
  }
  bossDir: { spawnChest(x: number, y: number, identity: ChestIdentity): void }
  /** Feature 028: the ground skill chests come back through their own system. */
  skillChest: { restore(chests: ReadonlyArray<SkillChestLootSnapshot>): void }
  /** Feature 043: the healing pickups come back through their own system. */
  healPickups: { restore(pickups: ReadonlyArray<HealLootSnapshot>): void }
}

/**
 * What a saved chest piece's content is rebuilt from (feature 037, research R7): the run's seed,
 * material factor and stage (the chest roll's inputs) and the hero's gold bonus, so a restored
 * gold pile shows the same amount as the one the chest spilled.
 */
export interface RunLootInputs {
  runSeed: string
  materialFactor: number
  stageNumber: number
  goldBonus: number
}

const isNonNegativeInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0

/**
 * The content of a saved chest piece: its chest re-rolled with the shared rule and the piece at its
 * position; null for an entry that cannot be placed (an old or broken save, data may be wiped).
 */
const savedPieceContent = (
  loot: ChestPieceLootSnapshot,
  inputs: RunLootInputs
): ChestPieceContent | null => {
  if (loot.chestKind !== "boss" && loot.chestKind !== "mini") return null
  if (!isNonNegativeInteger(loot.chestIndex) || !isNonNegativeInteger(loot.piece)) return null
  if (!Number.isFinite(loot.stageTimeMs) || loot.stageTimeMs < 0) return null
  const pieces = chestPieces(
    rollChestByIdentity(
      inputs.runSeed,
      loot.chestKind === "boss" ? "chest" : "miniChest",
      loot.chestIndex,
      loot.stageTimeMs,
      inputs.materialFactor,
      inputs.stageNumber
    )
  )
  const piece = pieces[loot.piece]
  return piece === undefined ? null : chestPieceContent(piece, inputs.goldBonus)
}

/**
 * Restores XP gems, uncollected gear, stone and scroll drops, chest pieces and unopened chests from
 * a saved loot array. XP gems are re-spawned through XpSystem so they immediately home toward the
 * player as normal. Gear drops use the full saved Item so stats and id are identical. Drops and
 * chests keep their saved identity (kind, index, stage time), so a restored pickup or opening
 * claims the same loot. A chest piece is rebuilt from its chest's identity (feature 037) and comes
 * back grounded; a picked piece was never saved, so nothing is counted twice. Chests are re-spawned
 * closed, without the boss-death pop-in tween. Entries that cannot be placed are skipped.
 */
export const hydrateRunLoot = (
  saved: ReadonlyArray<LootSnapshot>,
  { xpSystem, gearDrops, bossDir, skillChest, healPickups }: RunLootTargets,
  inputs: RunLootInputs
): void => {
  const skillChests: SkillChestLootSnapshot[] = []
  const healEntries: HealLootSnapshot[] = []
  for (const loot of saved) {
    if (loot.type === "xp") {
      xpSystem.spawnGem(loot.x, loot.y, loot.value)
    } else if (loot.type === "gear" && loot.item) {
      // Only item drops are saved as gear (feature 037: an old save's visual-only chest spill is
      // skipped).
      if (loot.dropKind !== "gear" && loot.dropKind !== "debug") continue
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
      // A DEV showcase stone or scroll: shown again on the ground, granting nothing.
      gearDrops.spawnSpilledMaterialFromSave(loot.x, loot.y, loot.material, {
        dropKind: "display",
        dropIndex: loot.chestIndex,
        stageTimeMs: loot.stageTimeMs,
      })
    } else if (loot.type === "chestPiece") {
      const content = savedPieceContent(loot, inputs)
      if (content === null) continue
      gearDrops.spawnChestPieceFromSave(loot.x, loot.y, content, {
        dropKind: "chestPiece",
        dropIndex: loot.chestIndex,
        chestKind: loot.chestKind,
        piece: loot.piece,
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
    } else if (loot.type === "heal") {
      healEntries.push(loot)
    }
  }
  if (skillChests.length > 0) skillChest.restore(skillChests)
  // The system skips an entry with an unknown kind or a bad position (feature 043).
  if (healEntries.length > 0) healPickups.restore(healEntries)
}
