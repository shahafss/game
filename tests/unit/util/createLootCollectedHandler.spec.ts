import { describe, it, expect, vi } from "vitest"
import { createLootCollectedHandler } from "@/game/util/createLootCollectedHandler"
import { toItemId, toStageId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MidRunSnapshot } from "@/types/save"
import { buildRunRandomFields } from "../../helpers/runRandomFixture"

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
  stageTimeMs: 0,
  phase: { kind: "playing" },
  bossIndex: 0,
  bossesKilled: 0,
  kills: 0,
  firedEventCount: 0,
  spawnedRegular: 0,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  ...buildRunRandomFields(),
}

const makeDeps = (isRunLive: boolean) => ({
  ledger: { recordItem: vi.fn(), recordCurrency: vi.fn(), recordMaterials: vi.fn() },
  isRunLive: vi.fn(() => isRunLive),
  buildSnapshot: vi.fn(() => snapshot),
  emit: vi.fn(),
})

describe("createLootCollectedHandler", () => {
  it("records into the ledger before building the snapshot, then emits once", () => {
    const deps = makeDeps(true)
    const item = makeItem("a")

    createLootCollectedHandler(deps)({ claims: [{ kind: "gear", index: 2, stageTimeMs: 5_000 }], items: [item], gold: 5, diamonds: 1 })

    expect(deps.ledger.recordItem).toHaveBeenCalledWith(item)
    expect(deps.ledger.recordCurrency).toHaveBeenCalledWith(5, 1)
    const buildOrder = deps.buildSnapshot.mock.invocationCallOrder[0]
    expect(deps.ledger.recordItem.mock.invocationCallOrder[0]).toBeLessThan(buildOrder)
    expect(deps.ledger.recordCurrency.mock.invocationCallOrder[0]).toBeLessThan(buildOrder)
    expect(deps.emit).toHaveBeenCalledTimes(1)
    expect(deps.emit).toHaveBeenCalledWith({
      claims: [{ kind: "gear", index: 2, stageTimeMs: 5_000 }],
      items: [item],
      gold: 5,
      diamonds: 1,
      snapshot,
    })
  })

  it("does not record currency when gold and diamonds are both 0", () => {
    const deps = makeDeps(true)

    createLootCollectedHandler(deps)({ claims: [], items: [makeItem("a")], gold: 0, diamonds: 0 })

    expect(deps.ledger.recordCurrency).not.toHaveBeenCalled()
    expect(deps.emit).toHaveBeenCalledTimes(1)
  })

  it("records, builds and emits nothing when the run is not live (contract I3)", () => {
    const deps = makeDeps(false)

    createLootCollectedHandler(deps)({ claims: [], items: [makeItem("a")], gold: 5, diamonds: 1 })

    expect(deps.ledger.recordItem).not.toHaveBeenCalled()
    expect(deps.ledger.recordCurrency).not.toHaveBeenCalled()
    expect(deps.buildSnapshot).not.toHaveBeenCalled()
    expect(deps.emit).not.toHaveBeenCalled()
  })

  // Feature 037 (reason: a chest claim names its piece, FR-007): the chest claims carry `piece`.
  it("emits the claim list as a copy, and an empty list when the report has no claims", () => {
    const deps = makeDeps(true)
    const claims = [
      { kind: "chest", index: 0, piece: 2, stageTimeMs: 10_000 },
      { kind: "miniChest", index: 1, piece: 0, stageTimeMs: 11_000 },
    ] as const

    createLootCollectedHandler(deps)({ claims: [...claims], items: [], gold: 90, diamonds: 0 })
    createLootCollectedHandler(deps)({ claims: [], items: [makeItem("s")], gold: 0, diamonds: 0 })

    expect(deps.emit.mock.calls[0][0].claims).toEqual(claims)
    expect(deps.emit.mock.calls[0][0].claims).not.toBe(claims)
    expect(deps.emit.mock.calls[1][0].claims).toEqual([])
  })

  // Feature 037 (reason: the visual-only chest spill is gone, FR-003): a chest's gear piece is
  // reported with its piece claim and its item, like any picked-up drop.
  it("records the item of a picked-up chest gear piece and emits its piece claim", () => {
    const deps = makeDeps(true)
    const pieceItem = makeItem("piece")
    const claim = { kind: "chest", index: 0, piece: 1, stageTimeMs: 10_000 } as const

    createLootCollectedHandler(deps)({ claims: [claim], items: [pieceItem], gold: 0, diamonds: 0 })

    expect(deps.ledger.recordItem).toHaveBeenCalledWith(pieceItem)
    expect(deps.emit.mock.calls[0][0]).toMatchObject({ claims: [claim], items: [pieceItem] })
  })

  it("passes debug items through, and omits the field when there are none", () => {
    const deps = makeDeps(true)
    const handler = createLootCollectedHandler(deps)

    handler({ claims: [], items: [makeItem("a")], gold: 0, diamonds: 0, debugItems: [{ baseId: "iron_sword", rarity: "rare" }] })
    handler({ claims: [], items: [makeItem("b")], gold: 0, diamonds: 0 })

    expect(deps.emit.mock.calls[0][0].debugItems).toEqual([{ baseId: "iron_sword", rarity: "rare" }])
    expect(deps.emit.mock.calls[1][0]).not.toHaveProperty("debugItems")
  })
})

