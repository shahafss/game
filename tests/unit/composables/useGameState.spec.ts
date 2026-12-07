import { describe, it, expect, vi, beforeEach } from "vitest"
import { computed, nextTick, toRaw } from "vue"
import {
  applyServerState,
  canAfford,
  clearActiveRun,
  clearState,
  finishSelectionIntent,
  mergeRunGrant,
  refresh,
  restoreServerEquipment,
  setActiveRun,
  setSelectionIntent,
  writeOptimisticEquipment,
  subscribe,
  useGameState,
} from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { computeCharacterStats, useCharacterStats } from "@/composables/useCharacterStats"
import { HERO_CONFIGS, MAX_HERO_LEVEL, xpForLevel } from "@/data/heroes.config"
import { STAT_KEYS } from "@/types/character"
import { computeItemOptionTotals, computeRunEffects } from "@/data/itemOptions.rules"
import { toItemId, toStageId } from "@/types/ids"
import type { PlayerStateDto } from "@/types/api"
import type { Item } from "@/types/item"
import type { MidRunSnapshot } from "@/types/save"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"
import { buildRunRandomFields } from "../../helpers/runRandomFixture"

// Feature 007 T023 (research R8): useGameState is the in-memory copy of the server's state. The
// server fills it (`applyServerState`, `refresh`), and nothing in the lobby writes it any other
// way (FR-002). The old cases for local mutations (equipItem, addItem, spendCurrency and the
// others) are deleted: "lobby state is server-owned (FR-002)". The server's own specs cover those
// rules now.

const getPlayerStateMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ getPlayerState: getPlayerStateMock, sendAction: vi.fn() }))

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const makeWeapon = (id: string = "weapon-1"): Item => ({
  id: toItemId(id),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
})

const makeArmor = (id: string = "armor-1"): Item => ({
  ...makeWeapon(id),
  baseId: "dex_vest",
  slot: "armor",
  weaponType: undefined,
})

const makeSnapshot = (): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 10000,
  heroPosition: { x: 0, y: 0 },
  currentHp: 100,
  currentXp: 0,
  currentLevel: 1,
  collectedGold: 0,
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

beforeEach(() => {
  getPlayerStateMock.mockReset()
  resetPlayerState()
})

// ─── What useGameState() hands out (T070) ─────────────────────────────────────

describe("useGameState()", () => {
  // contracts/client-state.md: all local mutation exports are removed. The helpers usePlayerActions
  // needs are named exports of the module, not part of the object components get.
  it.each([
    "setSelectionIntent",
    "finishSelectionIntent",
    "writeOptimisticEquipment",
    "restoreServerEquipment",
    "onStateCleared",
    "getStateEpoch",
  ])("does not hand out %s", (name) => {
    expect(useGameState()).not.toHaveProperty(name)
  })
})

// ─── applyServerState ─────────────────────────────────────────────────────────

