import { describe, expect, it } from "vitest"
import { resolveAppearanceItems } from "@/game/entities/playerAppearance"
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
