import { afterEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ItemTile } from "@/components/meta/ItemTile"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"

// Feature 008 T006: items of the new slots have no per-item icon, so the tile falls back to the
// icon of their slot. An item with its own icon keeps it.

const buildItem = (baseId: string, slot: EquipSlot): Item => ({
  id: toItemId(`${baseId}-1`),
  baseId,
  slot,
  rarity: "common",
  level: 0,
  baseStats: {},
  investedDiamonds: 0,
})

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("ItemTile slot icon fallback", () => {
  it.each<[string, EquipSlot]>([
    ["plate_helm", "helmet"],
    ["leather_gloves", "gloves"],
    ["cloth_sandals", "boots"],
  ])("renders the %s slot icon for an item without its own icon (%s)", (baseId, slot) => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem(baseId, slot) } })

    const slotIcon = mountedWrapper.find("svg[data-slot-icon]")
    expect(slotIcon.exists()).toBe(true)
    expect(slotIcon.attributes("data-slot-icon")).toBe(slot)
    expect(slotIcon.element.children.length).toBeGreaterThan(0)
  })

  it("draws a different shape for each new slot", () => {
    const shapes = (["helmet", "gloves", "boots"] as const).map((slot) => {
      const wrapper = mount(ItemTile, { props: { item: buildItem(`some_${slot}`, slot) } })
      // Compare only the shape markup: the outer html also holds data-slot-icon, which differs by slot
      const shape = wrapper.get("svg[data-slot-icon]").element.innerHTML
      wrapper.unmount()
      return shape
    })

    expect(new Set(shapes).size).toBe(3)
  })

  // Relies on dex_amulet having an ITEM_ICONS entry and no ITEM_IMAGES entry
  it("still renders the item's own icon when ITEM_ICONS has an entry", () => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem("dex_amulet", "amulet") } })

    expect(mountedWrapper.find("svg").exists()).toBe(true)
    expect(mountedWrapper.find("svg[data-slot-icon]").exists()).toBe(false)
  })
})