describe("applyServerState", () => {
  it("fills the state shape the components read, mapping the DTO names", () => {
    const sword = makeWeapon("sword-1")
    const dto = buildPlayerStateDto({
      gold: 120,
      diamonds: 7,
      materials: { scroll_low: 4 },
      bestStageTimes: { stage_1: { normal: 432_000 } },
      selectedHeroId: "mage",
      selectedStageId: toStageId("stage_2"),
      selectedDifficulty: "hard",
      unlockedStages: [toStageId("stage_1"), toStageId("stage_2")],
      heroProgression: {
        mage: { xp: 2400, level: 6, passivePoints: 3, highestClearedStage: 2 },
      },
      skillTree: { mage: { vitality: 2 } },
      inventory: [sword],
      heroEquipment: { mage: { weapon: sword.id } },
      hasProgress: true,
    })

    applyServerState(dto)

    const { state } = useGameState()
    expect(state.gold).toBe(120)
    expect(state.diamonds).toBe(7)
    expect(state.materials.scroll_low).toBe(4)
    expect(state).not.toHaveProperty("passivePoints")
    expect(state.bestStageTimes).toEqual({ stage_1: { normal: 432_000 } })
    expect(state).not.toHaveProperty("bestStageTimeMs")
    expect(state.selectedHeroId).toBe("mage")
    expect(state.selectedStage).toBe("stage_2")
    expect(state.selectedDifficulty).toBe("hard")
    expect(state.unlockedStages).toEqual(["stage_1", "stage_2"])
    expect(state.heroProgression.mage).toEqual({
      xp: 2400,
      level: 6,
      passivePoints: 3,
      highestClearedStage: 2,
    })
    expect(state.skillTree.mage?.vitality).toBe(2)
    expect(state.inventory).toEqual([sword])
    expect(state.heroEquipment.mage?.weapon).toBe(sword.id)
    expect(state.hasProgress).toBe(true)
  })

  it("carries the active run reference and keeps the client's own run snapshot", () => {
    setActiveRun(makeSnapshot())

    applyServerState(
      buildPlayerStateDto({
        activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [toItemId("item-9")] },
      })
    )

    const { state } = useGameState()
    expect(state.activeRunRef).toEqual({
      runId: "run-1",
      sameDevice: true,
      lockedItemIds: [toItemId("item-9")],
    })
    expect(state.activeRun).not.toBeNull()
  })

  it("exposes the ids of the items a running run granted as a set", () => {
    const game = useGameState()
    expect(game.lockedItemIds.value.size).toBe(0)
    expect(game.isItemLocked(toItemId("item-9"))).toBe(false)

    applyServerState(
      buildPlayerStateDto({
        activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [toItemId("item-9")] },
      })
    )
    expect(game.lockedItemIds.value.has(toItemId("item-9"))).toBe(true)
    expect(game.isItemLocked(toItemId("item-9"))).toBe(true)
    expect(game.isItemLocked(toItemId("item-1"))).toBe(false)

    // The run ended: everything is usable again.
    applyServerState(buildPlayerStateDto({ activeRunRef: null }))
    expect(game.lockedItemIds.value.size).toBe(0)
    expect(game.isItemLocked(toItemId("item-9"))).toBe(false)
  })

  it("is view-only (runElsewhere) only while a run of another device is active", () => {
    const game = useGameState()
    expect(game.runElsewhere.value).toBe(false)

    applyServerState(
      buildPlayerStateDto({
        activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
      })
    )
    expect(game.runElsewhere.value).toBe(true)

    // The device that started the run is not view-only.
    applyServerState(
      buildPlayerStateDto({
        activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [] },
      })
    )
    expect(game.runElsewhere.value).toBe(false)

    applyServerState(
      buildPlayerStateDto({
        activeRunRef: { runId: "run-2", sameDevice: false, lockedItemIds: [] },
      })
    )
    expect(game.runElsewhere.value).toBe(true)
    applyServerState(buildPlayerStateDto({ activeRunRef: null }))
    expect(game.runElsewhere.value).toBe(false)

    applyServerState(
      buildPlayerStateDto({
        activeRunRef: { runId: "run-3", sameDevice: false, lockedItemIds: [] },
      })
    )
    clearState()
    expect(game.runElsewhere.value).toBe(false)
  })

  it("shows the server's hero as the shown hero unless a hero is browsed while view-only", () => {
    const game = useGameState()
    const otherDevice = { runId: "run-1", sameDevice: false, lockedItemIds: [] }
    applyServerState(buildPlayerStateDto({ selectedHeroId: "warrior" }))
    expect(game.shownHeroId.value).toBe("warrior")

    // Browsing is ignored when the lobby is usable.
    game.browseHero("mage")
    expect(game.shownHeroId.value).toBe("warrior")

    applyServerState(buildPlayerStateDto({ selectedHeroId: "warrior", activeRunRef: otherDevice }))
    game.browseHero("mage")
    expect(game.shownHeroId.value).toBe("mage")
    // The server's hero (what runs and actions use) is untouched.
    expect(game.state.selectedHeroId).toBe("warrior")

    // The browsed hero survives a refresh that keeps the lobby view-only, then resets.
    applyServerState(buildPlayerStateDto({ selectedHeroId: "warrior", activeRunRef: otherDevice }))
    expect(game.shownHeroId.value).toBe("mage")
    applyServerState(buildPlayerStateDto({ selectedHeroId: "warrior", activeRunRef: null }))
    expect(game.shownHeroId.value).toBe("warrior")
    applyServerState(buildPlayerStateDto({ selectedHeroId: "warrior", activeRunRef: otherDevice }))
    expect(game.shownHeroId.value).toBe("warrior")
  })

  it("forgets the browsed hero on clearState", () => {
    const game = useGameState()
    applyServerState(
      buildPlayerStateDto({
        selectedHeroId: "warrior",
        activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
      })
    )
    game.browseHero("archer")

    clearState()
    applyServerState(
      buildPlayerStateDto({
        selectedHeroId: "warrior",
        activeRunRef: { runId: "run-2", sameDevice: false, lockedItemIds: [] },
      })
    )

    expect(game.shownHeroId.value).toBe("warrior")
  })

  it("updates the locked ids when only the list changes", () => {
    const game = useGameState()
    applyServerState(
      buildPlayerStateDto({
        activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [] },
      })
    )
    applyServerState(
      buildPlayerStateDto({
        activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [toItemId("item-2")] },
      })
    )
    expect(game.isItemLocked(toItemId("item-2"))).toBe(true)
  })

  // feature 014: a hero the server has no entry for starts at level 1 with nothing earned.
  it("heroProgressOf answers the defaults for a hero without an entry", () => {
    seedPlayerState({ heroXp: { mage: 500 } })
    const game = useGameState()

    expect(game.heroProgressOf("archer")).toEqual({
      xp: 0,
      level: 1,
      passivePoints: 0,
      highestClearedStage: 0,
    })
    expect(game.heroProgressOf("mage").xp).toBe(500)
  })

  it("marks the state ready", () => {
    clearState()
    expect(useGameState().isReady.value).toBe(false)

    applyServerState(buildPlayerStateDto())

    expect(useGameState().isReady.value).toBe(true)
  })

  it("replaces what the server no longer has", () => {
    seedPlayerState({
      inventory: [makeWeapon("gone")],
      heroEquipment: { warrior: { weapon: toItemId("gone") } },
      skillTree: { warrior: { vitality: 1 } },
    })

    applyServerState(buildPlayerStateDto())

    const { state } = useGameState()
    expect(state.inventory).toEqual([])
    expect(state.heroEquipment.warrior?.weapon).toBeUndefined()
    expect(state.skillTree.warrior?.vitality).toBeUndefined()
  })

  it("does not notify subscribers again for a state it already has", async () => {
    const dto = buildPlayerStateDto({ gold: 5, inventory: [makeWeapon("w-same")] })
    applyServerState(dto)
    const listener = vi.fn()
    const unsubscribe = subscribe(listener)
    await nextTick()
    listener.mockClear()

    applyServerState({ ...structuredClone(dto), version: dto.version + 1 })
    await nextTick()

    expect(listener).not.toHaveBeenCalled()
    unsubscribe()
  })

  it("keeps the identity of items that did not change", () => {
    const first = makeWeapon("w-1")
    const second = makeArmor("a-1")
    applyServerState(buildPlayerStateDto({ inventory: [first, second] }))
    const keptItem = useGameState().state.inventory[0]

    applyServerState(
      buildPlayerStateDto({ inventory: [structuredClone(first), { ...second, level: 2 }] })
    )

    expect(useGameState().state.inventory[0]).toBe(keptItem)
    expect(useGameState().state.inventory[1].level).toBe(2)
  })

  it("never writes the old gem-survivor.hero key", () => {
    const setItem = vi.spyOn(window.localStorage, "setItem")

    applyServerState(buildPlayerStateDto({ selectedHeroId: "archer" }))

    expect(setItem.mock.calls.filter(([key]) => key === "gem-survivor.hero")).toEqual([])
    setItem.mockRestore()
  })

  it("keeps a selection that has a newer pending intent", () => {
    const game = useGameState()
    setSelectionIntent("hero", "archer")

    applyServerState(buildPlayerStateDto({ selectedHeroId: "mage" }))

    expect(game.state.selectedHeroId).toBe("archer")
    finishSelectionIntent("hero", { restore: true })
    expect(game.state.selectedHeroId).toBe("mage")
  })
})

