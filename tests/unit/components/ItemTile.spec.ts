import { afterEach, describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ItemTile } from "@/components/meta/ItemTile"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item, Rarity } from "@/types/item"
import { listItemBases } from "@/data/items.catalog"
import { itemIconUrl } from "@/assets/items"
import { itemArtKey } from "@/itemArt/art"
import type * as ArtModule from "@/itemArt/art"

// Records the calls and keeps the real behaviour (the key must not be looked up per render).
vi.mock("@/itemArt/art", async (importOriginal) => {
  const original = await importOriginal<typeof ArtModule>()
  return { ...original, itemArtKey: vi.fn(original.itemArtKey) }
})
import { cache } from "@emotion/css"
import { getGlowStep } from "@/styles/tokens"

// Feature 025 T011 (FR-001-FR-006, SC-001; research R13): every base has a picture. The slot
// outline and the SVG icons are gone; the fallback is a picture too.

const buildItem = (baseId: string, slot: EquipSlot, rarity: Rarity = "common"): Item => ({
  id: toItemId(`${baseId}-1`),
  baseId,
  slot,
  rarity,
  level: 0,
  baseStats: {},
  investedDiamonds: 0,
})

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const imgOf = (wrapper: VueWrapper) => wrapper.get("img")

describe("ItemTile picture", () => {
  it("shows the picture of every one of the 21 bases, and never a slot outline or an SVG", () => {
    const bases = listItemBases()
    expect(bases).toHaveLength(21)
    bases.forEach((base) => {
      const wrapper = mount(ItemTile, { props: { item: buildItem(base.baseId, base.slot) } })
      expect(imgOf(wrapper).attributes("src")).toBe(itemIconUrl(itemArtKey(base.baseId, "common")))
      expect(wrapper.find("[data-slot-icon]").exists()).toBe(false)
      expect(wrapper.find("svg").exists()).toBe(false)
      wrapper.unmount()
    })
  })

  it("shows different pictures for a rare and an epic plate helm", () => {
    const rare = mount(ItemTile, { props: { item: buildItem("plate_helm", "helmet", "rare") } })
    const epic = mount(ItemTile, { props: { item: buildItem("plate_helm", "helmet", "epic") } })
    expect(imgOf(rare).attributes("src")).not.toBe(imgOf(epic).attributes("src"))
    rare.unmount()
    epic.unmount()
  })

  it("shows the archer1 armor picture for the dex vest", () => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem("dex_vest", "armor") } })
    expect(imgOf(mountedWrapper).attributes("src")).toBe(itemIconUrl("archer1-armor"))
  })

  it("shows six different pictures for the rings and amulets, the same at every rarity", () => {
    const jewelry: Array<[string, EquipSlot]> = [
      ["dex_ring", "ring"],
      ["might_ring", "ring"],
      ["reach_ring", "ring"],
      ["dex_amulet", "amulet"],
      ["vitality_amulet", "amulet"],
      ["fury_amulet", "amulet"],
    ]
    const sources = jewelry.map(([baseId, slot]) => {
      const perRarity = (["common", "rare", "legendary"] as const).map((rarity) => {
        const wrapper = mount(ItemTile, { props: { item: buildItem(baseId, slot, rarity) } })
        const source = imgOf(wrapper).attributes("src")
        wrapper.unmount()
        return source
      })
      expect(new Set(perRarity).size).toBe(1)
      return perRarity[0]
    })
    expect(new Set(sources).size).toBe(6)
  })

  it("shows the fallback picture for an unknown base", () => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem("mystery_helm", "helmet") } })
    expect(imgOf(mountedWrapper).attributes("src")).toBe(itemIconUrl("fallback"))
  })

  it("switches to the fallback picture once when the image fails, with no loop", async () => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem("plate_helm", "helmet") } })
    await imgOf(mountedWrapper).trigger("error")
    expect(imgOf(mountedWrapper).attributes("src")).toBe(itemIconUrl("fallback"))
    await imgOf(mountedWrapper).trigger("error")
    expect(imgOf(mountedWrapper).attributes("src")).toBe(itemIconUrl("fallback"))
  })

  it("clears an earlier fallback when the rarity of the mounted tile changes", async () => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem("plate_helm", "helmet", "rare") } })
    await imgOf(mountedWrapper).trigger("error")
    expect(imgOf(mountedWrapper).attributes("src")).toBe(itemIconUrl("fallback"))

    await mountedWrapper.setProps({ item: buildItem("plate_helm", "helmet", "epic") })
    expect(imgOf(mountedWrapper).attributes("src")).toBe(
      itemIconUrl(itemArtKey("plate_helm", "epic"))
    )
  })

  it("looks the key up in a computed: an unrelated prop change does not repeat it", async () => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem("plate_helm", "helmet", "rare") } })
    const callsAfterMount = vi.mocked(itemArtKey).mock.calls.length
    expect(callsAfterMount).toBeGreaterThan(0)

    await mountedWrapper.setProps({ selected: true })
    expect(vi.mocked(itemArtKey).mock.calls.length).toBe(callsAfterMount)

    await mountedWrapper.setProps({ item: buildItem("plate_helm", "helmet", "epic") })
    expect(vi.mocked(itemArtKey).mock.calls.length).toBe(callsAfterMount + 1)
  })

  it("clears an earlier fallback when the base changes", async () => {
    mountedWrapper = mount(ItemTile, { props: { item: buildItem("plate_helm", "helmet") } })
    await imgOf(mountedWrapper).trigger("error")
    await mountedWrapper.setProps({ item: buildItem("cloth_hood", "helmet") })
    expect(imgOf(mountedWrapper).attributes("src")).toBe(
      itemIconUrl(itemArtKey("cloth_hood", "common"))
    )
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
