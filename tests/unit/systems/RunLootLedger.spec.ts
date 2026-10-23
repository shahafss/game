import { describe, it, expect } from "vitest"
import { RunLootLedger } from "@/game/systems/RunLootLedger"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"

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

describe("RunLootLedger", () => {
  // Feature 012 T016: the snapshot carries `materials` (by id) instead of the two stone counts.
  it("starts empty", () => {
    const ledger = new RunLootLedger()
    expect(ledger.toSnapshot()).toEqual({
      items: [],
      gold: 0,
      diamonds: 0,
      materials: {},
    })
    expect(ledger.materials).toEqual({})
    expect(ledger.items).toEqual([])
    expect(ledger.gold).toBe(0)
    expect(ledger.diamonds).toBe(0)
  })

  it("seed(undefined) gives an empty ledger", () => {
    const ledger = new RunLootLedger()
    ledger.recordCurrency(5, 1)
    ledger.recordMaterials({ enhancement_stone: 2, purity_stone: 1 })
    ledger.seed(undefined)
    expect(ledger.toSnapshot()).toEqual({
      items: [],
      gold: 0,
      diamonds: 0,
      materials: {},
    })
  })

  it("seed copies the saved values", () => {
    const first = makeItem("a")
    const savedItems = [first]
    const ledger = new RunLootLedger()

    ledger.seed({ items: savedItems, gold: 10, diamonds: 1 })
    savedItems.push(makeItem("later"))

    expect(ledger.items).toEqual([first])
    expect(ledger.gold).toBe(10)
    expect(ledger.diamonds).toBe(1)
  })

  it("recordItem appends in order", () => {
    const ledger = new RunLootLedger()
    const first = makeItem("a")
    const second = makeItem("b")

    ledger.recordItem(first)
    ledger.recordItem(second)

    expect(ledger.items).toEqual([first, second])
  })

  it("recordCurrency adds up", () => {
    const ledger = new RunLootLedger()
    ledger.seed({ items: [], gold: 10, diamonds: 1 })

    ledger.recordCurrency(30, 2)
    ledger.recordCurrency(5, 0)

    expect(ledger.gold).toBe(45)
    expect(ledger.diamonds).toBe(3)
  })

  it("toSnapshot returns a copy", () => {
    const ledger = new RunLootLedger()
    ledger.recordItem(makeItem("a"))

    const snapshot = ledger.toSnapshot()
    ledger.recordItem(makeItem("later"))

    expect(snapshot.items).not.toBe(ledger.items)
    expect(snapshot.items).toHaveLength(1)
    expect(ledger.items).toHaveLength(2)
  })

  it("seed after records replaces the state", () => {
    const ledger = new RunLootLedger()
    ledger.recordItem(makeItem("old"))
    ledger.recordCurrency(99, 9)

    const kept = makeItem("kept")
    ledger.seed({ items: [kept], gold: 1, diamonds: 0 })

    expect(ledger.toSnapshot()).toEqual({
      items: [kept],
      gold: 1,
      diamonds: 0,
      materials: {},
    })
  })
})

describe("RunLootLedger materials (feature 012 T016)", () => {
  it("recordMaterials adds up by id and shows in the snapshot", () => {
    const ledger = new RunLootLedger()

    ledger.recordMaterials({ enhancement_stone: 1 })
    ledger.recordMaterials({ enhancement_stone: 2, purity_stone: 1, scroll_low: 2 })
    ledger.recordMaterials({ scroll_highest: 1 })

    expect(ledger.materials).toEqual({
      enhancement_stone: 3,
      purity_stone: 1,
      scroll_low: 2,
      scroll_highest: 1,
    })
    expect(ledger.toSnapshot().materials).toEqual({
      enhancement_stone: 3,
      purity_stone: 1,
      scroll_low: 2,
      scroll_highest: 1,
    })
  })

  it("toSnapshot returns a copy of the materials", () => {
    const ledger = new RunLootLedger()
    ledger.recordMaterials({ scroll_low: 1 })

    const snapshot = ledger.toSnapshot()
    ledger.recordMaterials({ scroll_low: 1 })

    expect(snapshot.materials).toEqual({ scroll_low: 1 })
    expect(ledger.materials).toEqual({ scroll_low: 2 })
  })

  it("seed copies the saved materials", () => {
    const ledger = new RunLootLedger()

    ledger.seed({ items: [], gold: 0, diamonds: 0, materials: { scroll_medium: 4, purity_stone: 2 } })

    expect(ledger.materials).toEqual({ scroll_medium: 4, purity_stone: 2 })
  })

  it("restoring a pre-012 snapshot with stone counts gives materials (decision: old fields are read)", () => {
    const ledger = new RunLootLedger()

    ledger.seed({ items: [], gold: 0, diamonds: 0, enhancementStones: 2, purityStones: 1 })

    expect(ledger.materials).toEqual({ enhancement_stone: 2, purity_stone: 1 })
    expect(ledger.toSnapshot()).not.toHaveProperty("enhancementStones")
    expect(ledger.toSnapshot()).not.toHaveProperty("purityStones")
  })

  it("seed of a snapshot without materials gives none", () => {
    const ledger = new RunLootLedger()
    ledger.recordMaterials({ enhancement_stone: 5 })

    ledger.seed({ items: [], gold: 10, diamonds: 1 })

    expect(ledger.materials).toEqual({})
    expect(ledger.gold).toBe(10)
  })
})
