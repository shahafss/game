import { describe, expect, it } from "vitest"
// Moved from useGameState.ts equipItem / unequipSlot (feature 007 T009). The expectations were
// written against the old code and kept unchanged.
import { applyEquip, applyUnequip, canHeroEquip, pickerItemsFor } from "@/data/equipment.rules"
import { HERO_CONFIGS } from "@/data/heroes.config"
import { getItemClassHero, listItemBases } from "@/data/items.catalog"
import type { HeroEquipment } from "@/data/equipment.rules"
import { toItemId } from "@/types/ids"
import type { EquipSlot } from "@/types/item"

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

// Guarding (feature 008, T009): the rules are slot-generic, so the new slots work at once.
describe.each<EquipSlot>(["helmet", "gloves", "boots"])("the %s slot", (slot) => {
  const WORN = toItemId(`${slot}-worn`)
  const OTHER = toItemId(`${slot}-other`)

  it("equips an item into the empty slot and keeps the hero's other slots", () => {
    expect(applyEquip({ warrior: { armor: VEST } }, WORN, "warrior", slot)).toEqual({
      warrior: { armor: VEST, [slot]: WORN },
    })
  })

  it("replaces the hero's current item in the slot", () => {
    expect(applyEquip({ warrior: { [slot]: WORN } }, OTHER, "warrior", slot)).toEqual({
      warrior: { [slot]: OTHER },
    })
  })

  it("moves the item from another hero", () => {
    expect(applyEquip({ mage: { [slot]: WORN } }, WORN, "warrior", slot)).toEqual({
      mage: {},
      warrior: { [slot]: WORN },
    })
  })

  it("unequips and keeps the hero's other slots", () => {
    expect(applyUnequip({ warrior: { [slot]: WORN, armor: VEST } }, "warrior", slot)).toEqual({
      warrior: { armor: VEST },
    })
  })

  it("is a no-op to unequip an empty slot", () => {
    expect(applyUnequip({ warrior: { armor: VEST } }, "warrior", slot)).toEqual({
      warrior: { armor: VEST },
    })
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

// Feature 031 T002: the shared equip-eligibility rule (research R2, R6).
describe("canHeroEquip", () => {
  const heroIds = HERO_CONFIGS.map((hero) => hero.id)

  it("matches the item class for every hero and every catalog base", () => {
    expect(heroIds.length).toBeGreaterThan(0)
    for (const heroId of heroIds) {
      for (const base of listItemBases()) {
        const classHero = getItemClassHero(base.baseId)
        expect(canHeroEquip(heroId, base.baseId), `${heroId} / ${base.baseId}`).toBe(
          classHero === undefined || classHero === heroId
        )
      }
    }
  })

  it.each([
    ["warrior", "dex_sword", true],
    ["warrior", "plate_helm", true],
    ["warrior", "dex_ring", true],
    ["warrior", "fury_amulet", true],
    ["warrior", "dex_bow", false],
    ["warrior", "dex_staff", false],
    ["warrior", "leather_cap", false],
    ["warrior", "cloth_robe", false],
    ["mage", "cloth_hood", true],
    ["mage", "plate_greaves", false],
    ["archer", "dex_vest", true],
    ["warrior", "no_such_base", true],
    ["mage", "no_such_base", true],
    ["archer", "no_such_base", true],
  ])("%s + %s -> %s", (heroId, baseId, expected) => {
    expect(canHeroEquip(heroId, baseId)).toBe(expected)
  })

  it("refuses exactly six hero/weapon pairs and never refuses jewelry", () => {
    const weapons = listItemBases().filter((base) => base.slot === "weapon")
    let refused = 0
    for (const heroId of heroIds) {
      for (const weapon of weapons) {
        if (!canHeroEquip(heroId, weapon.baseId)) refused += 1
      }
      for (const base of listItemBases()) {
        if (base.slot === "amulet" || base.slot === "ring") {
          expect(canHeroEquip(heroId, base.baseId), `${heroId} / ${base.baseId}`).toBe(true)
        }
      }
    }
    expect(refused).toBe(6)
  })
})

describe("pickerItemsFor", () => {
  const make = (id: string, baseId: string) => ({ id: toItemId(id), baseId })
  const sword = make("a", "dex_sword")
  const bow = make("b", "dex_bow")
  const staff = make("c", "dex_staff")
  const items = [sword, bow, staff]

  it("returns the eligible items in input order, as a new array", () => {
    const result = pickerItemsFor(items, "warrior", undefined)

    expect(result).toEqual([sword])
    expect(result).not.toBe(items)
  })

  it("keeps the equipped item even when it is wrong-class, in input order", () => {
    expect(pickerItemsFor(items, "warrior", bow.id)).toEqual([sword, bow])
    expect(pickerItemsFor(items, "archer", sword.id)).toEqual([sword, bow])
  })

  it("does not change its input", () => {
    const frozen = Object.freeze([...items])

    expect(() => pickerItemsFor(frozen, "mage", undefined)).not.toThrow()
    expect(frozen).toEqual(items)
  })
})