// ─── Newest state wins (T069) ─────────────────────────────────────────────────

describe("state version", () => {
  it("applies a state only when its version is higher than the last applied one", () => {
    const game = useGameState()
    applyServerState(buildPlayerStateDto({ gold: 10, version: 5 }))

    expect(applyServerState(buildPlayerStateDto({ gold: 99, version: 5 }))).toBe(false)
    expect(applyServerState(buildPlayerStateDto({ gold: 98, version: 4 }))).toBe(false)
    expect(game.state.gold).toBe(10)

    expect(applyServerState(buildPlayerStateDto({ gold: 20, version: 6 }))).toBe(true)
    expect(game.state.gold).toBe(20)
  })

  it("applies version 0 as the first state", () => {
    clearState()

    expect(applyServerState(buildPlayerStateDto({ gold: 3, version: 0 }))).toBe(true)
    expect(useGameState().state.gold).toBe(3)
  })

  it("is reset by clearState, so the next account's lower version applies", () => {
    applyServerState(buildPlayerStateDto({ gold: 10, version: 50 }))

    clearState()
    applyServerState(buildPlayerStateDto({ gold: 7, version: 2 }))

    expect(useGameState().state.gold).toBe(7)
  })

  it("orders a refresh answer against an action answer, whichever arrives last", async () => {
    let answerRefresh: (value: unknown) => void = () => undefined
    getPlayerStateMock.mockReturnValue(
      new Promise((resolve) => {
        answerRefresh = resolve
      })
    )
    const pendingRefresh = refresh()

    applyServerState(buildPlayerStateDto({ gold: 20, version: 6 }))
    answerRefresh({ ok: true, data: buildPlayerStateDto({ gold: 10, version: 5 }) })
    await pendingRefresh

    expect(useGameState().state.gold).toBe(20)
  })

  it("applies a refresh answer that is newer than the state shown", async () => {
    applyServerState(buildPlayerStateDto({ gold: 20, version: 6 }))
    getPlayerStateMock.mockResolvedValue({
      ok: true,
      data: buildPlayerStateDto({ gold: 30, version: 7 }),
    })

    expect(await refresh()).toBe(true)

    expect(useGameState().state.gold).toBe(30)
  })
})

// ─── clearState ───────────────────────────────────────────────────────────────

describe("clearState", () => {
  it("empties the state and marks it not ready", () => {
    seedPlayerState({
      gold: 50,
      selectedHeroId: "mage",
      inventory: [makeWeapon()],
      hasProgress: true,
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [] },
    })
    setActiveRun(makeSnapshot())

    clearState()

    const game = useGameState()
    expect(game.isReady.value).toBe(false)
    expect(game.state.gold).toBe(0)
    expect(game.state.inventory).toEqual([])
    expect(game.state.selectedHeroId).toBe("warrior")
    expect(game.state.hasProgress).toBe(false)
    expect(game.state.activeRunRef).toBeNull()
    expect(game.state.activeRun).toBeNull()
  })

  it("drops the pending selection intents", () => {
    const game = useGameState()
    setSelectionIntent("hero", "archer")

    clearState()
    applyServerState(buildPlayerStateDto({ selectedHeroId: "mage" }))

    expect(game.state.selectedHeroId).toBe("mage")
  })

  it("tells subscribers about the empty state once the next state arrives", async () => {
    seedPlayerState({ gold: 99 })
    const listener = vi.fn()
    const unsubscribe = subscribe(listener)
    await nextTick()
    listener.mockClear()

    clearState()
    applyServerState(buildPlayerStateDto())
    await nextTick()

    expect(listener).toHaveBeenCalled()
    expect(listener.mock.lastCall?.[0].gold).toBe(0)
    unsubscribe()
  })
})

// ─── refresh ──────────────────────────────────────────────────────────────────

describe("refresh", () => {
  it("fetches the player state and applies it", async () => {
    getPlayerStateMock.mockResolvedValue({
      ok: true,
      data: buildPlayerStateDto({ gold: 321 }),
    })

    const refreshed = await refresh()

    expect(refreshed).toBe(true)
    expect(getPlayerStateMock).toHaveBeenCalledTimes(1)
    expect(useGameState().state.gold).toBe(321)
    expect(useGameState().isReady.value).toBe(true)
  })

  it("keeps the state and returns false when the request fails", async () => {
    seedPlayerState({ gold: 10 })
    getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    const refreshed = await refresh()

    expect(refreshed).toBe(false)
    expect(useGameState().state.gold).toBe(10)
  })

  it("reports the outcome to the connection status", async () => {
    getPlayerStateMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })

    await refresh()

    expect(useConnection().status.value).toBe("server-unreachable")
    getPlayerStateMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    await refresh()
    expect(useConnection().status.value).toBe("online")
  })

  it("drops a late result that belongs to an account that was cleared meanwhile (FR-023)", async () => {
    let answer: (value: unknown) => void = () => undefined
    getPlayerStateMock.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve
      })
    )

    const pendingRefresh = refresh()
    clearState()
    answer({ ok: true, data: buildPlayerStateDto({ gold: 777 }) })
    const refreshed = await pendingRefresh

    expect(refreshed).toBe(false)
    expect(useGameState().state.gold).toBe(0)
    expect(useGameState().isReady.value).toBe(false)
  })
})

