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
    // Feature 031 FR-005a: weapons now show a class line.
    ["dex_sword", "Sword · Warrior weapon"],
    ["dex_bow", "Bow · Archer weapon"],
    ["dex_staff", "Staff · Mage weapon"],
  ])("shows the theme line of %s", (baseId, expectedLine) => {
    mountedWrapper = mountTooltip(baseId)

    expect(mountedWrapper.get('[data-testid="item-theme"]').text()).toBe(expectedLine)
  })

  it.each(["dex_amulet", "fury_amulet", "dex_ring", "might_ring"])(
    "shows no theme line for %s",
    (baseId) => {
      mountedWrapper = mountTooltip(baseId)

      expect(mountedWrapper.find('[data-testid="item-theme"]').exists()).toBe(false)
      expect(mountedWrapper.text()).not.toContain("gear")
    }
  )
})

// Feature 011 T010 (FR-015): the tooltip lists an enhanced item's options.
describe("ItemTooltip options", () => {
  it("lists each option with its player-facing line", () => {
    const item = {
      ...buildItem("plate_helm"),
      options: [
        { kind: "atkPct" as const, value: 7 },
        { kind: "skillCooldown" as const, value: 5 },
      ],
    }
    mountedWrapper = mount(ItemTooltip, { props: { item, left: 0, top: 0 } })

    const section = mountedWrapper.get('[data-testid="item-options"]')
    expect(section.text()).toContain("+7% Attack")
    expect(section.text()).toContain("−5% skill cooldown")
  })

  it("shows no options section for an un-enhanced item", () => {
    mountedWrapper = mountTooltip("plate_helm")

    expect(mountedWrapper.find('[data-testid="item-options"]').exists()).toBe(false)
  })
})

// Feature 014 T005 (FR-008): drop options first (◆), then stone options (✧).
describe("ItemTooltip drop options", () => {
  const dropOptions = [{ kind: "atkPct" as const, value: 7 }]
  const options = [{ kind: "freezeChance" as const, value: 3 }]
  const mountWith = (extra: object): VueWrapper =>
    mount(ItemTooltip, {
      props: { item: { ...buildItem("plate_helm"), ...extra }, left: 0, top: 0 },
    })

  it("renders the drop group before the stone group", () => {
    mountedWrapper = mountWith({ dropOptions, options })

    const drop = mountedWrapper.get('[data-testid="item-drop-options"]')
    expect(drop.text()).toContain("Drop options")
    expect(drop.text()).toContain("◆")
    expect(mountedWrapper.get('[data-testid="item-options"]').text()).toContain("✧")
    const html = mountedWrapper.html()
    expect(html.indexOf("item-drop-options")).toBeLessThan(
      html.indexOf('data-testid="item-options"')
    )
  })

  it("renders only the group the item has", () => {
    mountedWrapper = mountWith({ dropOptions })
    expect(mountedWrapper.find('[data-testid="item-drop-options"]').exists()).toBe(true)
    expect(mountedWrapper.find('[data-testid="item-options"]').exists()).toBe(false)
    mountedWrapper.unmount()

    mountedWrapper = mountWith({ options })
    expect(mountedWrapper.find('[data-testid="item-drop-options"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="item-options"]').exists()).toBe(true)
  })

  it("renders neither group for an item without options", () => {
    mountedWrapper = mountTooltip("plate_helm")

    expect(mountedWrapper.find('[data-testid="item-drop-options"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="item-options"]').exists()).toBe(false)
  })
})

// Feature 031 T009: the class-lock line replaces the Equip button.
describe("ItemTooltip class lock line", () => {
  it("renders the lock line and no Equip button when equipBlockedText is set", () => {
    mountedWrapper = mount(ItemTooltip, {
      props: {
        item: buildItem("cloth_hood"),
        left: 0,
        top: 0,
        showEquipAction: true,
        equipBlockedText: "Can be equipped by Mage only",
      },
    })

    expect(mountedWrapper.get('[data-testid="item-class-lock"]').text()).toBe(
      "Can be equipped by Mage only"
    )
    expect(mountedWrapper.find("button").exists()).toBe(false)
  })

  it("renders the Equip button as before without the prop", () => {
    mountedWrapper = mount(ItemTooltip, {
      props: { item: buildItem("cloth_hood"), left: 0, top: 0, showEquipAction: true },
    })

    expect(mountedWrapper.find('[data-testid="item-class-lock"]').exists()).toBe(false)
    expect(mountedWrapper.get("button").text()).toBe("Equip")
  })
})
