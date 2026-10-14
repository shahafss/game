import { describe, it, expect, vi } from "vitest"
import { phaserBridge } from "@/game/PhaserBridge"
import { BASE_CHARACTER_STATS } from "@/types/character"
import type { HeroLoadout } from "@/types/events"

// tests/setup.ts calls phaserBridge.clear() before every test, so each case starts with no loadout.

const makeLoadout = (heroId: string): HeroLoadout => ({
  heroId,
  stats: { ...BASE_CHARACTER_STATS },
  inventory: [],
  equipped: {},
})

describe("PhaserBridge loadout cache", () => {
  it("returns null before any cmd:sync-loadout", () => {
    expect(phaserBridge.getLoadout()).toBeNull()
  })

  it("caches the payload even when no handler is registered", () => {
    const loadoutA = makeLoadout("warrior")
    phaserBridge.emit("cmd:sync-loadout", loadoutA)
    expect(phaserBridge.getLoadout()).toBe(loadoutA)
  })

  it("replaces the cached loadout with a later one", () => {
    phaserBridge.emit("cmd:sync-loadout", makeLoadout("warrior"))
    const loadoutB = makeLoadout("mage")
    phaserBridge.emit("cmd:sync-loadout", loadoutB)
    expect(phaserBridge.getLoadout()).toBe(loadoutB)
  })

  it("still delivers the payload to registered handlers", () => {
    const handler = vi.fn()
    phaserBridge.on("cmd:sync-loadout", handler)
    const loadoutA = makeLoadout("warrior")
    phaserBridge.emit("cmd:sync-loadout", loadoutA)
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith(loadoutA)
  })

  it("keeps the cached value when the event's handlers are cleared", () => {
    const loadoutA = makeLoadout("warrior")
    phaserBridge.emit("cmd:sync-loadout", loadoutA)
    phaserBridge.clear("cmd:sync-loadout")
    expect(phaserBridge.getLoadout()).toBe(loadoutA)
  })

  it("resets the cached value on clear() without an argument", () => {
    phaserBridge.emit("cmd:sync-loadout", makeLoadout("warrior"))
    phaserBridge.clear()
    expect(phaserBridge.getLoadout()).toBeNull()
  })

  it("is not changed by other events", () => {
    const loadoutA = makeLoadout("warrior")
    phaserBridge.emit("cmd:sync-loadout", loadoutA)
    phaserBridge.emit("cmd:pause", {})
    expect(phaserBridge.getLoadout()).toBe(loadoutA)
  })
})
