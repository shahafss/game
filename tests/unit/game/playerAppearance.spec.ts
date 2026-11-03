import { describe, expect, it } from "vitest"
import {
  auraKeyFor,
  heroItemGlowKey,
  resolveAppearanceItems,
} from "@/game/entities/playerAppearance"
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"

const buildItemForSlot = (slot: EquipSlot): Item => {
  const baseId = Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === slot)
  return createItem({ id: toItemId(`item-${slot}`), baseId: baseId ?? "", rarity: "rare" })
}

const snapshotWith = (...slots: EquipSlot[]) => {
  const inventory = slots.map(buildItemForSlot)
  const equipped: Partial<Record<EquipSlot, Item["id"]>> = {}
  for (const item of inventory) equipped[item.slot] = item.id
  return { inventory, equipped }
}

// Feature 017 T019 (research R7): the hero's gear is drawn from looks (heroLooks), so
// resolveAppearanceItems keeps only the weapon and the armor, which the outline key needs. The
// layer mapping of feature 008 (helmet to head, boots to boots) is gone with the shape layers.

describe("resolveAppearanceItems", () => {
  it("maps the weapon and the armor to their own entries", () => {
    const resolved = resolveAppearanceItems(snapshotWith("weapon", "armor"))

    expect(resolved.weapon?.slot).toBe("weapon")
    expect(resolved.armor?.slot).toBe("armor")
  })

  it("has no entry for the other slots", () => {
    const resolved = resolveAppearanceItems(
      snapshotWith("helmet", "gloves", "boots", "amulet", "ring")
    )

    expect(resolved).toEqual({ weapon: null, armor: null })
  })

  it("gives nothing for an empty loadout", () => {
    expect(resolveAppearanceItems({ inventory: [], equipped: {} })).toEqual({
      weapon: null,
      armor: null,
    })
  })

  it("gives nothing for an equipped id that is not in the inventory", () => {
    const resolved = resolveAppearanceItems({
      inventory: [],
      equipped: { weapon: toItemId("gone"), armor: toItemId("gone-too") },
    })

    expect(resolved).toEqual({ weapon: null, armor: null })
  })
})

