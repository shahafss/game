import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { VictoryCollector } from "@/game/systems/VictoryCollector"
import { KillCoinSystem } from "@/game/systems/KillCoinSystem"
import { VICTORY_COLLECT_MAX_MS } from "@/data/loot.config"
import { addKillGold, createKillCoinPurse, takePurse } from "@/data/killCoins.rules"
import { createSceneStub } from "../../helpers/phaserStub"

const FRAME_MS = 16

/** Alive chests, ground drops and (feature 037 Revision 2) kill coin piles. */
interface CollectCounts {
  chests: number
  drops: number
  coins?: number
}

const createCollector = (counts: CollectCounts) => {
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
  // Feature 037 Revision 2 (research R14; FR-025): the kill coin piles and the unpiled kill gold.
  const killCoins = {
    startVictoryPull: vi.fn(record("startVictoryPull:coins")),
    countAlive: vi.fn(() => counts.coins ?? 0),
    creditAllNow: vi.fn(() => {
      callOrder.push("creditAllNow")
      counts.coins = 0
    }),
  }
  const creditPurse = vi.fn(record("creditPurse"))
  const onDone = vi.fn(record("onDone"))
  const collector = new VictoryCollector({
    xpSystem,
    bossDir,
    gearDrops,
    killCoins,
    creditPurse,
    onDone,
  })
  return { collector, xpSystem, bossDir, gearDrops, killCoins, creditPurse, onDone, callOrder }
}

describe("VictoryCollector begin", () => {
  it("is not collecting until begin() is called", () => {
    const { collector } = createCollector({ chests: 1, drops: 1 })

    expect(collector.isCollecting).toBe(false)

    collector.begin()

    expect(collector.isCollecting).toBe(true)
  })

  it("clears XP gems, opens every chest and starts the victory pull once each", () => {
    const { collector, xpSystem, bossDir, gearDrops, killCoins } = createCollector({
      chests: 1,
      drops: 1,
    })

    collector.begin()
    collector.begin()

    expect(xpSystem.releaseAll).toHaveBeenCalledTimes(1)
    expect(bossDir.openAllChests).toHaveBeenCalledTimes(1)
    expect(gearDrops.startVictoryPull).toHaveBeenCalledTimes(1)
    // Feature 037 Revision 2: the kill coin piles fly to the hero at once (no rest).
    expect(killCoins.startVictoryPull).toHaveBeenCalledTimes(1)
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
    // Feature 037 Revision 2 (FR-025): the kill coins and the purse are counted before onDone.
    expect(callOrder.slice(-4)).toEqual(["collectAllNow", "creditAllNow", "creditPurse", "onDone"])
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
    // Feature 037 Revision 2 (FR-025): the kill coins and the purse are counted before onDone.
    expect(callOrder.slice(-5)).toEqual([
      "completeOpeningNow",
      "collectAllNow",
      "creditAllNow",
      "creditPurse",
      "onDone",
    ])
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

// Feature 037 Revision 2 T020 (research R14; FR-025; plan review C1): the victory counts every kill
// coin pile and the unpiled kill gold exactly once, on the early finish and at the time cap alike.
describe("VictoryCollector kill coins and purse (feature 037 Revision 2)", () => {
  it("does not finish early while a kill coin pile is alive", () => {
    const counts = { chests: 0, drops: 0, coins: 2 }
    const { collector, onDone } = createCollector(counts)
    collector.begin()

    collector.update(FRAME_MS)
    expect(onDone).not.toHaveBeenCalled()

    counts.coins = 0
    collector.update(FRAME_MS)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it("credits the coins and the purse exactly once on the early finish, before onDone", () => {
    const counts = { chests: 0, drops: 1, coins: 1 }
    const { collector, killCoins, creditPurse, onDone, callOrder } = createCollector(counts)
    collector.begin()
    collector.update(FRAME_MS)

    counts.drops = 0
    counts.coins = 0
    collector.update(FRAME_MS)
    collector.update(FRAME_MS)

    expect(killCoins.creditAllNow).toHaveBeenCalledTimes(1)
    expect(creditPurse).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(callOrder.slice(-3)).toEqual(["creditAllNow", "creditPurse", "onDone"])
  })

  it("credits the coins and the purse exactly once at the time cap", () => {
    const { collector, killCoins, creditPurse, onDone } = createCollector({
      chests: 0,
      drops: 0,
      coins: 3,
    })
    collector.begin()

    collector.update(VICTORY_COLLECT_MAX_MS)
    collector.update(FRAME_MS)
    collector.update(VICTORY_COLLECT_MAX_MS)

    expect(killCoins.creditAllNow).toHaveBeenCalledTimes(1)
    expect(creditPurse).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it("credits the purse and the coins once with no chest and no drop (the debug victory)", () => {
    const { collector, killCoins, creditPurse, onDone } = createCollector({ chests: 0, drops: 0 })
    collector.begin()

    collector.update(FRAME_MS)
    collector.update(FRAME_MS)

    expect(killCoins.creditAllNow).toHaveBeenCalledTimes(1)
    expect(creditPurse).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it("with a real coin system: counts every pile and the purse once, a late pile skips the rest", () => {
    const hero = { container: { x: 0, y: 0 } }
    let runGold = 0
    const scene = createSceneStub()
    const killCoins = new KillCoinSystem(scene as unknown as Phaser.Scene, hero, (amount) => {
      runGold += amount
    })
    const purse = createKillCoinPurse()
    addKillGold(purse, 9, false)
    // The final boss's pile drops at its death, resting, just before the collection starts.
    killCoins.spawn(200, 0, 80)
    const onDone = vi.fn()
    const collector = new VictoryCollector({
      xpSystem: { releaseAll: vi.fn() },
      bossDir: { openAllChests: vi.fn(), countAliveChests: () => 0, completeOpeningNow: vi.fn() },
      gearDrops: { startVictoryPull: vi.fn(), countAlive: () => 0, collectAllNow: vi.fn() },
      killCoins,
      creditPurse: () => {
        runGold += takePurse(purse)
      },
      onDone,
    })

    collector.begin()
    killCoins.spawn(0, 150, 20)
    // One frame moves both piles at once: neither rests after the start.
    killCoins.update(FRAME_MS)
    collector.update(FRAME_MS)
    expect(onDone).not.toHaveBeenCalled()
    expect(killCoins.countAlive()).toBe(2)
    const piles = scene.add.sprite.mock.results
      .map((result) => result.value as { x: number; y: number; visible: boolean })
      .filter((sprite) => sprite.visible)
    expect(piles[0].x).toBeLessThan(200)
    expect(piles[1].y).toBeLessThan(150)
    for (let frame = 0; frame < 120 && onDone.mock.calls.length === 0; frame++) {
      killCoins.update(FRAME_MS)
      collector.update(FRAME_MS)
    }

    expect(onDone).toHaveBeenCalledTimes(1)
    expect(runGold).toBe(80 + 20 + 9)
  })
})