// ─── Equipment reactivity (T066), now driven by server states ────────────────

describe("equipment reactivity", () => {
  const equipState = (overrides: Partial<PlayerStateDto>): PlayerStateDto =>
    buildPlayerStateDto({
      inventory: [makeWeapon("w-1"), makeArmor("a-1"), makeWeapon("w-2")],
      ...overrides,
    })

  it("keeps the same heroEquipment object across server states", () => {
    const game = useGameState()
    applyServerState(equipState({ heroEquipment: { warrior: { weapon: toItemId("w-1") } } }))
    const topLevel = toRaw(game.state.heroEquipment)

    applyServerState(
      equipState({
        selectedHeroId: "mage",
        heroEquipment: { mage: { weapon: toItemId("w-1") } },
      })
    )

    expect(toRaw(game.state.heroEquipment)).toBe(topLevel)
  })

  it("keeps the selected hero's slot map object across a change on another hero", () => {
    const game = useGameState()
    applyServerState(equipState({ heroEquipment: { warrior: { weapon: toItemId("w-1") } } }))
    const warriorSlots = game.currentHeroEquipped.value

    applyServerState(
      equipState({
        heroEquipment: {
          warrior: { weapon: toItemId("w-1") },
          mage: { armor: toItemId("a-1") },
        },
      })
    )

    expect(game.currentHeroEquipped.value).toBe(warriorSlots)
    expect(game.currentHeroEquipped.value.weapon).toBe("w-1")
  })

  it("keeps the selected hero's slot map object across a state with no change", () => {
    const game = useGameState()
    const equipment = { warrior: { weapon: toItemId("w-1") } }
    applyServerState(equipState({ heroEquipment: equipment }))
    const warriorSlots = game.currentHeroEquipped.value
    const topLevel = toRaw(game.state.heroEquipment)

    applyServerState(equipState({ heroEquipment: structuredClone(equipment) }))

    expect(game.currentHeroEquipped.value).toBe(warriorSlots)
    expect(toRaw(game.state.heroEquipment)).toBe(topLevel)
  })

  it("writes into the selected hero's existing slot map, and readers of a slot see it", () => {
    const game = useGameState()
    applyServerState(equipState({ heroEquipment: { warrior: { weapon: toItemId("w-1") } } }))
    const warriorSlots = game.currentHeroEquipped.value
    const equippedWeapon = computed(() => game.currentHeroEquipped.value.weapon)
    expect(equippedWeapon.value).toBe("w-1")

    applyServerState(equipState({ heroEquipment: { warrior: { weapon: toItemId("w-2") } } }))
    expect(game.currentHeroEquipped.value).toBe(warriorSlots)
    expect(equippedWeapon.value).toBe("w-2")

    applyServerState(equipState({ heroEquipment: {} }))
    expect(game.currentHeroEquipped.value).toBe(warriorSlots)
    expect(equippedWeapon.value).toBeUndefined()
  })

  it("moves an item between heroes by changing only the two slots involved", () => {
    const game = useGameState()
    applyServerState(
      equipState({
        heroEquipment: { warrior: { weapon: toItemId("w-1"), armor: toItemId("a-1") } },
      })
    )
    const warriorSlots = game.currentHeroEquipped.value

    applyServerState(
      equipState({
        heroEquipment: {
          warrior: { armor: toItemId("a-1") },
          mage: { weapon: toItemId("w-1") },
        },
      })
    )

    expect(game.state.heroEquipment["mage"]?.weapon).toBe("w-1")
    expect(toRaw(game.state.heroEquipment["warrior"])).toBe(toRaw(warriorSlots))
    expect(warriorSlots.weapon).toBeUndefined()
    expect(warriorSlots.armor).toBe("a-1")
  })

  it("still notifies subscribers with the new equipment", async () => {
    applyServerState(equipState({}))
    const listener = vi.fn()
    const unsubscribe = subscribe(listener)
    await nextTick()
    const callsBefore = listener.mock.calls.length

    applyServerState(equipState({ heroEquipment: { warrior: { weapon: toItemId("w-1") } } }))
    await nextTick()

    expect(listener.mock.calls.length).toBeGreaterThan(callsBefore)
    expect(listener.mock.lastCall?.[0].equipped.weapon).toBe("w-1")
    unsubscribe()
  })
})

// ─── Optimistic equipment ────────────────────────────────────────────────────

describe("optimistic equipment", () => {
  it("writes the change at once and goes back to the server's equipment on request", () => {
    const game = useGameState()
    seedPlayerState({
      inventory: [makeWeapon("w-1")],
      heroEquipment: { warrior: { weapon: toItemId("w-1") } },
    })

    writeOptimisticEquipment({ mage: { weapon: toItemId("w-1") } })
    expect(game.state.heroEquipment.mage?.weapon).toBe("w-1")
    expect(game.state.heroEquipment.warrior?.weapon).toBeUndefined()

    restoreServerEquipment()
    expect(game.state.heroEquipment.mage?.weapon).toBeUndefined()
    expect(game.state.heroEquipment.warrior?.weapon).toBe("w-1")
  })
})

// ─── setActiveRun / clearActiveRun ────────────────────────────────────────────

describe("setActiveRun / clearActiveRun", () => {
  it("setActiveRun stores the snapshot", () => {
    const snap = makeSnapshot()
    setActiveRun(snap)
    const gameState = useGameState()
    expect(gameState.state.activeRun).not.toBeNull()
    expect(gameState.state.activeRun?.currentLevel).toBe(1)
  })

  it("clearActiveRun nullifies the snapshot", () => {
    setActiveRun(makeSnapshot())
    clearActiveRun()
    const gameState = useGameState()
    expect(gameState.state.activeRun).toBeNull()
  })
})

// ─── subscribe ────────────────────────────────────────────────────────────────

