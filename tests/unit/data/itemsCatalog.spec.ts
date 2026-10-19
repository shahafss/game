import { describe, expect, it } from "vitest"
import { HERO_CONFIGS } from "@/data/heroes.config"
import {
  GEAR_THEME_HERO,
  HERO_GEAR_THEME,
  ITEM_CATALOG,
  WEAPON_TYPE_HERO,
  getItemClassHero,
} from "@/data/items.catalog"
import type { StatBlock, StatKey } from "@/types/character"
import { EQUIP_SLOTS } from "@/types/item"
import type { EquipSlot, GearTheme, ItemBase } from "@/types/item"

// Feature 008: the 21-item catalog in specs/008-gear-slots/contracts/gear-catalog.md.

const CATALOG_ORDER = [
  "dex_sword",
  "dex_bow",
  "dex_staff",
  "dex_vest",
  "dex_amulet",
  "dex_ring",
  "plate_cuirass",
  "cloth_robe",
  "plate_helm",
  "leather_cap",
  "cloth_hood",
  "plate_gauntlets",
  "leather_gloves",
  "cloth_wraps",
  "plate_greaves",
  "leather_boots",
  "cloth_sandals",
  "vitality_amulet",
  "fury_amulet",
  "might_ring",
  "reach_ring",
]

const ARMOR_LIKE_SLOTS: readonly EquipSlot[] = ["armor", "helmet", "gloves", "boots"]
const THEMES: readonly GearTheme[] = ["plate", "leather", "cloth"]

// Budget yardstick (research R4), used only inside this test:
// 1 point = 1 atk = 10 hp = 1 def = 5 moveSpeed = 0.05 attackSpeed = 0.02 critChance
//         = 0.1 critDmg = 10 pickupRadius.
const POINT_VALUE: Record<StatKey, number> = {
  atk: 1,
  hp: 10,
  def: 1,
  moveSpeed: 5,
  attackSpeed: 0.05,
  critChance: 0.02,
  critDmg: 0.1,
  pickupRadius: 10,
}

const budgetPoints = (stats: StatBlock): number =>
  (Object.keys(stats) as StatKey[]).reduce(
    (total, key) => total + (stats[key] ?? 0) / POINT_VALUE[key],
    0
  )

const EXPECTED_BUDGET: Record<EquipSlot, number> = {
  weapon: 17,
  armor: 10,
  helmet: 5,
  gloves: 5,
  boots: 5,
  amulet: 6,
  ring: 7,
}

const entries = (): ItemBase[] => Object.values(ITEM_CATALOG)
const entriesForSlot = (slot: EquipSlot): ItemBase[] =>
  entries().filter((base) => base.slot === slot)

describe("EQUIP_SLOTS", () => {
  it("lists the seven slots in the contract's order", () => {
    expect(EQUIP_SLOTS).toEqual(["weapon", "armor", "helmet", "gloves", "boots", "amulet", "ring"])
  })
})

