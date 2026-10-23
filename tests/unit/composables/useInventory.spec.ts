import { beforeEach, describe, expect, it } from "vitest"
import { computeItemPower, useInventory } from "@/composables/useInventory"
import { toMaterialStacks } from "@/data/materials.rules"
import { useGameState } from "@/composables/useGameState"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { EQUIP_SLOTS } from "@/types/item"
import type { EquipSlot, Item } from "@/types/item"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

const BASE_ID_BY_SLOT: Record<EquipSlot, string> = {
  weapon: "dex_sword",
  armor: "plate_cuirass",
  helmet: "plate_helm",
  gloves: "leather_gloves",
  boots: "cloth_sandals",
  amulet: "dex_amulet",
  ring: "dex_ring",
}

const itemOfEverySlot: Item[] = EQUIP_SLOTS.map((slot) =>
  createItem({ id: toItemId(`item-${slot}`), baseId: BASE_ID_BY_SLOT[slot], rarity: "common" })
)

// Feature 012 T010 (FR-010, research R12): the All/Weapon/Armor/Jewelry filter is replaced by two
// tabs, Gear and Materials. The Gear tab lists every slot; the Materials tab lists the stacks.

describe("useInventory tabs", () => {
  beforeEach(() => {
    resetPlayerState()
    seedPlayerState({ inventory: itemOfEverySlot })
  })

  it("starts on the gear tab and switches with setTab", () => {
    const inventory = useInventory()

    expect(inventory.tab.value).toBe("gear")
    inventory.setTab("materials")
    expect(inventory.tab.value).toBe("materials")
  })

  it("lists every gear slot, amulets and rings included", () => {
    const inventory = useInventory()

    expect(inventory.sortedItems.value.map((item) => item.slot).sort()).toEqual(
      [...EQUIP_SLOTS].sort()
    )
  })

  it("no longer offers the slot filter", () => {
    const inventory = useInventory() as unknown as Record<string, unknown>

    expect(inventory.filter).toBeUndefined()
    expect(inventory.setFilter).toBeUndefined()
    expect(inventory.filteredItems).toBeUndefined()
  })

  it("sorts by power, and by level on request", () => {
    // Opposite orders: the epic item has more power, the common item has the higher level.
    const stronger = createItem({ id: toItemId("stronger"), baseId: "dex_sword", rarity: "epic" })
    const higherLevel = {
      ...createItem({ id: toItemId("higher-level"), baseId: "dex_sword", rarity: "common" }),
      level: 5,
    }
    expect(computeItemPower(stronger)).toBeGreaterThan(computeItemPower(higherLevel))
    expect(higherLevel.level).toBeGreaterThan(stronger.level)
    seedPlayerState({ inventory: [higherLevel, stronger] })
    const inventory = useInventory()

    expect(inventory.sortedItems.value.map((item) => item.id)).toEqual(["stronger", "higher-level"])
    inventory.setSort("level")
    expect(inventory.sortedItems.value.map((item) => item.id)).toEqual(["higher-level", "stronger"])
    inventory.setSort("power")
    expect(inventory.sortedItems.value.map((item) => item.id)).toEqual(["stronger", "higher-level"])
  })

  it("materialStacks equals toMaterialStacks of the materials and recomputes only when they change", () => {
    const game = useGameState()
    seedPlayerState({ materials: { scroll_low: 7, enhancement_stone: 2 } })
    const inventory = useInventory()

    expect(inventory.materialStacks.value).toEqual(toMaterialStacks(game.state.materials))
    const firstResult = inventory.materialStacks.value

    // A change elsewhere (gold) leaves the cached array alone.
    seedPlayerState({ gold: 50, materials: { scroll_low: 7, enhancement_stone: 2 } })
    expect(inventory.materialStacks.value).toBe(firstResult)

    seedPlayerState({ materials: { scroll_low: 8, enhancement_stone: 2 } })
    expect(inventory.materialStacks.value).not.toBe(firstResult)
    expect(inventory.materialStacks.value).toEqual(toMaterialStacks(game.state.materials))
  })
})

describe("useInventory itemsForSlot", () => {
  beforeEach(() => {
    resetPlayerState()
    seedPlayerState({ inventory: itemOfEverySlot })
  })

  it("itemsForSlot returns only the items of that slot", () => {
    const { itemsForSlot } = useInventory()

    expect(itemsForSlot("gloves").map((item) => item.baseId)).toEqual(["leather_gloves"])
    EQUIP_SLOTS.forEach((slot) => {
      expect(itemsForSlot(slot).map((item) => item.slot)).toEqual([slot])
    })
  })
})
