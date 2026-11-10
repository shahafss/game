import { describe, it, expect } from "vitest"
import { getClassLockLine, getGearThemeLine } from "@/components/meta/gearThemeLine"
import { listItemBases } from "@/data/items.catalog"
import { HERO_CONFIGS } from "@/data/heroes.config"

const jewelryBaseIds = listItemBases()
  .filter((base) => base.slot === "amulet" || base.slot === "ring")
  .map((base) => base.baseId)

describe("getGearThemeLine", () => {
  it.each<[string, string]>([
    ["dex_sword", "Sword · Warrior weapon"],
    ["dex_staff", "Staff · Mage weapon"],
    ["dex_bow", "Bow · Archer weapon"],
    ["plate_helm", "Plate · Warrior gear"],
    ["dex_vest", "Leather · Archer gear"],
    ["cloth_robe", "Cloth · Mage gear"],
  ])("gives %s the line %s", (baseId, expectedLine) => {
    expect(getGearThemeLine(baseId)).toBe(expectedLine)
  })

  it.each([...jewelryBaseIds, "not_in_catalog"])("gives %s no line", (baseId) => {
    expect(getGearThemeLine(baseId)).toBeUndefined()
  })
})

describe("getClassLockLine", () => {
  it.each<[string, string, string]>([
    ["cloth_hood", "warrior", "Can be equipped by Mage only"],
    ["dex_bow", "mage", "Can be equipped by Archer only"],
    ["plate_helm", "archer", "Can be equipped by Warrior only"],
  ])("locks %s for %s", (baseId, heroId, expectedLine) => {
    expect(getClassLockLine(baseId, heroId)).toBe(expectedLine)
  })

  it.each<[string, string]>([
    ["plate_helm", "warrior"],
    ["dex_sword", "warrior"],
    ["cloth_hood", "mage"],
    ["not_in_catalog", "archer"],
  ])("gives no lock line for %s on %s", (baseId, heroId) => {
    expect(getClassLockLine(baseId, heroId)).toBeUndefined()
  })

  it("gives no lock line for any jewelry base on any hero", () => {
    expect(jewelryBaseIds.length).toBe(6)
    for (const baseId of jewelryBaseIds) {
      for (const hero of HERO_CONFIGS) {
        expect(getClassLockLine(baseId, hero.id)).toBeUndefined()
      }
    }
  })
})