describe("subscribe", () => {
  it("fires the listener immediately with current state", () => {
    seedPlayerState({ gold: 42 })
    const listener = vi.fn()
    const unsub = subscribe(listener)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.lastCall?.[0].gold).toBe(42)
    unsub()
  })

  it("fires the listener again when the server's state changes", async () => {
    const listener = vi.fn()
    const unsub = subscribe(listener)
    const callsBefore = listener.mock.calls.length
    applyServerState(buildPlayerStateDto({ gold: 10 }))
    await nextTick()
    expect(listener.mock.calls.length).toBeGreaterThan(callsBefore)
    unsub()
  })

  it("unsubscribed listener no longer fires on changes", async () => {
    const listener = vi.fn()
    const unsub = subscribe(listener)
    unsub()
    const callsAfterUnsub = listener.mock.calls.length
    applyServerState(buildPlayerStateDto({ gold: 99 }))
    await nextTick()
    expect(listener.mock.calls.length).toBe(callsAfterUnsub)
  })
})

// ─── Run-side writers are gone (T040) ─────────────────────────────────────────

describe("run-side writers", () => {
  it("are not exported any more: a run's grants come from the server's answers", async () => {
    const gameStateModule = await import("@/composables/useGameState")

    for (const removed of [
      "addCurrency",
      "recordBestStageTime",
      "grantLoot",
      "grantPassivePoints",
      "addHeroXp",
      "unlockStage",
    ]) {
      expect(gameStateModule).not.toHaveProperty(removed)
    }
  })

  it("clearState empties the hero progression", () => {
    seedPlayerState({ heroXp: { warrior: xpForLevel(4) } })
    clearState()
    expect(useGameState().state.heroProgression).toEqual({})
  })
})

// ─── snapshot stats with hero level ───────────────────────────────────────────

describe("snapshot stats with hero level", () => {
  const snapshotStats = () => useGameState().snapshot().stats

  it.each(HERO_CONFIGS.map((hero) => hero.id))(
    "matches the plain hero stats with no XP for %s (lock)",
    (heroId) => {
      seedPlayerState({ selectedHeroId: heroId })
      const hero = HERO_CONFIGS.find((config) => config.id === heroId)
      expect(snapshotStats()).toEqual(
        computeCharacterStats({
          inventory: [],
          equipped: {},
          heroBaseStats: hero?.baseStats,
        })
      )
    }
  )

  it.each(HERO_CONFIGS.map((hero) => hero.id))(
    "adds (level - 1) * levelGrowth at every level from 1 to 50 for %s",
    (heroId) => {
      const hero = HERO_CONFIGS.find((config) => config.id === heroId)
      if (!hero) throw new Error(`unknown hero ${heroId}`)
      const levelOneStats = computeCharacterStats({
        inventory: [],
        equipped: {},
        heroBaseStats: hero.baseStats,
      })
      for (let level = 1; level <= MAX_HERO_LEVEL; level++) {
        seedPlayerState({
          selectedHeroId: heroId,
          heroXp: { [heroId]: xpForLevel(level) },
        })
        const stats = snapshotStats()
        for (const key of STAT_KEYS) {
          const expected = levelOneStats[key] + (level - 1) * (hero.levelGrowth[key] ?? 0)
          expect(stats[key], `${heroId} level ${level} ${key}`).toBeCloseTo(expected, 6)
        }
      }
    }
  )

  it("raises only HP and DEF for a level 4 Warrior", () => {
    const levelOne = snapshotStats()
    seedPlayerState({ heroXp: { warrior: xpForLevel(4) } })
    const levelFour = snapshotStats()
    expect(levelFour.hp).toBe(levelOne.hp + 24)
    expect(levelFour.def).toBeCloseTo(levelOne.def + 1.5, 6)
    expect(levelFour.atk).toBe(levelOne.atk)
    expect(levelFour.moveSpeed).toBe(levelOne.moveSpeed)
    expect(levelFour.attackSpeed).toBe(levelOne.attackSpeed)
    expect(levelFour.critChance).toBe(levelOne.critChance)
    expect(levelFour.critDmg).toBe(levelOne.critDmg)
    expect(levelFour.pickupRadius).toBe(levelOne.pickupRadius)
  })

  it("does not change the Warrior's stats when another hero levels up", () => {
    const before = snapshotStats()
    seedPlayerState({ heroXp: { archer: 3000 } })
    expect(snapshotStats()).toEqual(before)
  })

  it("includes the Archer's own level bonus after switching hero", () => {
    seedPlayerState({ selectedHeroId: "archer", heroXp: { archer: xpForLevel(4) } })
    const archer = HERO_CONFIGS.find((config) => config.id === "archer")
    const levelOne = computeCharacterStats({
      inventory: [],
      equipped: {},
      heroBaseStats: archer?.baseStats,
    })
    const stats = snapshotStats()
    expect(stats.hp).toBeCloseTo(levelOne.hp + 6, 6)
    expect(stats.moveSpeed).toBeCloseTo(levelOne.moveSpeed + 9, 6)
    expect(stats.attackSpeed).toBeCloseTo(levelOne.attackSpeed + 0.15, 6)
  })

  it("gives exactly the level 50 bonus for a Mage with XP far past the cap", () => {
    seedPlayerState({ selectedHeroId: "mage" })
    const mage = HERO_CONFIGS.find((config) => config.id === "mage")
    const levelOne = computeCharacterStats({
      inventory: [],
      equipped: {},
      heroBaseStats: mage?.baseStats,
    })
    seedPlayerState({ selectedHeroId: "mage", heroXp: { mage: 2_000_000 } })
    const stats = snapshotStats()
    expect(stats.hp).toBeCloseTo(levelOne.hp + 98, 6)
    expect(stats.atk).toBeCloseTo(levelOne.atk + 49, 6)
    expect(stats.critChance).toBeCloseTo(levelOne.critChance + 0.49, 6)
    expect(stats.critDmg).toBeCloseTo(levelOne.critDmg + 2.45, 6)
  })

  it("gives the lobby panel and the run the same numbers with gear and a passive node", () => {
    const weapon = makeWeapon()
    const mageState = {
      selectedHeroId: "mage",
      inventory: [weapon],
      heroEquipment: { mage: { weapon: weapon.id } },
      skillTree: { mage: { vitality: 1 } },
    }
    seedPlayerState(mageState)
    const levelOneHp = snapshotStats().hp

    seedPlayerState({ ...mageState, heroXp: { mage: xpForLevel(5) } }) // level 5

    const runStats = snapshotStats()
    expect(useCharacterStats().stats.value).toEqual(runStats)
    expect(runStats.hp).toBeCloseTo(levelOneHp + 8, 6)
  })
  // Feature 031 (reason: feature 031 removes the class set bonus): the run loadout sent on
  // cmd:sync-loadout is the plain sum of the worn pieces.
  it("the run loadout includes no set bonus", () => {
    const sword = { ...makeWeapon("set-sword"), baseId: "dex_sword", level: 0 }
    const helm: Item = {
      ...makeArmor("set-helm"),
      baseId: "plate_helm",
      slot: "helmet",
      level: 0,
      baseStats: { hp: 30, def: 2 },
    }
    const hpGain = (heroId: string): number => {
      seedPlayerState({ selectedHeroId: heroId, inventory: [sword, helm] })
      const bareHp = snapshotStats().hp
      seedPlayerState({
        selectedHeroId: heroId,
        inventory: [sword, helm],
        heroEquipment: { [heroId]: { weapon: sword.id, helmet: helm.id } },
      })
      return snapshotStats().hp - bareHp
    }

    expect(hpGain("mage")).toBeCloseTo(30, 6)
    expect(hpGain("warrior")).toBeCloseTo(30, 6)
  })
})

