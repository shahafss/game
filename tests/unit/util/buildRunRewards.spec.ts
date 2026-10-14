import { describe, it, expect } from "vitest"
import { buildRunRewards } from "@/game/util/buildRunRewards"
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

describe("buildRunRewards", () => {
  it("adds kill gold to ledger gold and carries diamonds, items and xp", () => {
    const item = makeItem("a")
    const ledgerItems = [item]

    const rewards = buildRunRewards({ items: ledgerItems, gold: 60, diamonds: 4 }, 25, 300)

    expect(rewards).toEqual({
      currency: { gold: 85, diamonds: 4 },
      items: [item],
      xp: 300,
    })
    expect(rewards.items).not.toBe(ledgerItems)
  })

  it("returns an empty item list for an empty ledger", () => {
    const rewards = buildRunRewards({ items: [], gold: 0, diamonds: 0 }, 10, 0)

    expect(rewards.items).toEqual([])
    expect(rewards.currency).toEqual({ gold: 10, diamonds: 0 })
  })
})
