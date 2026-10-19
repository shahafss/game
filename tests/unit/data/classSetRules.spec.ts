import { describe, expect, it } from "vitest"
import {
  CLASS_SET_SLOTS,
  CLASS_SET_TIERS,
  classSetBonusFor,
  countClassSetPieces,
  nextClassSetTier,
  nextTierIn,
} from "@/data/classSet.rules"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { ItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"

// Feature 009 T003: the set rule (research R3, data-model.md "Class set").

const make = (baseId: string): Item =>
  createItem({ id: toItemId(`id-${baseId}`), baseId, rarity: "common" })

type Equipped = Partial<Record<EquipSlot, ItemId>>

const equip = (baseIds: Partial<Record<EquipSlot, string>>) => {
  const inventory: Item[] = []
  const equipped: Equipped = {}
  for (const [slot, baseId] of Object.entries(baseIds) as [EquipSlot, string][]) {
    const item = make(baseId)
    inventory.push(item)
    equipped[slot] = item.id
  }
  return { inventory, equipped }
}

// Own-class pieces in the order they are added to reach a count of 0..5.
const SETS: Record<string, readonly [EquipSlot, string][]> = {
  warrior: [
    ["weapon", "dex_sword"],
    ["armor", "plate_cuirass"],
    ["helmet", "plate_helm"],
    ["gloves", "plate_gauntlets"],
    ["boots", "plate_greaves"],
  ],
  archer: [
    ["weapon", "dex_bow"],
    ["armor", "dex_vest"],
    ["helmet", "leather_cap"],
    ["gloves", "leather_gloves"],
    ["boots", "leather_boots"],
  ],
  mage: [
    ["weapon", "dex_staff"],
    ["armor", "cloth_robe"],
    ["helmet", "cloth_hood"],
    ["gloves", "cloth_wraps"],
    ["boots", "cloth_sandals"],
  ],
}

describe("tables", () => {
  it("lists the five set slots and the tiers, highest first", () => {
    expect(CLASS_SET_SLOTS).toEqual(["weapon", "armor", "helmet", "gloves", "boots"])
    expect(CLASS_SET_TIERS).toEqual([
      { pieces: 5, bonus: 0.3 },
      { pieces: 4, bonus: 0.2 },
      { pieces: 2, bonus: 0.1 },
    ])
  })
})

describe("countClassSetPieces", () => {
  for (const heroId of Object.keys(SETS)) {
    it(`counts 0 to 5 own-class pieces for the ${heroId}`, () => {
      for (let count = 0; count <= 5; count++) {
        const worn = Object.fromEntries(SETS[heroId].slice(0, count)) as Partial<
          Record<EquipSlot, string>
        >
        const { inventory, equipped } = equip(worn)
        expect(countClassSetPieces(heroId, inventory, equipped), `${heroId} ${count}`).toBe(count)
      }
    })
  }

  it("counts the same five plate pieces as 5 for the warrior and 0 for the archer and the mage", () => {
    const { inventory, equipped } = equip(Object.fromEntries(SETS.warrior))
    expect(countClassSetPieces("warrior", inventory, equipped)).toBe(5)
    expect(countClassSetPieces("archer", inventory, equipped)).toBe(0)
    expect(countClassSetPieces("mage", inventory, equipped)).toBe(0)
  })

  it("never counts a worn amulet or ring", () => {
    const base = Object.fromEntries(SETS.warrior.slice(0, 2))
    const plain = equip(base)
    const withJewelry = equip({ ...base, amulet: "vitality_amulet", ring: "might_ring" })
    expect(countClassSetPieces("warrior", plain.inventory, plain.equipped)).toBe(2)
    expect(countClassSetPieces("warrior", withJewelry.inventory, withJewelry.equipped)).toBe(2)
    const onlyJewelry = equip({ amulet: "dex_amulet", ring: "dex_ring" })
    for (const heroId of Object.keys(SETS)) {
      expect(countClassSetPieces(heroId, onlyJewelry.inventory, onlyJewelry.equipped)).toBe(0)
    }
  })

  it("counts other-class pieces for nobody but their own hero", () => {
    const { inventory, equipped } = equip({ armor: "cloth_robe", helmet: "leather_cap" })
    expect(countClassSetPieces("warrior", inventory, equipped)).toBe(0)
    expect(countClassSetPieces("archer", inventory, equipped)).toBe(1)
    expect(countClassSetPieces("mage", inventory, equipped)).toBe(1)
  })

  it("skips equipped ids that are missing from the inventory", () => {
    const { inventory, equipped } = equip({ weapon: "dex_sword", helmet: "plate_helm" })
    equipped.armor = toItemId("ghost")
    expect(countClassSetPieces("warrior", inventory, equipped)).toBe(2)
  })
})

describe("classSetBonusFor", () => {
  it("is 0 below 2, 0.1 at 2-3, 0.2 at 4 and 0.3 at 5", () => {
    expect([0, 1, 2, 3, 4, 5].map(classSetBonusFor)).toEqual([0, 0, 0.1, 0.1, 0.2, 0.3])
  })
})

describe("nextClassSetTier", () => {
  it("is the lowest tier above the count, none at 5", () => {
    const two = { pieces: 2, bonus: 0.1 }
    const four = { pieces: 4, bonus: 0.2 }
    const five = { pieces: 5, bonus: 0.3 }
    expect([0, 1, 2, 3, 4, 5].map(nextClassSetTier)).toEqual([
      two,
      two,
      four,
      four,
      five,
      undefined,
    ])
  })

  it("does not depend on the order of the tier list", () => {
    const reversed = [...CLASS_SET_TIERS].reverse()
    const shuffled = [CLASS_SET_TIERS[1], CLASS_SET_TIERS[2], CLASS_SET_TIERS[0]]
    for (const count of [0, 1, 2, 3, 4, 5]) {
      const expected = nextClassSetTier(count)
      expect(nextTierIn(reversed, count)).toEqual(expected)
      expect(nextTierIn(shuffled, count)).toEqual(expected)
    }
  })
})
