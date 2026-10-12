// Every installGameplaySync() in this file MUST be disposed in afterEach: tests/setup.ts's
// phaserBridge.clear() removes the bridge handlers but not the module's install state, so a
// missing dispose makes the next test's install a silent no-op.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import {
  applySurrender,
  computePassivePointsReward,
  installGameplaySync,
  useRunResult,
} from "@/composables/useGameplaySync"
import { nextTick } from "vue"
import {
  addHeroXp,
  addItem,
  equipItem,
  recordHighestWave,
  resetProgress,
  setActiveRun,
  setSelectedHero,
  useGameState,
} from "@/composables/useGameState"
import { Preferences } from "@capacitor/preferences"
import { phaserBridge } from "@/game/PhaserBridge"
import { STAGES } from "@/data/stages.config"
import { toItemId, toStageId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MidRunSnapshot } from "@/types/save"
import type { BridgeEventMap } from "@/types/events"

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const makeItem = (id: string): Item => ({
  id: toItemId(id),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 10 },
  investedDiamonds: 0,
  weaponType: "sword",
})

const makeSnapshot = (): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 12000,
  heroPosition: { x: 5, y: 7 },
  currentHp: 80,
  currentXp: 3,
  currentLevel: 2,
  collectedGold: 15,
  activeUpgrades: [],
  currentWave: 2,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
})

type RunEndedPayload = BridgeEventMap["run:ended"]

const makeRunEnded = (overrides: Partial<RunEndedPayload> = {}): RunEndedPayload => ({
  survivedWaves: 3,
  victory: false,
  stageId: null,
  killGold: 0,
  rewards: { currency: {}, items: [], xp: 0 },
  ...overrides,
})

const currentSeq = (): number => useRunResult().lastRunResult.value?.seq ?? 0

const selectedHeroXp = (): number => {
  const game = useGameState()
  return game.state.heroProgression[game.state.selectedHeroId]?.xp ?? 0
}

// ─── Setup ────────────────────────────────────────────────────────────────────

let dispose: () => void = () => {}

beforeEach(async () => {
  await resetProgress()
  dispose = installGameplaySync()
})

afterEach(() => {
  dispose()
  // Drop timers left pending by a fake-timer test and restore real timers.
  vi.clearAllTimers()
  vi.useRealTimers()
})

// ─── Loot and heartbeat ───────────────────────────────────────────────────────

describe("installGameplaySync: loot and heartbeat", () => {
  it("grants loot and stores the event's snapshot synchronously on run:loot-collected", () => {
    const game = useGameState()
    const item = makeItem("loot-1")
    const seededSnapshot = makeSnapshot()
    const eventSnapshot: MidRunSnapshot = { ...makeSnapshot(), elapsedTime: 99000, currentWave: 5 }
    setActiveRun(seededSnapshot)

    phaserBridge.emit("run:loot-collected", {
      items: [item],
      gold: 30,
      diamonds: 2,
      snapshot: eventSnapshot,
    })

    expect(game.state.inventory.map((owned) => owned.id)).toContain(item.id)
    expect(game.state.gold).toBe(30)
    expect(game.state.diamonds).toBe(2)
    expect(game.state.activeRun).toEqual(eventSnapshot)
    expect(game.state.activeRun).not.toEqual(seededSnapshot)
  })

  it("saves the grant and the run snapshot in one write (contract I1)", async () => {
    const game = useGameState()
    const item = makeItem("loot-atomic")
    await game.awaitHydration()
    await game.flushSave()
    vi.useFakeTimers()
    vi.mocked(Preferences.set).mockClear()
    setActiveRun(makeSnapshot())
    const eventSnapshot: MidRunSnapshot = { ...makeSnapshot(), elapsedTime: 77000 }

    phaserBridge.emit("run:loot-collected", {
      items: [item],
      gold: 30,
      diamonds: 2,
      snapshot: eventSnapshot,
    })
    await vi.advanceTimersByTimeAsync(300)

    expect(vi.mocked(Preferences.set)).toHaveBeenCalledTimes(1)
    const { value } = vi.mocked(Preferences.set).mock.calls[0][0]
    const stored = JSON.parse(value) as { inventory: Item[]; activeRun: MidRunSnapshot | null }
    expect(stored.inventory.map((owned) => owned.id)).toContain(item.id)
    expect(stored.activeRun?.elapsedTime).toBe(77000)
  })

  it("grants late loot but does not resurrect a finished run", () => {
    const game = useGameState()
    const item = makeItem("loot-late")
    phaserBridge.emit("run:heartbeat", { snapshot: makeSnapshot() })
    phaserBridge.emit("run:ended", makeRunEnded())
    expect(game.state.activeRun).toBeNull()

    phaserBridge.emit("run:loot-collected", {
      items: [item],
      gold: 10,
      diamonds: 0,
      snapshot: makeSnapshot(),
    })

    expect(game.state.inventory.map((owned) => owned.id)).toContain(item.id)
    expect(game.state.activeRun).toBeNull()
  })

  it("stores the heartbeat snapshot as the active run", () => {
    const snapshot = makeSnapshot()

    phaserBridge.emit("run:heartbeat", { snapshot })

    expect(useGameState().state.activeRun).toEqual(snapshot)
  })
})