describe("ITEM_CATALOG", () => {
  it("has exactly the 21 entries of the contract, in order", () => {
    // The order matters: rollBaseId picks by index over Object.keys (research R5).
    expect(Object.keys(ITEM_CATALOG)).toEqual(CATALOG_ORDER)
  })

  it("keys every entry by its own baseId", () => {
    for (const [key, base] of Object.entries(ITEM_CATALOG)) {
      expect(base.baseId).toBe(key)
    }
  })

  it.each(EQUIP_SLOTS)("has exactly three entries for the %s slot", (slot) => {
    expect(entriesForSlot(slot)).toHaveLength(3)
  })

  it("gives a theme to exactly the armor-like slots", () => {
    for (const base of entries()) {
      if (ARMOR_LIKE_SLOTS.includes(base.slot)) {
        expect(THEMES, base.baseId).toContain(base.theme)
      } else {
        expect(base.theme, base.baseId).toBeUndefined()
      }
    }
  })

  it.each(ARMOR_LIKE_SLOTS)("has one plate, one leather and one cloth entry for %s", (slot) => {
    const themes = entriesForSlot(slot)
      .map((base) => base.theme)
      .sort()
    expect(themes).toEqual(["cloth", "leather", "plate"])
  })

  it("gives a weaponType to exactly the weapons", () => {
    for (const base of entries()) {
      if (base.slot === "weapon") {
        expect(base.weaponType, base.baseId).toBeDefined()
      } else {
        expect(base.weaponType, base.baseId).toBeUndefined()
      }
    }
  })

  it("keeps the six existing entries (id, name, slot and base stats)", () => {
    expect(ITEM_CATALOG.dex_sword).toMatchObject({
      displayName: "Sword of Dexterity",
      slot: "weapon",
      baseStats: { atk: 12, attackSpeed: 0.25 },
    })
    expect(ITEM_CATALOG.dex_bow).toMatchObject({
      displayName: "Bow of Dexterity",
      slot: "weapon",
      baseStats: { atk: 12, attackSpeed: 0.25 },
    })
    expect(ITEM_CATALOG.dex_staff).toMatchObject({
      displayName: "Staff of Dexterity",
      slot: "weapon",
      baseStats: { atk: 12, attackSpeed: 0.25 },
    })
    expect(ITEM_CATALOG.dex_vest).toMatchObject({
      displayName: "Vest of Dexterity",
      slot: "armor",
      baseStats: { hp: 40, def: 4, attackSpeed: 0.1 },
    })
    expect(ITEM_CATALOG.dex_amulet).toMatchObject({
      displayName: "Amulet of Dexterity",
      slot: "amulet",
      baseStats: { moveSpeed: 15, attackSpeed: 0.15 },
    })
    expect(ITEM_CATALOG.dex_ring).toMatchObject({
      displayName: "Ring of Dexterity",
      slot: "ring",
      baseStats: { critChance: 0.1, attackSpeed: 0.1 },
    })
  })

  it("makes the Vest of Dexterity the leather armor", () => {
    expect(ITEM_CATALOG.dex_vest.theme).toBe("leather")
  })

  it("has the new entries' names, slots, themes and stats from the contract", () => {
    const expected: Record<string, [string, EquipSlot, GearTheme | undefined, StatBlock]> = {
      plate_cuirass: ["Plate Cuirass", "armor", "plate", { hp: 50, def: 5 }],
      cloth_robe: ["Cloth Robe", "armor", "cloth", { hp: 20, atk: 4, critChance: 0.08 }],
      plate_helm: ["Plate Helm", "helmet", "plate", { hp: 30, def: 2 }],
      leather_cap: [
        "Leather Cap",
        "helmet",
        "leather",
        { hp: 10, moveSpeed: 10, attackSpeed: 0.1 },
      ],
      cloth_hood: ["Cloth Hood", "helmet", "cloth", { atk: 3, critChance: 0.04 }],
      plate_gauntlets: ["Plate Gauntlets", "gloves", "plate", { hp: 10, atk: 2, def: 2 }],
      leather_gloves: ["Leather Gloves", "gloves", "leather", { moveSpeed: 10, attackSpeed: 0.15 }],
      cloth_wraps: ["Cloth Wraps", "gloves", "cloth", { atk: 2, critChance: 0.04, critDmg: 0.1 }],
      plate_greaves: ["Plate Greaves", "boots", "plate", { hp: 20, def: 3 }],
      leather_boots: ["Leather Boots", "boots", "leather", { moveSpeed: 20, attackSpeed: 0.05 }],
      cloth_sandals: ["Cloth Sandals", "boots", "cloth", { atk: 2, moveSpeed: 10, critDmg: 0.1 }],
      vitality_amulet: ["Amulet of Vitality", "amulet", undefined, { hp: 40, def: 2 }],
      fury_amulet: ["Amulet of Fury", "amulet", undefined, { atk: 3, critDmg: 0.3 }],
      might_ring: ["Ring of Might", "ring", undefined, { atk: 5, hp: 20 }],
      reach_ring: ["Ring of Reach", "ring", undefined, { def: 2, moveSpeed: 10, pickupRadius: 30 }],
    }

    for (const [baseId, [displayName, slot, theme, baseStats]] of Object.entries(expected)) {
      const base = ITEM_CATALOG[baseId]
      expect(base, baseId).toBeDefined()
      expect(base.displayName, baseId).toBe(displayName)
      expect(base.slot, baseId).toBe(slot)
      expect(base.theme, baseId).toBe(theme)
      expect(base.baseStats, baseId).toEqual(baseStats)
    }
  })

  it("keeps every entry's budget points per slot within 0.5 of the target (research R4)", () => {
    for (const base of entries()) {
      const points = budgetPoints(base.baseStats)
      expect(Math.abs(points - EXPECTED_BUDGET[base.slot]), base.baseId).toBeLessThanOrEqual(0.5)
    }
  })
})

