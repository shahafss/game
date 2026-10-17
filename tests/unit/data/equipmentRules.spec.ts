import { describe, expect, it } from "vitest"
// Moved from useGameState.ts equipItem / unequipSlot (feature 007 T009). The expectations were
// written against the old code and kept unchanged.
import { applyEquip, applyUnequip } from "@/data/equipment.rules"
import type { HeroEquipment } from "@/data/equipment.rules"
import { toItemId } from "@/types/ids"

const SWORD = toItemId("sword")
const BOW = toItemId("bow")
const VEST = toItemId("vest")
const RING = toItemId("ring")

// Balance lock (SC-006): today's transfer behaviour.
describe("equip", () => {
  it("equips an item into an empty slot", () => {
    expect(applyEquip({}, SWORD, "warrior", "weapon")).toEqual({ warrior: { weapon: SWORD } })
  })

  it("replaces the hero's current item in that slot (the old one is simply unequipped)", () => {
    const result = applyEquip({ warrior: { weapon: SWORD } }, BOW, "warrior", "weapon")
    expect(result).toEqual({ warrior: { weapon: BOW } })
  })

  it("keeps the hero's other slots", () => {
    const result = applyEquip({ warrior: { armor: VEST } }, SWORD, "warrior", "weapon")
    expect(result).toEqual({ warrior: { armor: VEST, weapon: SWORD } })
  })

  it("moves an item from another hero, leaving that hero's other slots", () => {
    const result = applyEquip({ mage: { weapon: SWORD, ring: RING } }, SWORD, "warrior", "weapon")
    expect(result).toEqual({ mage: { ring: RING }, warrior: { weapon: SWORD } })
  })

  it("moves an item from another hero and replaces the receiver's item in that slot", () => {
    const result = applyEquip(
      { mage: { weapon: SWORD }, warrior: { weapon: BOW } },
      SWORD,
      "warrior",
      "weapon"
    )
    expect(result).toEqual({ mage: {}, warrior: { weapon: SWORD } })
  })

  it("changes nothing when the item is already in that slot", () => {
    const result = applyEquip({ warrior: { weapon: SWORD } }, SWORD, "warrior", "weapon")
    expect(result).toEqual({ warrior: { weapon: SWORD } })
  })
})

describe("unequip", () => {
  it("clears the slot and keeps the hero's other slots", () => {
    const result = applyUnequip({ warrior: { weapon: SWORD, armor: VEST } }, "warrior", "weapon")
    expect(result).toEqual({ warrior: { armor: VEST } })
  })

  it("is a no-op for an empty slot", () => {
    const result = applyUnequip({ warrior: { armor: VEST } }, "warrior", "weapon")
    expect(result).toEqual({ warrior: { armor: VEST } })
  })

  it("is a no-op for a hero with no equipment", () => {
    expect(applyUnequip({ mage: { weapon: SWORD } }, "warrior", "weapon")).toEqual({
      mage: { weapon: SWORD },
    })
  })

  it("leaves other heroes alone", () => {
    const result = applyUnequip(
      { mage: { weapon: BOW }, warrior: { weapon: SWORD } },
      "warrior",
      "weapon"
    )
    expect(result).toEqual({ mage: { weapon: BOW }, warrior: {} })
  })
})

describe("equipment rules are pure", () => {
  const deepFreeze = <T extends object>(value: T): T => {
    for (const inner of Object.values(value)) {
      if (typeof inner === "object" && inner !== null) deepFreeze(inner)
    }
    return Object.freeze(value)
  }

  it("does not change the equipment it is given", () => {
    const equipment: HeroEquipment = deepFreeze({
      mage: { weapon: SWORD, ring: RING },
      warrior: { weapon: BOW, armor: VEST },
    })

    expect(() => applyEquip(equipment, SWORD, "warrior", "weapon")).not.toThrow()
    expect(() => applyUnequip(equipment, "warrior", "armor")).not.toThrow()
    expect(equipment.mage).toEqual({ weapon: SWORD, ring: RING })
    expect(equipment.warrior).toEqual({ weapon: BOW, armor: VEST })
  })
})
