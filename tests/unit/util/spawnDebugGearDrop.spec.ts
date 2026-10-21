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
  spawnNextStoneDropAt: vi.fn(),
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

// Feature 011 T017: the DEV hook also spawns the run's next stone or Purity drop.
describe("spawnDebugGearDrop stone kinds", () => {
  it.each(["stone", "purity"] as const)("spawns the next %s drop of the run", (kind) => {
    const gearDrops = buildGearDrops()

    spawnDebugGearDrop(gearDrops, 10, 20, 4, undefined, kind)

    expect(gearDrops.spawnNextStoneDropAt).toHaveBeenCalledWith(10, 20, kind, 4)
    expect(gearDrops.spawnNextRegularDropAt).not.toHaveBeenCalled()
    expect(gearDrops.spawnDebugItemAt).not.toHaveBeenCalled()
  })

  it("keeps spawning gear when the kind is gear or missing", () => {
    const gearDrops = buildGearDrops()

    spawnDebugGearDrop(gearDrops, 1, 2, 3, undefined, "gear")

    expect(gearDrops.spawnNextRegularDropAt).toHaveBeenCalledWith(1, 2, 3)
    expect(gearDrops.spawnNextStoneDropAt).not.toHaveBeenCalled()
  })
})
