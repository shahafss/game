import { describe, expect, it } from "vitest"
import { heroDisplayName, itemDisplayName, slotDisplayName } from "@/data/displayNames"
import { EQUIP_SLOTS } from "@/types/item"

describe("itemDisplayName", () => {
  it("returns the catalog name of a known item", () => {
    expect(itemDisplayName("dex_sword")).toBe("Sword of Dexterity")
  })

  it("falls back to the id for an unknown item", () => {
    expect(itemDisplayName("not_in_catalog")).toBe("not_in_catalog")
  })
})

describe("slotDisplayName", () => {
  it("names all seven slots", () => {
    expect(EQUIP_SLOTS.map(slotDisplayName)).toEqual([
      "Weapon",
      "Armor",
      "Helmet",
      "Gloves",
      "Boots",
      "Amulet",
      "Ring",
    ])
  })
})

describe("heroDisplayName", () => {
  it("names the three heroes", () => {
    expect(heroDisplayName("warrior")).toBe("Warrior")
    expect(heroDisplayName("mage")).toBe("Mage")
    expect(heroDisplayName("archer")).toBe("Archer")
  })

  it("falls back to the id for an unknown hero", () => {
    expect(heroDisplayName("paladin")).toBe("paladin")
  })
})
