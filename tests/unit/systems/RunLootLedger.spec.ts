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
  // Feature 011 T017: the snapshot also carries the two stone counts, so the three whole-snapshot
  // expectations below gained `enhancementStones: 0, purityStones: 0`.
  it("starts empty", () => {
    const ledger = new RunLootLedger()
    expect(ledger.toSnapshot()).toEqual({
      items: [],
      gold: 0,
      diamonds: 0,
      enhancementStones: 0,
      purityStones: 0,
    })
    expect(ledger.enhancementStones).toBe(0)
    expect(ledger.purityStones).toBe(0)
    expect(ledger.items).toEqual([])
    expect(ledger.gold).toBe(0)
    expect(ledger.diamonds).toBe(0)
  })

  it("seed(undefined) gives an empty ledger", () => {
    const ledger = new RunLootLedger()
    ledger.recordCurrency(5, 1)
    ledger.recordStones(2, 1)
    ledger.seed(undefined)
    expect(ledger.toSnapshot()).toEqual({
      items: [],
      gold: 0,
      diamonds: 0,
      enhancementStones: 0,
      purityStones: 0,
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
      enhancementStones: 0,
      purityStones: 0,
    })
  })
})

describe("RunLootLedger stones (feature 011)", () => {
  it("recordStones adds up and shows in the snapshot", () => {
    const ledger = new RunLootLedger()

    ledger.recordStones(1, 0)
    ledger.recordStones(2, 1)

    expect(ledger.enhancementStones).toBe(3)
    expect(ledger.purityStones).toBe(1)
    expect(ledger.toSnapshot()).toMatchObject({ enhancementStones: 3, purityStones: 1 })
  })

  it("seed copies the saved stones", () => {
    const ledger = new RunLootLedger()

    ledger.seed({ items: [], gold: 0, diamonds: 0, enhancementStones: 4, purityStones: 2 })

    expect(ledger.enhancementStones).toBe(4)
    expect(ledger.purityStones).toBe(2)
  })

  it("seed of a snapshot without stones (saved before 011) gives 0", () => {
    const ledger = new RunLootLedger()
    ledger.recordStones(5, 5)

    ledger.seed({ items: [], gold: 10, diamonds: 1 })

    expect(ledger.enhancementStones).toBe(0)
    expect(ledger.purityStones).toBe(0)
    expect(ledger.gold).toBe(10)
  })
})
