import { describe, it, expect, vi } from "vitest"
import { createLootCollectedHandler } from "@/game/util/createLootCollectedHandler"
import { toItemId, toStageId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MidRunSnapshot } from "@/types/save"

const makeItem = (id: string): Item => ({
  id: toItemId(id),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 5 },
  investedDiamonds: 0,
  weaponType: "sword",
})

const snapshot: MidRunSnapshot = {
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 1000,
  heroPosition: { x: 0, y: 0 },
  currentHp: 50,
  currentXp: 0,
  currentLevel: 1,
  collectedGold: 0,
  activeUpgrades: [],
  currentWave: 1,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
}

const makeDeps = (isRunLive: boolean) => ({
  ledger: { recordItem: vi.fn(), recordCurrency: vi.fn() },
  isRunLive: vi.fn(() => isRunLive),
  buildSnapshot: vi.fn(() => snapshot),
  emit: vi.fn(),
})

describe("createLootCollectedHandler", () => {
  it("records into the ledger before building the snapshot, then emits once", () => {
    const deps = makeDeps(true)
    const item = makeItem("a")

    createLootCollectedHandler(deps)({ items: [item], gold: 5, diamonds: 1 })

    expect(deps.ledger.recordItem).toHaveBeenCalledWith(item)
    expect(deps.ledger.recordCurrency).toHaveBeenCalledWith(5, 1)
    const buildOrder = deps.buildSnapshot.mock.invocationCallOrder[0]
    expect(deps.ledger.recordItem.mock.invocationCallOrder[0]).toBeLessThan(buildOrder)
    expect(deps.ledger.recordCurrency.mock.invocationCallOrder[0]).toBeLessThan(buildOrder)
    expect(deps.emit).toHaveBeenCalledTimes(1)
    expect(deps.emit).toHaveBeenCalledWith({ items: [item], gold: 5, diamonds: 1, snapshot })
  })

  it("does not record currency when gold and diamonds are both 0", () => {
    const deps = makeDeps(true)

    createLootCollectedHandler(deps)({ items: [makeItem("a")], gold: 0, diamonds: 0 })

    expect(deps.ledger.recordCurrency).not.toHaveBeenCalled()
    expect(deps.emit).toHaveBeenCalledTimes(1)
  })

  it("records, builds and emits nothing when the run is not live (contract I3)", () => {
    const deps = makeDeps(false)

    createLootCollectedHandler(deps)({ items: [makeItem("a")], gold: 5, diamonds: 1 })

    expect(deps.ledger.recordItem).not.toHaveBeenCalled()
    expect(deps.ledger.recordCurrency).not.toHaveBeenCalled()
    expect(deps.buildSnapshot).not.toHaveBeenCalled()
    expect(deps.emit).not.toHaveBeenCalled()
  })
})