// ─── Run end ──────────────────────────────────────────────────────────────────

describe("installGameplaySync: run:ended", () => {
  it("applies the outcome once and publishes the result", () => {
    const game = useGameState()
    const item = makeItem("reward-1")
    const seqBefore = currentSeq()
    const xpBefore = selectedHeroXp()
    phaserBridge.emit("run:heartbeat", { snapshot: makeSnapshot() })

    phaserBridge.emit(
      "run:ended",
      makeRunEnded({
        survivedWaves: 4,
        killGold: 40,
        rewards: { currency: { gold: 100, diamonds: 3 }, items: [item], xp: 200 },
      })
    )

    expect(game.state.activeRun).toBeNull()
    expect(game.state.gold).toBe(40)
    expect(game.state.diamonds).toBe(0)
    expect(game.state.inventory).toHaveLength(0)
    expect(game.state.highestWave).toBe(4)
    expect(selectedHeroXp()).toBe(xpBefore + 200)
    expect(game.state.passivePoints).toBe(
      computePassivePointsReward(4, game.state.selectedDifficulty)
    )
    expect(game.state.passivePoints).toBe(1)

    const result = useRunResult().lastRunResult.value
    expect(result?.seq).toBe(seqBefore + 1)
    expect(result?.survivedWaves).toBe(4)
    expect(result?.victory).toBe(false)
    expect(result?.gold).toBe(100)
    expect(result?.diamonds).toBe(3)
    expect(result?.items).toEqual([item])
    expect(result?.passivePointsEarned).toBe(1)
    expect(result?.levelUpTo).toBeNull()
    expect(result?.newlyUnlockedStageNames).toEqual([])
  })

  it("leaves gold unchanged when killGold is 0", () => {
    phaserBridge.emit(
      "run:ended",
      makeRunEnded({ killGold: 0, rewards: { currency: { gold: 100 }, items: [], xp: 0 } })
    )

    expect(useGameState().state.gold).toBe(0)
  })

  it("keeps the highest wave record when the run was shorter", () => {
    const game = useGameState()
    phaserBridge.emit("run:ended", makeRunEnded({ survivedWaves: 8 }))

    phaserBridge.emit("run:ended", makeRunEnded({ survivedWaves: 3 }))

    expect(game.state.highestWave).toBe(8)
  })

  it.each([
    { startingXp: 1900, awardedXp: 200, expected: 3 },
    { startingXp: 0, awardedXp: 2500, expected: 3 },
    { startingXp: 100, awardedXp: 50, expected: null },
    { startingXp: 49500, awardedXp: 600, expected: null },
  ])(
    "reports levelUpTo $expected for $startingXp XP plus $awardedXp",
    ({ startingXp, awardedXp, expected }) => {
      addHeroXp(useGameState().state.selectedHeroId, startingXp)

      phaserBridge.emit(
        "run:ended",
        makeRunEnded({ rewards: { currency: {}, items: [], xp: awardedXp } })
      )

      expect(useRunResult().lastRunResult.value?.levelUpTo).toBe(expected)
    }
  )

  it("unlocks the next stage on victory and lists its name", () => {
    const game = useGameState()
    const firstStage = STAGES[0]
    const secondStage = STAGES[1]

    phaserBridge.emit(
      "run:ended",
      makeRunEnded({ survivedWaves: 3, victory: true, stageId: firstStage.id })
    )

    expect(game.state.unlockedStages).toContain(secondStage.id)
    const result = useRunResult().lastRunResult.value
    expect(result?.victory).toBe(true)
    expect(result?.newlyUnlockedStageNames).toContain(secondStage.name)
  })

  it("does not unlock the next stage on defeat even with a stage id", () => {
    const game = useGameState()
    const firstStage = STAGES[0]
    const secondStage = STAGES[1]

    phaserBridge.emit(
      "run:ended",
      makeRunEnded({ survivedWaves: 3, victory: false, stageId: firstStage.id })
    )

    expect(game.state.unlockedStages).not.toContain(secondStage.id)
    expect(useRunResult().lastRunResult.value?.newlyUnlockedStageNames).toEqual([])
  })

  it("applies each run exactly once and registers only one install", () => {
    const xpBefore = selectedHeroXp()
    const seqBefore = currentSeq()
    const secondDispose = installGameplaySync()
    const payload = makeRunEnded({ rewards: { currency: {}, items: [], xp: 50 } })

    expect(secondDispose).toBe(dispose)

    phaserBridge.emit("run:ended", payload)

    expect(selectedHeroXp()).toBe(xpBefore + 50)
    expect(currentSeq()).toBe(seqBefore + 1)

    phaserBridge.emit("run:ended", payload)

    expect(selectedHeroXp()).toBe(xpBefore + 100)
    expect(currentSeq()).toBe(seqBefore + 2)
    secondDispose()
  })

  it("counts loot gold and kill gold together when they arrive in the same frame", () => {
    setActiveRun(makeSnapshot())
    phaserBridge.emit("run:loot-collected", {
      items: [],
      gold: 50,
      diamonds: 0,
      snapshot: makeSnapshot(),
    })

    phaserBridge.emit(
      "run:ended",
      makeRunEnded({ killGold: 10, rewards: { currency: { gold: 60 }, items: [], xp: 0 } })
    )

    expect(useGameState().state.gold).toBe(60)
  })
})

