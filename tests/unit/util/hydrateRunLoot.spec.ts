import { describe, it, expect, vi } from "vitest"
import { hydrateRunLoot } from "@/game/util/hydrateRunLoot"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { LootSnapshot } from "@/types/save"

const item: Item = {
  id: toItemId("hydrated"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 5 },
  investedDiamonds: 0,
  weaponType: "sword",
}

const makeTargets = () => ({
  xpSystem: { spawnGem: vi.fn() },
  gearDrops: {
    spawnDropFromSave: vi.fn(),
    spawnStoneDropFromSave: vi.fn(),
    spawnScrollDropFromSave: vi.fn(),
  },
  bossDir: { spawnChest: vi.fn() },
})

describe("hydrateRunLoot", () => {
  it("re-spawns xp gems, gear drops and chests through their systems", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "xp", x: 1, y: 2, value: 7 },
      { type: "gear", x: 3, y: 4, item, dropKind: "gear", dropIndex: 7, stageTimeMs: 12_000 },
      { type: "chest", x: 5, y: 6, chestIndex: 2, stageTimeMs: 10_000, chestKind: "boss" },
    ]

    hydrateRunLoot(saved, targets)

    expect(targets.xpSystem.spawnGem).toHaveBeenCalledWith(1, 2, 7)
    expect(targets.gearDrops.spawnDropFromSave).toHaveBeenCalledWith(3, 4, item, {
      dropKind: "gear",
      dropIndex: 7,
      stageTimeMs: 12_000,
    })
    expect(targets.bossDir.spawnChest).toHaveBeenCalledWith(5, 6, { chestIndex: 2, stageTimeMs: 10_000, chestKind: "boss" })
  })

  it("passes a chest spill's identity through, so it can be pulled without a claim", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "gear", x: 1, y: 1, item, dropKind: "chestSpill", dropIndex: 3, stageTimeMs: 10_000 },
    ]

    hydrateRunLoot(saved, targets)

    expect(targets.gearDrops.spawnDropFromSave).toHaveBeenCalledWith(1, 1, item, {
      dropKind: "chestSpill",
      dropIndex: 3,
      stageTimeMs: 10_000,
    })
  })

  // Feature 011 T017: a saved stone drop has no item; it keeps its kind, index and stageTimeMs.
  it("re-spawns a saved stone and a saved Purity drop with their identity and no item", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "stone", material: "enhancementStone", x: 1, y: 2, dropIndex: 2, stageTimeMs: 4 },
      { type: "stone", material: "purityStone", x: 5, y: 6, dropIndex: 0, stageTimeMs: 7 },
    ]

    hydrateRunLoot(saved, targets)

    expect(targets.gearDrops.spawnStoneDropFromSave).toHaveBeenCalledTimes(2)
    expect(targets.gearDrops.spawnStoneDropFromSave).toHaveBeenNthCalledWith(1, 1, 2, {
      dropKind: "stone",
      dropIndex: 2,
      stageTimeMs: 4,
    })
    expect(targets.gearDrops.spawnStoneDropFromSave).toHaveBeenNthCalledWith(2, 5, 6, {
      dropKind: "purity",
      dropIndex: 0,
      stageTimeMs: 7,
    })
    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
  })

  // Feature 012 T016: a saved scroll drop keeps its index, so its rank (derived from the seed and
  // the index) is the same after a resume.
  it("re-spawns a saved scroll drop with its identity and no item", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [{ type: "scroll", x: 1, y: 2, dropIndex: 3, stageTimeMs: 8 }]

    hydrateRunLoot(saved, targets)

    expect(targets.gearDrops.spawnScrollDropFromSave).toHaveBeenCalledTimes(1)
    expect(targets.gearDrops.spawnScrollDropFromSave).toHaveBeenCalledWith(1, 2, {
      dropKind: "scroll",
      dropIndex: 3,
      stageTimeMs: 8,
    })
    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnStoneDropFromSave).not.toHaveBeenCalled()
  })

  it("skips a gear entry without an item", () => {
    const targets = makeTargets()
    const saved = [{ type: "gear", x: 3, y: 4, dropKind: "gear", dropIndex: 0, stageTimeMs: 1 }] as unknown as LootSnapshot[]

    hydrateRunLoot(saved, targets)

    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
  })

  it("calls nothing for an empty array", () => {
    const targets = makeTargets()

    hydrateRunLoot([], targets)

    expect(targets.xpSystem.spawnGem).not.toHaveBeenCalled()
    expect(targets.gearDrops.spawnDropFromSave).not.toHaveBeenCalled()
    expect(targets.bossDir.spawnChest).not.toHaveBeenCalled()
  })
})
