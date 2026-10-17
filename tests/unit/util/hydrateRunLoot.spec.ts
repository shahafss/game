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
  gearDrops: { spawnDropFromSave: vi.fn() },
  bossDir: { spawnChest: vi.fn() },
})

describe("hydrateRunLoot", () => {
  it("re-spawns xp gems, gear drops and chests through their systems", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "xp", x: 1, y: 2, value: 7 },
      { type: "gear", x: 3, y: 4, item, dropKind: "elite", dropIndex: 7, wave: 12 },
      { type: "chest", x: 5, y: 6, chestIndex: 2, wave: 10 },
    ]

    hydrateRunLoot(saved, targets)

    expect(targets.xpSystem.spawnGem).toHaveBeenCalledWith(1, 2, 7)
    expect(targets.gearDrops.spawnDropFromSave).toHaveBeenCalledWith(3, 4, item, {
      dropKind: "elite",
      dropIndex: 7,
      wave: 12,
    })
    expect(targets.bossDir.spawnChest).toHaveBeenCalledWith(5, 6, { chestIndex: 2, wave: 10 })
  })

  it("passes a chest spill's identity through, so it can be pulled without a claim", () => {
    const targets = makeTargets()
    const saved: LootSnapshot[] = [
      { type: "gear", x: 1, y: 1, item, dropKind: "chestSpill", dropIndex: 3, wave: 10 },
    ]

    hydrateRunLoot(saved, targets)

    expect(targets.gearDrops.spawnDropFromSave).toHaveBeenCalledWith(1, 1, item, {
      dropKind: "chestSpill",
      dropIndex: 3,
      wave: 10,
    })
  })

  it("skips a gear entry without an item", () => {
    const targets = makeTargets()
    const saved = [{ type: "gear", x: 3, y: 4, dropKind: "gear", dropIndex: 0, wave: 1 }] as unknown as LootSnapshot[]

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