// ─── Dispose ──────────────────────────────────────────────────────────────────

describe("installGameplaySync: dispose", () => {
  it("stops reacting to bridge events after dispose", () => {
    const game = useGameState()
    const seqBefore = currentSeq()

    dispose()
    phaserBridge.emit("run:loot-collected", {
      items: [makeItem("late")],
      gold: 30,
      diamonds: 2,
      snapshot: makeSnapshot(),
    })
    phaserBridge.emit("run:heartbeat", { snapshot: makeSnapshot() })
    phaserBridge.emit(
      "run:ended",
      makeRunEnded({ killGold: 40, rewards: { currency: {}, items: [], xp: 200 } })
    )

    expect(game.state.gold).toBe(0)
    expect(game.state.diamonds).toBe(0)
    expect(game.state.inventory).toHaveLength(0)
    expect(game.state.activeRun).toBeNull()
    expect(selectedHeroXp()).toBe(0)
    expect(currentSeq()).toBe(seqBefore)
  })

  it("ignores a stale disposer from an earlier install", () => {
    const staleDispose = dispose
    dispose()
    dispose = installGameplaySync()
    const xpBefore = selectedHeroXp()

    staleDispose()
    phaserBridge.emit("run:ended", makeRunEnded({ rewards: { currency: {}, items: [], xp: 50 } }))

    expect(selectedHeroXp()).toBe(xpBefore + 50)
  })
})

// ─── Surrender from the resume dialog ─────────────────────────────────────────