// Feature 010 T018 (research R12): the run rebuilds the weapon and armor outline only when this
// key changes. It replaces armorGlowKey, which covered the armor alone: since R12 the weapon
// glows too, so the key has to encode both steps.
describe("heroItemGlowKey", () => {
  const withLevel = (slot: EquipSlot, level: number, id?: string): Item =>
    ({ ...buildItemForSlot(slot), id: toItemId(id ?? `item-${slot}`), level }) as Item
  const weaponAt = (level: number, id?: string): Item => withLevel("weapon", level, id)
  const armorAt = (level: number, id?: string): Item => withLevel("armor", level, id)

  it("is empty when both are missing", () => {
    expect(heroItemGlowKey(null, null)).toBe("")
  })

  it("is empty when both are at +0 to +5", () => {
    for (const level of [0, 1, 2, 3, 4, 5]) {
      expect(heroItemGlowKey(weaponAt(level), armorAt(level))).toBe("")
      expect(heroItemGlowKey(weaponAt(level), null)).toBe("")
      expect(heroItemGlowKey(null, armorAt(level))).toBe("")
    }
  })

  it("is not empty when only one of the two glows", () => {
    expect(heroItemGlowKey(weaponAt(6), null)).not.toBe("")
    expect(heroItemGlowKey(null, armorAt(6))).not.toBe("")
    expect(heroItemGlowKey(weaponAt(15), armorAt(5))).not.toBe("")
  })

  it("differs for every pair of (weapon step, armor step)", () => {
    const steps = [0, 5, 6, 7, 10, 13, 15]
    const keys = new Set<string>()
    let tried = 0
    for (const weaponLevel of steps) {
      for (const armorLevel of steps) {
        keys.add(heroItemGlowKey(weaponAt(weaponLevel), armorAt(armorLevel)))
        tried++
      }
    }
    // +0 and +5 are both "no glow", so the two share one key per slot: 6 distinct states a side.
    expect(tried).toBe(49)
    expect(keys.size).toBe(36)
  })

  it("tells a weapon at +13 with armor at +5 from a weapon at +5 with armor at +13", () => {
    expect(heroItemGlowKey(weaponAt(13), armorAt(5))).not.toBe(
      heroItemGlowKey(weaponAt(5), armorAt(13))
    )
  })

  it("is the same for two weapons of one type at the same levels with different ids or rarity", () => {
    const sameTypeWeapon = {
      ...createItem({ id: toItemId("another"), baseId: "dex_sword", rarity: "epic" }),
      level: 9,
    } as Item
    expect(heroItemGlowKey(weaponAt(9, "first"), armorAt(8, "x"))).toBe(
      heroItemGlowKey(sameTypeWeapon, armorAt(8, "y"))
    )
  })

  // Feature 017 T034 (research R17): while the weapon glows, the key holds its type, so a swap of
  // sword for bow at the same step rebuilds the outline for the new art.
  describe("the weapon type (feature 017)", () => {
    const weaponOf = (baseId: string, level: number): Item =>
      ({
        ...createItem({ id: toItemId(`w-${baseId}`), baseId, rarity: "rare" }),
        level,
      }) as Item

    it("includes the type only while the weapon glows", () => {
      expect(heroItemGlowKey(weaponOf("dex_bow", 9), armorAt(0))).toBe("w:bow:9|a:0")
      expect(heroItemGlowKey(weaponOf("dex_staff", 6), armorAt(7))).toBe("w:staff:6|a:7")
      expect(heroItemGlowKey(weaponOf("dex_sword", 3), armorAt(7))).toBe("w:0|a:7")
    })

    it("changes when a sword is swapped for a bow at the same step", () => {
      expect(heroItemGlowKey(weaponOf("dex_sword", 9), null)).not.toBe(
        heroItemGlowKey(weaponOf("dex_bow", 9), null)
      )
    })

    it("stays empty when neither item glows, whatever the weapon type", () => {
      expect(heroItemGlowKey(weaponOf("dex_bow", 4), armorAt(2))).toBe("")
    })
  })
})

// Feature 010 T014 (FR-015): the dirty key of the hero aura follows only the aura step.
describe("auraKeyFor", () => {
  const classBaseIds: Partial<Record<EquipSlot, string>> = {
    weapon: "dex_sword",
    helmet: "plate_helm",
    gloves: "plate_gauntlets",
    boots: "plate_greaves",
    armor: "plate_cuirass",
  }

  const fiveAt = (level: number, idSuffix = "a") => {
    const inventory: Item[] = []
    const equipped: Partial<Record<EquipSlot, Item["id"]>> = {}
    for (const [slot, baseId] of Object.entries(classBaseIds) as [EquipSlot, string][]) {
      const item = {
        ...createItem({ id: toItemId(`${slot}-${idSuffix}`), baseId, rarity: "common" }),
        level,
      }
      inventory.push(item)
      equipped[slot] = item.id
    }
    return { inventory, equipped }
  }

  it("is empty without an aura", () => {
    expect(auraKeyFor({ inventory: [], equipped: {} })).toBe("")
    expect(auraKeyFor(fiveAt(10))).toBe("")
  })

  it("is not empty with an aura and differs per step", () => {
    const keys = [11, 12, 13, 14, 15].map((level) => auraKeyFor(fiveAt(level)))
    expect(keys.every((key) => key !== "")).toBe(true)
    expect(new Set(keys).size).toBe(5)
  })

  it("does not change when other items reach the same step", () => {
    expect(auraKeyFor(fiveAt(13, "a"))).toBe(auraKeyFor(fiveAt(13, "b")))
  })
})
