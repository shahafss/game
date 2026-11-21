// Every installGameplaySync() in this file MUST be disposed in afterEach: tests/setup.ts's
// phaserBridge.clear() removes the bridge handlers but not the module's install state, so a
// missing dispose makes the next test's install a silent no-op.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { installGameplaySync } from "@/composables/useGameplaySync"
import { nextTick } from "vue"
import { mergeRunGrant, useGameState } from "@/composables/useGameState"
import { useRunSession } from "@/composables/useRunSession"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"
import { phaserBridge } from "@/game/PhaserBridge"
import { toItemId, toStageId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MidRunSnapshot } from "@/types/save"
import type { BridgeEventMap } from "@/types/events"
import { buildRunRandomFields } from "../../helpers/runRandomFixture"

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
  stageTimeMs: 432_000,
  phase: { kind: "playing" },
  bossIndex: 1,
  bossesKilled: 1,
  kills: 120,
  firedEventCount: 0,
  spawnedRegular: 300,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  ...buildRunRandomFields(),
})

type RunEndedPayload = BridgeEventMap["run:ended"]

const makeRunEnded = (overrides: Partial<RunEndedPayload> = {}): RunEndedPayload => ({
  stageTimeMs: 180_000,
  bossesKilled: 0,
  kills: 0,
  outcome: "death",
  stageId: null,
  killGold: 0,
  rewards: { currency: {}, items: [], xp: 0 },
  // feature 017: US5 death (T027): the payload carries the delay before the result screen
  deathAnimMs: 0,
  ...overrides,
})

// ─── Setup ────────────────────────────────────────────────────────────────────

let dispose: () => void = () => {}

beforeEach(() => {
  resetPlayerState()
  dispose = installGameplaySync()
})

afterEach(() => {
  dispose()
  // Drop timers left pending by a fake-timer test and restore real timers.
  vi.clearAllTimers()
  vi.useRealTimers()
})

// ─── No run writes (run writes are server-owned, feature 007 T040) ───────────

describe("installGameplaySync: no run writes", () => {
  it("handles no run:* event: grants, the active run and the result belong to useRunSync", () => {
    const game = useGameState()
    phaserBridge.emit("run:loot-collected", {
      claims: [],
      items: [makeItem("loot-1")],
      gold: 30,
      diamonds: 2,
      snapshot: makeSnapshot(),
    })
    phaserBridge.emit("run:heartbeat", { snapshot: makeSnapshot() })
    phaserBridge.emit("run:ended", makeRunEnded({ killGold: 40 }))

    expect(game.state.gold).toBe(0)
    expect(game.state.diamonds).toBe(0)
    expect(game.state.inventory).toHaveLength(0)
    expect(game.state.activeRun).toBeNull()
  })

  it("registers only one install", () => {
    const secondDispose = installGameplaySync()

    expect(secondDispose).toBe(dispose)
  })

  it("ignores a stale disposer from an earlier install", async () => {
    const staleDispose = dispose
    dispose()
    dispose = installGameplaySync()
    const loadoutSpy = vi.fn()
    phaserBridge.on("cmd:sync-loadout", loadoutSpy)

    staleDispose()
    seedPlayerState({ selectedHeroId: "mage" })
    await nextTick()

    expect(loadoutSpy).toHaveBeenCalled()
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
      effects: snapshot.effects,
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
    seedPlayerState({ inventory: [weapon], heroEquipment: { warrior: { weapon: weapon.id } } })

    await nextTick()

    const lastLoadout = loadoutSpy.mock.lastCall?.[0] as BridgeEventMap["cmd:sync-loadout"]
    expect(lastLoadout.equipped.weapon).toBe(weapon.id)
    expect(lastLoadout).toEqual(expectedLoadout())
  })

  // Feature 011 T008: this is the loadout Phaser runs on, so the effects must be in it.
  it("carries an enhanced hero's effects from the snapshot", async () => {
    const loadoutSpy = installWithSpy()
    const helm = {
      ...makeItem("fx-helm"),
      slot: "helmet" as const,
      options: [{ kind: "lifesteal" as const, value: 1.5 }],
    }
    seedPlayerState({ inventory: [helm], heroEquipment: { warrior: { helmet: helm.id } } })

    await nextTick()

    const lastLoadout = loadoutSpy.mock.lastCall?.[0] as BridgeEventMap["cmd:sync-loadout"]
    expect(lastLoadout.effects.lifesteal).toBeCloseTo(0.015, 6)
    expect(lastLoadout.effects).toEqual(useGameState().snapshot().effects)
  })

  it("pushes the new hero id and stats after the hero changes", async () => {
    const warriorStats = useGameState().snapshot().stats
    const loadoutSpy = installWithSpy()

    seedPlayerState({ selectedHeroId: "mage" })
    await nextTick()

    const lastLoadout = loadoutSpy.mock.lastCall?.[0] as BridgeEventMap["cmd:sync-loadout"]
    expect(lastLoadout.heroId).toBe("mage")
    expect(lastLoadout.stats).not.toEqual(warriorStats)
    expect(lastLoadout).toEqual(expectedLoadout())
  })

  it("keeps the bridge cache equal to the last pushed loadout", async () => {
    installWithSpy()
    seedPlayerState({ selectedHeroId: "mage" })

    await nextTick()

    expect(phaserBridge.getLoadout()).toEqual(expectedLoadout())
  })

  it("stops pushing after dispose", async () => {
    const loadoutSpy = installWithSpy()
    const callsBefore = loadoutSpy.mock.calls.length

    dispose()
    seedPlayerState({ selectedHeroId: "mage" })
    await nextTick()

    expect(loadoutSpy.mock.calls.length).toBe(callsBefore)
  })
})