describe("applySurrender", () => {
  const arrangeStoredRun = (): MidRunSnapshot => {
    const snapshot: MidRunSnapshot = { ...makeSnapshot(), currentWave: 3, collectedGold: 100 }
    recordHighestWave(7)
    setActiveRun(snapshot)
    return snapshot
  }

  it("collects the gold and wave XP and clears the run, nothing else", () => {
    const game = useGameState()
    const snapshot = arrangeStoredRun()
    const goldBefore = game.state.gold
    const xpBefore = selectedHeroXp()
    const passivePointsBefore = game.state.passivePoints
    const resultBefore = useRunResult().lastRunResult.value

    applySurrender(snapshot)

    expect(game.state.gold).toBe(goldBefore + 100)
    expect(selectedHeroXp()).toBe(xpBefore + 150)
    expect(game.state.activeRun).toBeNull()
    expect(game.state.highestWave).toBe(7)
    expect(game.state.passivePoints).toBe(passivePointsBefore)
    expect(useRunResult().lastRunResult.value).toBe(resultBefore)
  })

  it("works when the sync is not installed", () => {
    dispose()
    const game = useGameState()
    const snapshot = arrangeStoredRun()
    const goldBefore = game.state.gold
    const xpBefore = selectedHeroXp()

    applySurrender(snapshot)

    expect(game.state.gold).toBe(goldBefore + 100)
    expect(selectedHeroXp()).toBe(xpBefore + 150)
    expect(game.state.activeRun).toBeNull()
  })
})

// ─── Loadout push ─────────────────────────────────────────────────────────────

describe("installGameplaySync: loadout push", () => {
  const expectedLoadout = (): BridgeEventMap["cmd:sync-loadout"] => {
    const snapshot = useGameState().snapshot()
    return {
      heroId: snapshot.selectedHeroId,
      stats: snapshot.stats,
      inventory: snapshot.inventory,
      equipped: snapshot.equipped,
    }
  }

  /** Re-installs the sync with a loadout spy registered first, so the install push is seen. */
  const installWithSpy = () => {
    dispose()
    const loadoutSpy = vi.fn()
    phaserBridge.on("cmd:sync-loadout", loadoutSpy)
    dispose = installGameplaySync()
    return loadoutSpy
  }

  it("pushes the current loadout synchronously during install", () => {
    const loadoutSpy = installWithSpy()

    expect(loadoutSpy).toHaveBeenCalledTimes(1)
    expect(loadoutSpy).toHaveBeenLastCalledWith(expectedLoadout())
  })

  it("pushes the new equipped map after gear is equipped", async () => {
    const loadoutSpy = installWithSpy()
    const weapon = makeItem("gear-1")
    addItem(weapon)
    equipItem(weapon.id)

    await nextTick()

    const lastLoadout = loadoutSpy.mock.lastCall?.[0] as BridgeEventMap["cmd:sync-loadout"]
    expect(lastLoadout.equipped.weapon).toBe(weapon.id)
    expect(lastLoadout).toEqual(expectedLoadout())
  })

  it("pushes the new hero id and stats after the hero changes", async () => {
    const warriorStats = useGameState().snapshot().stats
    const loadoutSpy = installWithSpy()

    setSelectedHero("mage")
    await nextTick()

    const lastLoadout = loadoutSpy.mock.lastCall?.[0] as BridgeEventMap["cmd:sync-loadout"]
    expect(lastLoadout.heroId).toBe("mage")
    expect(lastLoadout.stats).not.toEqual(warriorStats)
    expect(lastLoadout).toEqual(expectedLoadout())
  })

  it("keeps the bridge cache equal to the last pushed loadout", async () => {
    installWithSpy()
    setSelectedHero("mage")

    await nextTick()

    expect(phaserBridge.getLoadout()).toEqual(expectedLoadout())
  })

  it("stops pushing after dispose", async () => {
    const loadoutSpy = installWithSpy()
    const callsBefore = loadoutSpy.mock.calls.length

    dispose()
    setSelectedHero("mage")
    await nextTick()

    expect(loadoutSpy.mock.calls.length).toBe(callsBefore)
  })
})
