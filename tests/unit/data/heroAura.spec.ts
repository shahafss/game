import { describe, expect, it } from "vitest"
import { heroAuraStep, heroAuraStepFor } from "@/data/heroAura.rules"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"

// Feature 010 T012 (FR-015, research R9): the aura step is the lowest level of the 5 class slots,
// and only from +11; an empty slot or any piece at +10 or lower means no aura.

describe("heroAuraStep", () => {
  it("is the lowest level when all 5 pieces are +11 or higher", () => {
    expect(heroAuraStep([11, 13, 15, 15, 15])).toBe(11)
    expect(heroAuraStep([15, 15, 15, 15, 15])).toBe(15)
    expect(heroAuraStep([14, 15, 15, 15, 15])).toBe(14)
  })

  it("is null when the lowest piece is +10 or lower", () => {
    expect(heroAuraStep([15, 15, 15, 15, 10])).toBeNull()
    expect(heroAuraStep([0, 0, 0, 0, 0])).toBeNull()
  })

  it("is null when any slot is empty", () => {
    expect(heroAuraStep([15, 15, 15, 15, null])).toBeNull()
    expect(heroAuraStep([null, null, null, null, null])).toBeNull()
  })

  it("is null for the wrong number of slots", () => {
    expect(heroAuraStep([15, 15, 15, 15])).toBeNull()
  })
})

describe("heroAuraStepFor", () => {
  const baseIds: Record<string, string> = {
    weapon: "dex_sword",
    armor: "plate_cuirass",
    helmet: "plate_helm",
    gloves: "plate_gauntlets",
    boots: "plate_greaves",
    amulet: "dex_amulet",
    ring: "dex_ring",
  }

  const buildAt = (slot: EquipSlot, level: number): Item => ({
    ...createItem({ id: toItemId(`aura-${slot}`), baseId: baseIds[slot] ?? "", rarity: "common" }),
    level,
  })

  const wear = (levels: Partial<Record<EquipSlot, number>>) => {
    const inventory: Item[] = []
    const equipped: Partial<Record<EquipSlot, Item["id"]>> = {}
    for (const [slot, level] of Object.entries(levels) as [EquipSlot, number][]) {
      const item = buildAt(slot, level)
      inventory.push(item)
      equipped[slot] = item.id
    }
    return { inventory, equipped }
  }

  const fiveAt = (level: number): Partial<Record<EquipSlot, number>> => ({
    weapon: level,
    armor: level,
    helmet: level,
    gloves: level,
    boots: level,
  })

  it("is the lowest level of the 5 class slots", () => {
    const { inventory, equipped } = wear({ ...fiveAt(15), helmet: 12 })
    expect(heroAuraStepFor(inventory, equipped)).toBe(12)
  })

  it("ignores the amulet and the rings at any level", () => {
    const withJewelry = wear({ ...fiveAt(11), amulet: 15, ring: 15 })
    expect(heroAuraStepFor(withJewelry.inventory, withJewelry.equipped)).toBe(11)
    const weakJewelry = wear({ ...fiveAt(15), amulet: 0, ring: 0 })
    expect(heroAuraStepFor(weakJewelry.inventory, weakJewelry.equipped)).toBe(15)
  })

  it("is null with an empty class slot", () => {
    const { inventory, equipped } = wear({ ...fiveAt(15), boots: 15 })
    delete equipped.boots
    expect(heroAuraStepFor(inventory, equipped)).toBeNull()
  })

  it("skips ids missing from the inventory", () => {
    const { inventory, equipped } = wear(fiveAt(15))
    const withoutGloves = inventory.filter((item) => item.slot !== "gloves")
    expect(heroAuraStepFor(withoutGloves, equipped)).toBeNull()
  })

  it("is null at +10", () => {
    const { inventory, equipped } = wear(fiveAt(10))
    expect(heroAuraStepFor(inventory, equipped)).toBeNull()
  })
})
