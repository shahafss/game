import { afterEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ItemTile } from "@/components/meta/ItemTile"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"
import { cache } from "@emotion/css"
import { getGlowStep } from "@/styles/tokens"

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

// Feature 009 T008: the corner badge of an item that matches the hero's class.
describe("ItemTile class match badge", () => {
  it("shows no badge by default", () => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem("plate_helm", "helmet") } })

    expect(mountedWrapper.find('[data-testid="class-match"]').exists()).toBe(false)
  })

  it("shows the badge, labelled with the hero's name, when classMatch is true", () => {
    mountedWrapper = mount(ItemTile, {
      props: { item: buildItem("plate_helm", "helmet"), classMatch: true },
    })

    const badge = mountedWrapper.get('[data-testid="class-match"]')
    expect(badge.attributes("aria-label")).toBe("Matches Warrior")
    expect(badge.attributes("title")).toBe("Matches Warrior")
  })

  it("names the Mage for a cloth item", () => {
    mountedWrapper = mount(ItemTile, {
      props: { item: buildItem("cloth_hood", "helmet"), classMatch: true },
    })

    expect(mountedWrapper.get('[data-testid="class-match"]').attributes("title")).toBe(
      "Matches Mage"
    )
  })

  it("draws no badge for an item without a class even when classMatch is true", () => {
    mountedWrapper = mount(ItemTile, {
      props: { item: buildItem("dex_amulet", "amulet"), classMatch: true },
    })

    expect(mountedWrapper.find('[data-testid="class-match"]').exists()).toBe(false)
  })
})

// Feature 010 T011 (FR-011): the old tier glow (+1 to +9) is gone. No glow up to +5, then one
// class per level from +6.
// Emotion merges the glow class into one class name through cx, so the step's style is read from
// the registered styles of the element's class (the glow's border colour is unique to its step).
const appliedStyles = (element: { classes: () => string[] }): string =>
  element
    .classes()
    .map((name) => cache.registered[name] ?? "")
    .join("")
    .replace(/\s+/g, "")

const glowBorderOf = (level: number): string =>
  `border:0.125remsolid${getGlowStep(level)?.cssColor.replace(/\s+/g, "")}!important`

describe("ItemTile upgrade glow", () => {
  const tileAt = (level: number) => {
    mountedWrapper?.unmount()
    mountedWrapper = mount(ItemTile, {
      props: { item: { ...buildItem("plate_helm", "helmet"), level } },
    })
    return mountedWrapper.get("[role='button']")
  }

  it("has no glow step at +5", () => {
    const element = tileAt(5)
    expect(element.attributes("data-glow-step")).toBeUndefined()
    expect(appliedStyles(element)).not.toContain("!important")
    expect(appliedStyles(element)).not.toContain(glowBorderOf(6))
  })

  it("has the +6 step at +6 and the +7 step at +7", () => {
    const at6 = tileAt(6)
    expect(at6.attributes("data-glow-step")).toBe("6")
    expect(appliedStyles(at6)).toContain(glowBorderOf(6))
    expect(appliedStyles(at6)).not.toContain(glowBorderOf(7))
    const at7 = tileAt(7)
    expect(at7.attributes("data-glow-step")).toBe("7")
    expect(appliedStyles(at7)).toContain(glowBorderOf(7))
    expect(appliedStyles(at7)).not.toContain(glowBorderOf(6))
  })
})

// Feature 011 T010 (FR-015): an enhanced item is recognisable on its tile.
describe("ItemTile option pip", () => {
  it("shows a pip with the option count on an enhanced item", () => {
    const item: Item = {
      ...buildItem("plate_helm", "helmet"),
      options: [
        { kind: "atkPct", value: 7 },
        { kind: "lifesteal", value: 0.8 },
      ],
    }
    mountedWrapper = mount(ItemTile, { props: { item } })

    const pip = mountedWrapper.get('[data-testid="item-option-pip"]')
    expect(pip.attributes("data-option-count")).toBe("2")
  })

  it("shows no pip on an item without options", () => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem("plate_helm", "helmet") } })

    expect(mountedWrapper.find('[data-testid="item-option-pip"]').exists()).toBe(false)
  })

  it("shows no pip for an empty options list", () => {
    const item: Item = { ...buildItem("plate_helm", "helmet"), options: [] }
    mountedWrapper = mount(ItemTile, { props: { item } })

    expect(mountedWrapper.find('[data-testid="item-option-pip"]').exists()).toBe(false)
  })
})

// Feature 014 T005 (FR-008): the badge counts both groups; ◆ marks drop options.
describe("ItemTile drop option badge", () => {
  const dropOptions = [
    { kind: "atkPct" as const, value: 7 },
    { kind: "lifesteal" as const, value: 0.8 },
  ]
  const options = [
    { kind: "freezeChance" as const, value: 3 },
    { kind: "skillCooldown" as const, value: 5 },
    { kind: "hpPct" as const, value: 6 },
  ]

  it("counts both groups in the aria-label and shows the drop mark", () => {
    const item: Item = {
      ...buildItem("plate_helm", "helmet"),
      dropOptions: dropOptions.slice(0, 1),
      options,
    }
    mountedWrapper = mount(ItemTile, { props: { item } })

    expect(mountedWrapper.get('[data-testid="item-option-pip"]').attributes("aria-label")).toBe(
      "4 options"
    )
    expect(mountedWrapper.find('[data-testid="tile-drop-options"]').exists()).toBe(true)
  })

  it("shows the drop mark for an item with drop options only", () => {
    const item: Item = { ...buildItem("plate_helm", "helmet"), dropOptions }
    mountedWrapper = mount(ItemTile, { props: { item } })

    expect(mountedWrapper.get('[data-testid="item-option-pip"]').attributes("aria-label")).toBe(
      "2 options"
    )
    expect(mountedWrapper.find('[data-testid="tile-drop-options"]').exists()).toBe(true)
  })

  it("shows no drop mark for stone options only", () => {
    const item: Item = { ...buildItem("plate_helm", "helmet"), options }
    mountedWrapper = mount(ItemTile, { props: { item } })

    expect(mountedWrapper.find('[data-testid="tile-drop-options"]').exists()).toBe(false)
  })
})