// ─── Materials (feature 012 T006, research R11) ───────────────────────────────
// Feature 012 replaced the rare scroll and the two stone counters with one materials map.

describe("materials", () => {
  beforeEach(() => {
    clearState()
  })

  it("the blank state has all six materials at 0", () => {
    const { state } = useGameState()
    expect(state.materials).toEqual({
      scroll_low: 0,
      scroll_medium: 0,
      scroll_high: 0,
      scroll_highest: 0,
      enhancement_stone: 0,
      purity_stone: 0,
    })
  })

  it("applyServerState fills the map from the DTO, a missing key reading 0", () => {
    applyServerState(buildPlayerStateDto({ materials: { scroll_medium: 6, purity_stone: 2 } }))

    const { state } = useGameState()
    expect(state.materials.scroll_medium).toBe(6)
    expect(state.materials.purity_stone).toBe(2)
    expect(state.materials.scroll_low).toBe(0)
    expect(state.materials.enhancement_stone).toBe(0)
  })

  it("a newer state without a key puts that material back to 0", () => {
    seedPlayerState({ materials: { scroll_high: 4 } })
    seedPlayerState({ materials: {} })

    expect(useGameState().state.materials.scroll_high).toBe(0)
  })

  it("clearState puts every material back to 0", () => {
    seedPlayerState({ materials: { enhancement_stone: 3, scroll_low: 1 } })
    clearState()

    const { state } = useGameState()
    expect(Object.values(state.materials).every((count) => count === 0)).toBe(true)
  })

  it("canAfford follows gold, diamonds and each material count", () => {
    seedPlayerState({ gold: 100, diamonds: 2, materials: { scroll_medium: 2, purity_stone: 1 } })

    expect(canAfford({ gold: 100, diamonds: 2 })).toBe(true)
    expect(canAfford({ gold: 101 })).toBe(false)
    expect(canAfford({}, { scroll_medium: 2 })).toBe(true)
    expect(canAfford({}, { scroll_medium: 3 })).toBe(false)
    expect(canAfford({}, { scroll_low: 1 })).toBe(false)
    expect(canAfford({ gold: 100 }, { scroll_medium: 1, purity_stone: 1 })).toBe(true)
    expect(canAfford({ gold: 100 }, { scroll_medium: 1, purity_stone: 2 })).toBe(false)
  })

  it("the snapshot carries a copy of the counts", () => {
    seedPlayerState({ materials: { enhancement_stone: 4, purity_stone: 2 } })

    const snapshot = useGameState().snapshot()

    expect(snapshot.materials.enhancement_stone).toBe(4)
    expect(snapshot.materials.purity_stone).toBe(2)
  })

  it("mergeRunGrant adds the materials of a claim along with gold and diamonds", () => {
    seedPlayerState({ gold: 10, diamonds: 1, materials: { scroll_low: 2, enhancement_stone: 1 } })

    mergeRunGrant([], 5, 1, { scroll_low: 1, enhancement_stone: 1 })

    const { state } = useGameState()
    expect(state.gold).toBe(15)
    expect(state.diamonds).toBe(2)
    expect(state.materials.scroll_low).toBe(3)
    expect(state.materials.enhancement_stone).toBe(2)
    expect(state.materials.purity_stone).toBe(0)
  })
})

// ─── Best stage times (feature 035 T005, research R4) ─────────────────────────
// The single best time is replaced by one per stage and difficulty.

