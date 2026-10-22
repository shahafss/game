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

// Feature 008 T011 (research R7): the hero's head layer follows the helmet slot and the boots
// layer follows the boots slot. Amulet, ring and gloves drive no layer.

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

describe("resolveAppearanceItems", () => {
  it("maps the helmet to the head layer", () => {
    const resolved = resolveAppearanceItems(snapshotWith("helmet"))

    expect(resolved.head?.slot).toBe("helmet")
    expect(resolved.boots).toBeNull()
  })

  it("maps the boots to the boots layer", () => {
    const resolved = resolveAppearanceItems(snapshotWith("boots"))

    expect(resolved.boots?.slot).toBe("boots")
    expect(resolved.head).toBeNull()
  })

  it("maps the weapon and the armor to their own entries", () => {
    const resolved = resolveAppearanceItems(snapshotWith("weapon", "armor"))

    expect(resolved.weapon?.slot).toBe("weapon")
    expect(resolved.armor?.slot).toBe("armor")
  })

  it("drives no head or boots layer from an amulet, a ring or gloves", () => {
    const resolved = resolveAppearanceItems(snapshotWith("amulet", "ring", "gloves"))

    expect(resolved).toEqual({ weapon: null, armor: null, head: null, boots: null })
  })

  it("gives nothing for an empty loadout", () => {
    expect(resolveAppearanceItems({ inventory: [], equipped: {} })).toEqual({
      weapon: null,
      armor: null,
      head: null,
      boots: null,
    })
  })

  it("gives nothing for an equipped id that is not in the inventory", () => {
    const resolved = resolveAppearanceItems({
      inventory: [],
      equipped: { helmet: toItemId("gone"), boots: toItemId("gone-too") },
    })

    expect(resolved.head).toBeNull()
    expect(resolved.boots).toBeNull()
  })

  it("fills all four entries when all seven slots are worn", () => {
    const resolved = resolveAppearanceItems(
      snapshotWith("weapon", "armor", "helmet", "gloves", "boots", "amulet", "ring")
    )

    expect(resolved.weapon?.slot).toBe("weapon")
    expect(resolved.armor?.slot).toBe("armor")
    expect(resolved.head?.slot).toBe("helmet")
    expect(resolved.boots?.slot).toBe("boots")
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

  it("is the same for two items at the same levels with different ids or base ids", () => {
    const otherWeaponBase = Object.keys(ITEM_CATALOG).filter(
      (key) => ITEM_CATALOG[key].slot === "weapon"
    )[1]
    const otherWeapon = {
      ...createItem({ id: toItemId("another"), baseId: otherWeaponBase, rarity: "epic" }),
      level: 9,
    } as Item
    expect(heroItemGlowKey(weaponAt(9, "first"), armorAt(8, "x"))).toBe(
      heroItemGlowKey(otherWeapon, armorAt(8, "y"))
    )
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
