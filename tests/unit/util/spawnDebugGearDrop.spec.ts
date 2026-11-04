import { describe, expect, it, vi } from "vitest"
import { spawnDebugGearDrop } from "@/game/util/spawnDebugGearDrop"
import { toItemId } from "@/types/ids"
import type { BridgeEventMap } from "@/types/events"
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
  spawnNextScrollDropAt: vi.fn(),
  spawnDisplayMaterialAt: vi.fn(),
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

// Feature 012 T016 (plan review W1): the DEV hook also spawns the run's next scroll drop, so the
// pickup uses the next scroll index and sends a real claim.
describe("spawnDebugGearDrop scroll kind", () => {
  it("spawns the next scroll drop of the run", () => {
    const gearDrops = buildGearDrops()

    spawnDebugGearDrop(gearDrops, 10, 20, 4, undefined, "scroll")

    expect(gearDrops.spawnNextScrollDropAt).toHaveBeenCalledWith(10, 20, 4)
    expect(gearDrops.spawnNextStoneDropAt).not.toHaveBeenCalled()
    expect(gearDrops.spawnNextRegularDropAt).not.toHaveBeenCalled()
    expect(gearDrops.spawnDebugItemAt).not.toHaveBeenCalled()
  })

  it("is accepted by the cmd:debug-spawn-loot payload type", () => {
    const payload: BridgeEventMap["cmd:debug-spawn-loot"] = { kind: "scroll", dx: 1, dy: 2 }
    expect(payload.kind).toBe("scroll")
  })
})

// Feature 025 T029: the showcase's stones and scrolls are display-only drops (no claim, no counter).
describe("spawnDebugGearDrop material kind", () => {
  it("spawns a display-only drop of the given material and nothing else", () => {
    const gearDrops = buildGearDrops()

    spawnDebugGearDrop(gearDrops, 10, 20, 4, undefined, "material", "scroll_high")

    expect(gearDrops.spawnDisplayMaterialAt).toHaveBeenCalledWith(10, 20, "scroll_high", 4)
    expect(gearDrops.spawnNextScrollDropAt).not.toHaveBeenCalled()
    expect(gearDrops.spawnNextStoneDropAt).not.toHaveBeenCalled()
    expect(gearDrops.spawnNextRegularDropAt).not.toHaveBeenCalled()
    expect(gearDrops.spawnDebugItemAt).not.toHaveBeenCalled()
  })

  it("spawns nothing for the material kind without a material", () => {
    const gearDrops = buildGearDrops()

    spawnDebugGearDrop(gearDrops, 10, 20, 4, undefined, "material")

    expect(gearDrops.spawnDisplayMaterialAt).not.toHaveBeenCalled()
  })
})