// Feature 037 T012 (FR-011, FR-012, contract "Bridge: run:loot-collected"): loot credited without a
// ground pickup because the ground was full carries `direct: true`; the handler copies it so Vue can
// show the pickup line. Every other report emits no `direct` field.
describe("createLootCollectedHandler direct credit", () => {
  it("records a direct report like a pickup and emits it with direct: true", () => {
    const deps = makeDeps(true)
    const item = makeItem("direct")

    createLootCollectedHandler(deps)({
      claims: [{ kind: "gear", index: 4, stageTimeMs: 9_000 }],
      items: [item],
      gold: 0,
      diamonds: 0,
      direct: true,
    })

    expect(deps.ledger.recordItem).toHaveBeenCalledWith(item)
    expect(deps.ledger.recordItem.mock.invocationCallOrder[0]).toBeLessThan(
      deps.buildSnapshot.mock.invocationCallOrder[0]
    )
    expect(deps.emit).toHaveBeenCalledWith({
      claims: [{ kind: "gear", index: 4, stageTimeMs: 9_000 }],
      items: [item],
      gold: 0,
      diamonds: 0,
      snapshot,
      direct: true,
    })
  })

  it("copies direct with materials and currency of a refused chest piece", () => {
    const deps = makeDeps(true)

    createLootCollectedHandler(deps)({
      claims: [{ kind: "miniChest", index: 2, piece: 1, stageTimeMs: 40_000 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { scroll_low: 1 },
      direct: true,
    })
    createLootCollectedHandler(deps)({
      claims: [{ kind: "chest", index: 0, piece: 3, stageTimeMs: 300_000 }],
      items: [],
      gold: 184,
      diamonds: 0,
      direct: true,
    })

    expect(deps.emit.mock.calls[0][0]).toMatchObject({ materials: { scroll_low: 1 }, direct: true })
    expect(deps.emit.mock.calls[1][0]).toMatchObject({ gold: 184, direct: true })
  })

  it("emits no direct field for a report without it (a pickup or the victory force-credit)", () => {
    const deps = makeDeps(true)

    createLootCollectedHandler(deps)({
      claims: [{ kind: "gear", index: 0, stageTimeMs: 1_000 }],
      items: [makeItem("a")],
      gold: 0,
      diamonds: 0,
    })

    expect(deps.emit.mock.calls[0][0]).not.toHaveProperty("direct")
  })

  it("records and emits nothing for a direct report while the run is not live", () => {
    const deps = makeDeps(false)

    createLootCollectedHandler(deps)({
      claims: [{ kind: "gear", index: 0, stageTimeMs: 1_000 }],
      items: [makeItem("a")],
      gold: 0,
      diamonds: 0,
      direct: true,
    })

    expect(deps.ledger.recordItem).not.toHaveBeenCalled()
    expect(deps.emit).not.toHaveBeenCalled()
  })
})

// Feature 011 T017 (research R14), moved to `materials` in feature 012 T016: a material pickup is
// recorded in the ledger before the snapshot is built, and the payload carries the counts.
describe("createLootCollectedHandler materials", () => {
  it("records a stone pickup in the ledger and emits the materials with its claim", () => {
    const deps = makeDeps(true)

    createLootCollectedHandler(deps)({
      claims: [{ kind: "stone", index: 0, stageTimeMs: 3_000 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { enhancement_stone: 1 },
    })

    expect(deps.ledger.recordMaterials).toHaveBeenCalledWith({ enhancement_stone: 1 })
    expect(deps.ledger.recordMaterials.mock.invocationCallOrder[0]).toBeLessThan(
      deps.buildSnapshot.mock.invocationCallOrder[0]
    )
    expect(deps.emit).toHaveBeenCalledWith({
      claims: [{ kind: "stone", index: 0, stageTimeMs: 3_000 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { enhancement_stone: 1 },
      snapshot,
    })
  })

  it("records and emits a scroll by rank", () => {
    const deps = makeDeps(true)

    createLootCollectedHandler(deps)({
      claims: [{ kind: "scroll", index: 2, stageTimeMs: 5_000 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { scroll_high: 1 },
    })

    expect(deps.ledger.recordMaterials).toHaveBeenCalledWith({ scroll_high: 1 })
    expect(deps.emit.mock.calls[0][0]).toMatchObject({ materials: { scroll_high: 1 } })
  })

  it("records and emits all materials of a mixed report, as copies", () => {
    const deps = makeDeps(true)
    const materials = { enhancement_stone: 2, purity_stone: 1, scroll_low: 1 }

    createLootCollectedHandler(deps)({ claims: [], items: [], gold: 0, diamonds: 0, materials })

    expect(deps.ledger.recordMaterials).toHaveBeenCalledWith(materials)
    expect(deps.emit.mock.calls[0][0].materials).toEqual(materials)
    expect(deps.emit.mock.calls[0][0].materials).not.toBe(materials)
  })

  it("records and emits no materials when the report holds none", () => {
    const deps = makeDeps(true)

    createLootCollectedHandler(deps)({ claims: [], items: [], gold: 5, diamonds: 0 })
    createLootCollectedHandler(deps)({ claims: [], items: [], gold: 5, diamonds: 0, materials: {} })

    expect(deps.ledger.recordMaterials).not.toHaveBeenCalled()
    expect(deps.emit.mock.calls[0][0]).not.toHaveProperty("materials")
    expect(deps.emit.mock.calls[1][0]).not.toHaveProperty("materials")
  })

  it("records nothing while the run is not live", () => {
    const deps = makeDeps(false)

    createLootCollectedHandler(deps)({
      claims: [{ kind: "stone", index: 0, stageTimeMs: 3_000 }],
      items: [],
      gold: 0,
      diamonds: 0,
      materials: { enhancement_stone: 1 },
    })

    expect(deps.ledger.recordMaterials).not.toHaveBeenCalled()
    expect(deps.emit).not.toHaveBeenCalled()
  })
})