describe("best stage times", () => {
  beforeEach(() => {
    clearState()
  })

  it("the blank state has no best time", () => {
    expect(useGameState().state.bestStageTimes).toEqual({})
  })

  it("applyServerState applies the per-stage map", () => {
    seedPlayerState({
      bestStageTimes: { stage_1: { normal: 130_000 }, stage_2: { hard: 240_000 } },
    })

    expect(useGameState().state.bestStageTimes).toEqual({
      stage_1: { normal: 130_000 },
      stage_2: { hard: 240_000 },
    })
  })

  it("an equal map keeps the same objects and notifies nobody", async () => {
    const dto = seedPlayerState({ bestStageTimes: { stage_1: { normal: 130_000, hard: 60_000 } } })
    const { state } = useGameState()
    const mapBefore = toRaw(state.bestStageTimes)
    const stageBefore = toRaw(state.bestStageTimes.stage_1)
    const listener = vi.fn()
    const unsubscribe = subscribe(listener)
    await nextTick()
    listener.mockClear()

    applyServerState({ ...structuredClone(dto), version: dto.version + 1 })
    await nextTick()

    expect(toRaw(state.bestStageTimes)).toBe(mapBefore)
    expect(toRaw(state.bestStageTimes.stage_1)).toBe(stageBefore)
    expect(listener).not.toHaveBeenCalled()
    unsubscribe()
  })

  it("a changed map is applied: raised, added and removed entries", () => {
    seedPlayerState({
      bestStageTimes: { stage_1: { normal: 130_000 }, stage_3: { normal: 5_000 } },
    })

    seedPlayerState({
      bestStageTimes: { stage_1: { normal: 200_000 }, stage_2: { hard: 240_000 } },
    })

    expect(useGameState().state.bestStageTimes).toEqual({
      stage_1: { normal: 200_000 },
      stage_2: { hard: 240_000 },
    })
  })

  it("clearState gives an empty map again", () => {
    seedPlayerState({ bestStageTimes: { stage_1: { normal: 130_000 } } })

    clearState()

    expect(useGameState().state.bestStageTimes).toEqual({})
  })

  it("the snapshot carries no best time (no subscriber reads it)", () => {
    seedPlayerState({ bestStageTimes: { stage_1: { normal: 130_000 } } })

    const snapshot = useGameState().snapshot()

    expect(snapshot).not.toHaveProperty("bestStageTimeMs")
    expect(snapshot).not.toHaveProperty("bestStageTimes")
  })
})

// ─── Run effects in the snapshot (feature 011 T008, research R3) ──────────────

describe("snapshot effects", () => {
  const enhancedHelm: Item = {
    id: toItemId("fx-helm"),
    baseId: "plate_helm",
    slot: "helmet",
    rarity: "common",
    level: 0,
    baseStats: { hp: 30, def: 2 },
    investedDiamonds: 0,
    options: [
      { kind: "lifesteal", value: 0.8 },
      { kind: "goldBonus", value: 10 },
    ],
  }

  beforeEach(() => {
    clearState()
  })

  it("equals computeRunEffects of the selected hero's option totals", () => {
    seedPlayerState({
      selectedHeroId: "warrior",
      inventory: [enhancedHelm],
      heroEquipment: { warrior: { helmet: enhancedHelm.id } },
    })

    const snapshot = useGameState().snapshot()

    expect(snapshot.effects).toEqual(
      computeRunEffects(computeItemOptionTotals([enhancedHelm], { helmet: enhancedHelm.id }))
    )
    expect(snapshot.effects.lifesteal).toBeCloseTo(0.008, 6)
    expect(snapshot.effects.goldBonus).toBeCloseTo(0.1, 6)
  })

  it("is all zero when the selected hero wears no enhanced item", () => {
    seedPlayerState({
      selectedHeroId: "mage",
      inventory: [enhancedHelm],
      heroEquipment: { warrior: { helmet: enhancedHelm.id } },
    })

    expect(useGameState().snapshot().effects).toEqual({
      lifesteal: 0,
      freezeChance: 0,
      goldBonus: 0,
      skillCooldownReduction: 0,
    })
  })
})

// Feature 011 T024 (FR-013, guarding): an item's options belong to the item, not to the hero.
describe("options when an item moves between heroes", () => {
  const optionHelm: Item = {
    id: toItemId("move-helm"),
    baseId: "plate_helm",
    slot: "helmet",
    rarity: "common",
    level: 3,
    baseStats: { hp: 30, def: 2 },
    investedDiamonds: 0,
    options: [
      { kind: "lifesteal", value: 0.8 },
      { kind: "goldBonus", value: 10 },
    ],
  }

  beforeEach(() => {
    clearState()
  })

  it("keeps the options in the client copy after the server moves the item to another hero", () => {
    applyServerState(
      buildPlayerStateDto({
        inventory: [optionHelm],
        heroEquipment: { warrior: { helmet: optionHelm.id } },
      })
    )

    applyServerState(
      buildPlayerStateDto({
        inventory: [{ ...optionHelm }],
        heroEquipment: { mage: { helmet: optionHelm.id } },
      })
    )

    const { state } = useGameState()
    expect(state.heroEquipment.mage?.helmet).toBe(optionHelm.id)
    expect(state.heroEquipment.warrior?.helmet).toBeUndefined()
    expect(state.inventory).toHaveLength(1)
    expect(state.inventory[0].options).toEqual(optionHelm.options)
    expect(state.inventory[0].level).toBe(3)
  })
})

// ─── Normal wins (feature 042) ───────────────────────────────────────────────

describe("normalWonStages (feature 042)", () => {
  beforeEach(() => {
    clearState()
  })

  it("the blank state has no Normal win", () => {
    expect(useGameState().state.normalWonStages).toEqual([])
  })

  it("applyServerState fills and replaces the list", () => {
    seedPlayerState({ normalWonStages: [toStageId("stage_1")] })
    expect(useGameState().state.normalWonStages).toEqual(["stage_1"])

    seedPlayerState({ normalWonStages: [toStageId("stage_1"), toStageId("stage_2")] })
    expect(useGameState().state.normalWonStages).toEqual(["stage_1", "stage_2"])
  })

  it("an answer without the field (a server from before the feature) gives an empty list", () => {
    const dto = buildPlayerStateDto({ normalWonStages: [toStageId("stage_1")] })
    const { normalWonStages: omitted, ...older } = dto
    void omitted

    applyServerState({ ...older, version: dto.version + 1 } as typeof dto)

    expect(useGameState().state.normalWonStages).toEqual([])
  })

  it("the same list again notifies nobody", async () => {
    const dto = seedPlayerState({ normalWonStages: [toStageId("stage_1")] })
    const listener = vi.fn()
    const unsubscribe = subscribe(listener)
    await nextTick()
    listener.mockClear()

    applyServerState({ ...structuredClone(dto), version: dto.version + 1 })
    await nextTick()

    expect(listener).not.toHaveBeenCalled()
    unsubscribe()
  })

  it("clearState empties it", () => {
    seedPlayerState({ normalWonStages: [toStageId("stage_1")] })

    clearState()

    expect(useGameState().state.normalWonStages).toEqual([])
  })
})