// ─── No push during a run (feature 038 T004, research R4 layer 1; FR-005) ─────

describe("installGameplaySync: no loadout push during a run", () => {
  /** Re-installs the sync with a loadout spy registered first, so the install push is seen. */
  const installWithSpy = () => {
    dispose()
    const loadoutSpy = vi.fn()
    phaserBridge.on("cmd:sync-loadout", loadoutSpy)
    dispose = installGameplaySync()
    return loadoutSpy
  }

  afterEach(() => {
    useRunSession().resetRunState()
  })

  it("pushes nothing for an equip, a refresh or a loot grant while a run is active", async () => {
    const loadoutSpy = installWithSpy()
    const callsBefore = loadoutSpy.mock.calls.length
    useRunSession().startRun()

    // An equip.
    const weapon = makeItem("gear-1")
    seedPlayerState({ inventory: [weapon], heroEquipment: { warrior: { weapon: weapon.id } } })
    await nextTick()
    // A refresh with another state.
    seedPlayerState({ inventory: [weapon], heroEquipment: {}, gold: 40 })
    await nextTick()
    // A loot grant.
    mergeRunGrant([makeItem("loot-1")], 30, 2, {})
    await nextTick()

    expect(useGameState().state.gold).toBe(70)
    expect(loadoutSpy.mock.calls.length).toBe(callsBefore)
  })

  it("pushes again on the next state change after the run ended", async () => {
    const loadoutSpy = installWithSpy()
    useRunSession().startRun()
    seedPlayerState({ selectedHeroId: "mage" })
    await nextTick()
    const callsDuringRun = loadoutSpy.mock.calls.length

    useRunSession().endRun()
    seedPlayerState({ selectedHeroId: "archer" })
    await nextTick()

    expect(loadoutSpy.mock.calls.length).toBe(callsDuringRun + 1)
    const lastLoadout = loadoutSpy.mock.lastCall?.[0] as BridgeEventMap["cmd:sync-loadout"]
    expect(lastLoadout.heroId).toBe("archer")
  })

  it("pushes nothing on a Restart, which starts a run while one is going", async () => {
    const loadoutSpy = installWithSpy()
    useRunSession().startRun()
    const callsBefore = loadoutSpy.mock.calls.length

    useRunSession().startRun()
    seedPlayerState({ selectedHeroId: "mage", gold: 5 })
    await nextTick()

    expect(useRunSession().inRun.value).toBe(true)
    expect(loadoutSpy.mock.calls.length).toBe(callsBefore)
  })
})
