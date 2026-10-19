import { beforeEach, describe, expect, it } from "vitest"
import { useInventory } from "@/composables/useInventory"
import type { InventoryFilter } from "@/composables/useInventory"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { EQUIP_SLOTS } from "@/types/item"
import type { EquipSlot, Item } from "@/types/item"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 008 T017 (FR-010, contracts/gear-catalog.md): the "Armor" filter holds armor, helmets,
// gloves and boots; "Jewelry" holds amulets and rings; "All" lists every slot.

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

const slotsShownBy = (filter: InventoryFilter): EquipSlot[] => {
  const inventory = useInventory()
  inventory.setFilter(filter)
  return inventory.filteredItems.value.map((item) => item.slot).sort()
}

describe("useInventory filters", () => {
  beforeEach(() => {
    resetPlayerState()
    seedPlayerState({ inventory: itemOfEverySlot })
  })

  it("armor lists armor, helmets, gloves and boots", () => {
    expect(slotsShownBy("armor")).toEqual<EquipSlot[]>(["armor", "boots", "gloves", "helmet"])
  })

  it("jewelry lists amulets and rings", () => {
    expect(slotsShownBy("jewelry")).toEqual<EquipSlot[]>(["amulet", "ring"])
  })

  it("weapon lists weapons", () => {
    expect(slotsShownBy("weapon")).toEqual<EquipSlot[]>(["weapon"])
  })

  it("all lists all seven slots", () => {
    expect(slotsShownBy("all")).toEqual([...EQUIP_SLOTS].sort())
  })

  it("itemsForSlot returns only the items of that slot", () => {
    const { itemsForSlot } = useInventory()

    expect(itemsForSlot("gloves").map((item) => item.baseId)).toEqual(["leather_gloves"])
    EQUIP_SLOTS.forEach((slot) => {
      expect(itemsForSlot(slot).map((item) => item.slot)).toEqual([slot])
    })
  })
})
