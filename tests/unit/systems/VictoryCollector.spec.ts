import { describe, expect, it, vi } from "vitest"
import { VictoryCollector } from "@/game/systems/VictoryCollector"
import { VICTORY_COLLECT_MAX_MS } from "@/data/loot.config"

const FRAME_MS = 16

const createCollector = (counts: { chests: number; drops: number }) => {
  const callOrder: string[] = []
  const record = (name: string) => () => {
    callOrder.push(name)
  }
  const xpSystem = { releaseAll: vi.fn(record("releaseAll")) }
  const bossDir = {
    openAllChests: vi.fn(record("openAllChests")),
    countAliveChests: vi.fn(() => counts.chests),
    completeOpeningNow: vi.fn(() => {
      callOrder.push("completeOpeningNow")
      counts.chests = 0
    }),
  }
  const gearDrops = {
    startVictoryPull: vi.fn(record("startVictoryPull")),
    countAlive: vi.fn(() => counts.drops),
    collectAllNow: vi.fn(() => {
      callOrder.push("collectAllNow")
      counts.drops = 0
    }),
  }
  const onDone = vi.fn(record("onDone"))
  const collector = new VictoryCollector({ xpSystem, bossDir, gearDrops, onDone })
  return { collector, xpSystem, bossDir, gearDrops, onDone, callOrder }
}

describe("VictoryCollector begin", () => {
  it("is not collecting until begin() is called", () => {
    const { collector } = createCollector({ chests: 1, drops: 1 })

    expect(collector.isCollecting).toBe(false)

    collector.begin()

    expect(collector.isCollecting).toBe(true)
  })

  it("clears XP gems, opens every chest and starts the victory pull once each", () => {
    const { collector, xpSystem, bossDir, gearDrops } = createCollector({ chests: 1, drops: 1 })

    collector.begin()
    collector.begin()

    expect(xpSystem.releaseAll).toHaveBeenCalledTimes(1)
    expect(bossDir.openAllChests).toHaveBeenCalledTimes(1)
    expect(gearDrops.startVictoryPull).toHaveBeenCalledTimes(1)
  })

  it("does nothing on update before begin()", () => {
    const { collector, onDone, gearDrops } = createCollector({ chests: 0, drops: 0 })

    collector.update(VICTORY_COLLECT_MAX_MS * 2)

    expect(onDone).not.toHaveBeenCalled()
    expect(gearDrops.collectAllNow).not.toHaveBeenCalled()
  })
})

describe("VictoryCollector completion", () => {
  it("waits while drops remain, then finishes exactly once when nothing is left", () => {
    const counts = { chests: 0, drops: 2 }
    const { collector, onDone } = createCollector(counts)
    collector.begin()

    collector.update(FRAME_MS)
    expect(onDone).not.toHaveBeenCalled()

    counts.drops = 0
    collector.update(FRAME_MS)
    collector.update(FRAME_MS)

    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it("keeps waiting while a chest is still opening even with no drops", () => {
    const counts = { chests: 1, drops: 0 }
    const { collector, onDone } = createCollector(counts)
    collector.begin()

    collector.update(FRAME_MS)
    expect(onDone).not.toHaveBeenCalled()

    // The chest finished and its spilled drops appeared: still not done.
    counts.chests = 0
    counts.drops = 2
    collector.update(FRAME_MS)
    expect(onDone).not.toHaveBeenCalled()
  })

  it("finishes at once when there is nothing to collect", () => {
    const { collector, onDone, gearDrops } = createCollector({ chests: 0, drops: 0 })
    collector.begin()

    collector.update(FRAME_MS)

    expect(onDone).toHaveBeenCalledTimes(1)
    expect(gearDrops.collectAllNow).not.toHaveBeenCalled()
  })
})

describe("VictoryCollector time cap", () => {
  it("force-credits remaining drops once at the cap, then finishes", () => {
    const { collector, bossDir, gearDrops, onDone, callOrder } = createCollector({
      chests: 0,
      drops: 3,
    })
    collector.begin()

    collector.update(VICTORY_COLLECT_MAX_MS - 1)
    expect(gearDrops.collectAllNow).not.toHaveBeenCalled()

    collector.update(1)
    collector.update(FRAME_MS)

    expect(gearDrops.collectAllNow).toHaveBeenCalledTimes(1)
    expect(bossDir.completeOpeningNow).not.toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(callOrder.slice(-2)).toEqual(["collectAllNow", "onDone"])
  })

  it("finishes open chests before force-crediting drops (FR-008)", () => {
    const { collector, bossDir, gearDrops, onDone, callOrder } = createCollector({
      chests: 2,
      drops: 1,
    })
    collector.begin()

    collector.update(VICTORY_COLLECT_MAX_MS)

    expect(bossDir.completeOpeningNow).toHaveBeenCalledTimes(1)
    expect(gearDrops.collectAllNow).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(callOrder.slice(-3)).toEqual(["completeOpeningNow", "collectAllNow", "onDone"])
  })

  it("only counts time passed through update, not wall-clock time", () => {
    vi.useFakeTimers()
    try {
      const { collector, gearDrops, onDone } = createCollector({ chests: 0, drops: 1 })
      collector.begin()

      vi.setSystemTime(Date.now() + VICTORY_COLLECT_MAX_MS * 2)
      collector.update(0)

      expect(gearDrops.collectAllNow).not.toHaveBeenCalled()
      expect(onDone).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
