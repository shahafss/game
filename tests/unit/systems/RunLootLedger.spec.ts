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
  it("starts empty", () => {
    const ledger = new RunLootLedger()
    expect(ledger.toSnapshot()).toEqual({ items: [], gold: 0, diamonds: 0 })
    expect(ledger.items).toEqual([])
    expect(ledger.gold).toBe(0)
    expect(ledger.diamonds).toBe(0)
  })

  it("seed(undefined) gives an empty ledger", () => {
    const ledger = new RunLootLedger()
    ledger.recordCurrency(5, 1)
    ledger.seed(undefined)
    expect(ledger.toSnapshot()).toEqual({ items: [], gold: 0, diamonds: 0 })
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

    expect(ledger.toSnapshot()).toEqual({ items: [kept], gold: 1, diamonds: 0 })
  })
})