describe("GEAR_THEME_HERO", () => {
  it("maps plate to warrior, leather to archer and cloth to mage", () => {
    expect(GEAR_THEME_HERO).toEqual({ plate: "warrior", leather: "archer", cloth: "mage" })
  })

  it("maps every theme to a hero in HERO_CONFIGS", () => {
    const heroIds = HERO_CONFIGS.map((hero) => hero.id)
    for (const heroId of Object.values(GEAR_THEME_HERO)) {
      expect(heroIds).toContain(heroId)
    }
  })
})

// Feature 009: the class of every item (research R2, contracts/class-sets.md "Item class").
describe("WEAPON_TYPE_HERO", () => {
  it("maps sword to warrior, bow to archer and staff to mage, and has no entry for none", () => {
    expect(WEAPON_TYPE_HERO).toEqual({ sword: "warrior", bow: "archer", staff: "mage" })
    expect(WEAPON_TYPE_HERO.none).toBeUndefined()
    expect("none" in WEAPON_TYPE_HERO).toBe(false)
  })

  it("is frozen", () => {
    expect(Object.isFrozen(WEAPON_TYPE_HERO)).toBe(true)
  })
})

describe("HERO_GEAR_THEME", () => {
  it("maps warrior to plate, archer to leather and mage to cloth", () => {
    expect(HERO_GEAR_THEME).toEqual({ warrior: "plate", archer: "leather", mage: "cloth" })
  })

  it("is the exact inverse of GEAR_THEME_HERO", () => {
    const inverse = Object.fromEntries(
      Object.entries(GEAR_THEME_HERO).map(([theme, heroId]) => [heroId, theme])
    )
    expect(HERO_GEAR_THEME).toEqual(inverse)
  })

  it("is frozen", () => {
    expect(Object.isFrozen(HERO_GEAR_THEME)).toBe(true)
  })
})

describe("getItemClassHero", () => {
  it("gives the hero of the theme or weapon type for all 21 catalog entries, none for jewelry", () => {
    const entries = Object.values(ITEM_CATALOG)
    expect(entries).toHaveLength(21)
    for (const base of entries) {
      let expected: string | undefined
      if (base.slot === "amulet" || base.slot === "ring") expected = undefined
      else if (base.slot === "weapon") expected = WEAPON_TYPE_HERO[base.weaponType ?? "none"]
      else expected = base.theme ? GEAR_THEME_HERO[base.theme] : undefined
      expect(getItemClassHero(base.baseId), base.baseId).toBe(expected)
    }
  })

  it("returns the expected hero for known items", () => {
    expect(getItemClassHero("dex_sword")).toBe("warrior")
    expect(getItemClassHero("dex_bow")).toBe("archer")
    expect(getItemClassHero("dex_staff")).toBe("mage")
    expect(getItemClassHero("plate_helm")).toBe("warrior")
    expect(getItemClassHero("leather_boots")).toBe("archer")
    expect(getItemClassHero("cloth_robe")).toBe("mage")
  })

  it("returns undefined for the six amulets and rings", () => {
    const jewelry = Object.values(ITEM_CATALOG).filter(
      (base) => base.slot === "amulet" || base.slot === "ring"
    )
    expect(jewelry).toHaveLength(6)
    for (const base of jewelry) expect(getItemClassHero(base.baseId), base.baseId).toBeUndefined()
  })

  it("returns undefined for an unknown base id", () => {
    expect(getItemClassHero("no_such_item")).toBeUndefined()
  })
})
