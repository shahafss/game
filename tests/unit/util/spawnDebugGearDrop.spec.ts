import { describe, expect, it, vi } from "vitest"
import { spawnDebugGearDrop } from "@/game/util/spawnDebugGearDrop"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"

const item: Item = {
  id: toItemId("debug-1"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 5 },
  investedDiamonds: 0,
  weaponType: "sword",
}

const buildGearDrops = () => ({
  spawnDebugItemAt: vi.fn(),
  spawnNextRegularDropAt: vi.fn(),
})

describe("spawnDebugGearDrop", () => {
  it("spawns an explicit item as a debug drop", () => {
    const gearDrops = buildGearDrops()

    spawnDebugGearDrop(gearDrops, 10, 20, 4, item)

    expect(gearDrops.spawnDebugItemAt).toHaveBeenCalledWith(10, 20, item, 4)
    expect(gearDrops.spawnNextRegularDropAt).not.toHaveBeenCalled()
  })

  it("spawns the next regular drop when no item is given", () => {
    const gearDrops = buildGearDrops()

    spawnDebugGearDrop(gearDrops, 10, 20, 4, undefined)

    expect(gearDrops.spawnNextRegularDropAt).toHaveBeenCalledWith(10, 20, 4)
    expect(gearDrops.spawnDebugItemAt).not.toHaveBeenCalled()
  })
})
