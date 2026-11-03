import { describe, it, expect } from "vitest"
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { RARITY_CONFIG } from "@/data/rarity.config"
import type { Item } from "@/types/item"
import { toItemId } from "@/types/ids"

const scaleStats = (baseStats: Item["baseStats"], multiplier: number): Item["baseStats"] =>
  Object.fromEntries(
    Object.entries(baseStats).map(([key, value]) => [
      key,
      Math.round(value * multiplier * 100) / 100,
    ])
  )

const ITEM_ID = toItemId("explicit-item-id")

describe("createItem", () => {
  it("builds a common item straight from the catalog", () => {
    const base = ITEM_CATALOG.dex_sword
    const item = createItem({ id: ITEM_ID, baseId: "dex_sword", rarity: "common" })

    expect(item.id).toBe(ITEM_ID)
    expect(item.baseId).toBe(base.baseId)
    expect(item.slot).toBe(base.slot)
    expect(item.weaponType).toBe(base.weaponType)
    expect(item.rarity).toBe("common")
    expect(item.level).toBe(0)
    expect(item.investedDiamonds).toBe(0)
    expect(item.baseStats).toEqual(scaleStats(base.baseStats, RARITY_CONFIG.common.statMultiplier))
  })

  it("passes level and investedDiamonds through", () => {
    const item = createItem({
      id: ITEM_ID,
      baseId: "dex_vest",
      rarity: "common",
      level: 3,
      investedDiamonds: 7,
    })

    expect(item.level).toBe(3)
    expect(item.investedDiamonds).toBe(7)
  })

  it("scales the base stats by the rarity multiplier", () => {
    const item = createItem({ id: ITEM_ID, baseId: "dex_vest", rarity: "legendary" })
    const multiplier = RARITY_CONFIG.legendary.statMultiplier

    expect(item.rarity).toBe("legendary")
    expect(item.baseStats).toEqual(scaleStats(ITEM_CATALOG.dex_vest.baseStats, multiplier))
  })

  it("keeps an explicit id exactly as given and does not generate one", () => {
    const first = createItem({ id: toItemId("item-a"), baseId: "dex_sword", rarity: "common" })
    const second = createItem({ id: toItemId("item-b"), baseId: "dex_sword", rarity: "common" })

    expect(first.id).toBe("item-a")
    expect(second.id).toBe("item-b")
  })

  it("throws for an unknown baseId", () => {
    expect(() => createItem({ id: ITEM_ID, baseId: "nope", rarity: "common" })).toThrow(
      "Unknown item baseId: nope"
    )
  })

  it("copies a non-empty dropOptions list onto the item (feature 014)", () => {
    const dropOptions = [{ kind: "atkPct" as const, value: 7 }]
    const item = createItem({ id: ITEM_ID, baseId: "dex_sword", rarity: "common", dropOptions })

    expect(item.dropOptions).toEqual(dropOptions)
  })

  it("leaves dropOptions undefined for an empty or missing list (feature 014)", () => {
    const empty = createItem({
      id: ITEM_ID,
      baseId: "dex_sword",
      rarity: "common",
      dropOptions: [],
    })
    const missing = createItem({ id: ITEM_ID, baseId: "dex_sword", rarity: "common" })

    expect(empty.dropOptions).toBeUndefined()
    expect(missing.dropOptions).toBeUndefined()
    expect("dropOptions" in missing).toBe(false)
  })
})