// ─── Tutorial step (feature 044 T003) ─────────────────────────────────────────

describe("tutorial step", () => {
  beforeEach(() => {
    clearState()
  })

  it("is finished before the first state, so nothing shows before the first load", () => {
    expect(useGameState().state.tutorialStep).toBe("finished")
  })

  it("takes the step of the server's state", () => {
    applyServerState(buildPlayerStateDto({ tutorialStep: "tourDone", version: 1 }))

    expect(useGameState().state.tutorialStep).toBe("tourDone")
  })

  it("reads a missing or unknown step as finished", () => {
    applyServerState(buildPlayerStateDto({ tutorialStep: "notStarted", version: 1 }))
    const withoutStep = { ...buildPlayerStateDto({ version: 2 }) } as Partial<PlayerStateDto>
    delete withoutStep.tutorialStep

    applyServerState(withoutStep as PlayerStateDto)
    expect(useGameState().state.tutorialStep).toBe("finished")

    applyServerState(
      buildPlayerStateDto({ tutorialStep: "bogus" as PlayerStateDto["tutorialStep"], version: 3 })
    )
    expect(useGameState().state.tutorialStep).toBe("finished")
  })

  it("does not let an older state overwrite a newer step", () => {
    applyServerState(buildPlayerStateDto({ tutorialStep: "battleStarted", version: 5 }))

    expect(applyServerState(buildPlayerStateDto({ tutorialStep: "notStarted", version: 4 }))).toBe(
      false
    )
    expect(useGameState().state.tutorialStep).toBe("battleStarted")
  })

  it("goes back to finished on clearState", () => {
    applyServerState(buildPlayerStateDto({ tutorialStep: "notStarted", version: 1 }))

    clearState()

    expect(useGameState().state.tutorialStep).toBe("finished")
  })

  it("is not part of the snapshot", () => {
    expect(useGameState().snapshot()).not.toHaveProperty("tutorialStep")
  })
})

// ─── Done side tours (feature 044 Revision 1, T023) ───────────────────────────

describe("tutorial tours done", () => {
  beforeEach(() => {
    clearState()
  })

  it("is both tours before the first state, so no side tour shows before the first load", () => {
    expect(useGameState().state.tutorialToursDone).toEqual(["skills", "blacksmith"])
  })

  it("takes the list of the server's state", () => {
    applyServerState(buildPlayerStateDto({ tutorialToursDone: ["skills"], version: 1 }))

    expect(useGameState().state.tutorialToursDone).toEqual(["skills"])
  })

  it("reads a missing, null or string field as both tours", () => {
    applyServerState(buildPlayerStateDto({ tutorialToursDone: [], version: 1 }))
    const withoutField = { ...buildPlayerStateDto({ version: 2 }) } as Partial<PlayerStateDto>
    delete withoutField.tutorialToursDone
    applyServerState(withoutField as PlayerStateDto)
    expect(useGameState().state.tutorialToursDone).toEqual(["skills", "blacksmith"])

    applyServerState(buildPlayerStateDto({ tutorialToursDone: [], version: 3 }))
    applyServerState(
      buildPlayerStateDto({
        tutorialToursDone: null as unknown as PlayerStateDto["tutorialToursDone"],
        version: 4,
      })
    )
    expect(useGameState().state.tutorialToursDone).toEqual(["skills", "blacksmith"])

    applyServerState(buildPlayerStateDto({ tutorialToursDone: [], version: 5 }))
    applyServerState(
      buildPlayerStateDto({
        tutorialToursDone: "skills" as unknown as PlayerStateDto["tutorialToursDone"],
        version: 6,
      })
    )
    expect(useGameState().state.tutorialToursDone).toEqual(["skills", "blacksmith"])
  })

  it("drops unknown entries", () => {
    applyServerState(
      buildPlayerStateDto({
        tutorialToursDone: [
          "bogus",
          "blacksmith",
        ] as unknown as PlayerStateDto["tutorialToursDone"],
        version: 1,
      })
    )

    expect(useGameState().state.tutorialToursDone).toEqual(["blacksmith"])
  })

  it("does not let an older state overwrite a newer list", () => {
    applyServerState(buildPlayerStateDto({ tutorialToursDone: ["skills"], version: 5 }))

    expect(applyServerState(buildPlayerStateDto({ tutorialToursDone: [], version: 4 }))).toBe(false)
    expect(useGameState().state.tutorialToursDone).toEqual(["skills"])
  })

  it("goes back to both tours on clearState", () => {
    applyServerState(buildPlayerStateDto({ tutorialToursDone: [], version: 1 }))

    clearState()

    expect(useGameState().state.tutorialToursDone).toEqual(["skills", "blacksmith"])
  })

  it("keeps the same array instance for an equal list", () => {
    applyServerState(buildPlayerStateDto({ tutorialToursDone: ["skills"], version: 1 }))
    const before = useGameState().state.tutorialToursDone

    applyServerState(buildPlayerStateDto({ tutorialToursDone: ["skills"], version: 2 }))

    expect(useGameState().state.tutorialToursDone).toBe(before)
  })

  it("is not part of the snapshot", () => {
    expect(useGameState().snapshot()).not.toHaveProperty("tutorialToursDone")
  })
})
