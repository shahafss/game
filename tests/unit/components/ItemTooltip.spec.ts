import { afterEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ItemTooltip } from "@/components/meta/ItemTooltip"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"

// Feature 008 T016 (FR-014, contracts/gear-catalog.md "UI rules"): armor-like items show which
// hero their theme belongs to; weapons, amulets and rings show no theme line.

const buildItem = (baseId: string) =>
  createItem({ id: toItemId(`${baseId}-1`), baseId, rarity: "common" })

const mountTooltip = (baseId: string): VueWrapper =>
  mount(ItemTooltip, { props: { item: buildItem(baseId), left: 0, top: 0 } })

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("ItemTooltip theme line", () => {
  it.each<[string, string]>([
    ["plate_cuirass", "Plate · Warrior gear"],
    ["plate_helm", "Plate · Warrior gear"],
    ["leather_gloves", "Leather · Archer gear"],
    ["dex_vest", "Leather · Archer gear"],
    ["cloth_sandals", "Cloth · Mage gear"],
  ])("shows the theme line of %s", (baseId, expectedLine) => {
    mountedWrapper = mountTooltip(baseId)

    expect(mountedWrapper.get('[data-testid="item-theme"]').text()).toBe(expectedLine)
  })

  it.each(["dex_sword", "dex_bow", "dex_staff", "dex_amulet", "fury_amulet", "dex_ring", "might_ring"])(
    "shows no theme line for %s",
    (baseId) => {
      mountedWrapper = mountTooltip(baseId)

      expect(mountedWrapper.find('[data-testid="item-theme"]').exists()).toBe(false)
      expect(mountedWrapper.text()).not.toContain("gear")
    }
  )
})
