import { afterEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { PaperDollPart } from "@/components/meta/PaperDollPart"
import { PaperDollView } from "@/components/meta/PaperDollView"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"
import { getHeroItemGlowStyle } from "@/styles/tokens"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 010 T021 (research R12, FR-011): the weapon and armor on the Character screen's hero
// picture glow along their outline from +6. A copy of whatever the part draws sits under the
// plain content and carries the step's precomputed class.

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  resetPlayerState()
})

const GLOW_COPY = '[data-testid="hero-item-glow"]'

const mountPart = (props: {
  partType: "armor" | "weapon"
  itemId: string
  level?: number
}): VueWrapper => {
  mountedWrapper = mount(PaperDollPart, { props: { rarity: "common", ...props } })
  return mountedWrapper
}

describe("PaperDollPart outline glow", () => {
  it("gives a +13 weapon the +13 step and a glow copy with the +13 class", () => {
    const wrapper = mountPart({ partType: "weapon", itemId: "dex_sword", level: 13 })

    expect(wrapper.attributes("data-glow-step")).toBe("13")
    const copy = wrapper.get(GLOW_COPY)
    expect(copy.classes()).toContain(getHeroItemGlowStyle(13))
  })

  it("gives an SVG-drawn armor at +5 no glow copy and no step", () => {
    const wrapper = mountPart({ partType: "armor", itemId: "plate_cuirass", level: 5 })

    expect(wrapper.attributes("data-glow-step")).toBeUndefined()
    expect(wrapper.find(GLOW_COPY).exists()).toBe(false)
  })

  it("glows an SVG-drawn armor at +8, and the copy is an SVG like the plain content", () => {
    const wrapper = mountPart({ partType: "armor", itemId: "plate_cuirass", level: 8 })

    expect(wrapper.attributes("data-glow-step")).toBe("8")
    const copy = wrapper.get(GLOW_COPY)
    expect(copy.classes()).toContain(getHeroItemGlowStyle(8))
    expect(copy.find("svg").exists()).toBe(true)
  })

  it("glows a PNG armor at +8 with a copy of the image", () => {
    const wrapper = mountPart({ partType: "armor", itemId: "dex_vest", level: 8 })

    expect(wrapper.attributes("data-glow-step")).toBe("8")
    const copy = wrapper.get(GLOW_COPY)
    expect(copy.classes()).toContain(getHeroItemGlowStyle(8))
    expect(copy.find("img").exists()).toBe(true)
  })

  it("draws the copy under the plain content", () => {
    const wrapper = mountPart({ partType: "weapon", itemId: "dex_sword", level: 9 })

    const children: Element[] = Array.from(wrapper.element.children)
    const copyIndex = children.findIndex((child) => child.matches(GLOW_COPY))
    const plainIndex = children.findIndex((child) => child.matches('[data-testid="part-plain"]'))
    expect(copyIndex).toBeGreaterThanOrEqual(0)
    expect(plainIndex).toBeGreaterThan(copyIndex)
  })

  it("glows a weapon drawn as the SVG fallback", () => {
    const wrapper = mountPart({ partType: "weapon", itemId: "iron_sword", level: 6 })

    expect(wrapper.get(GLOW_COPY).find("svg").exists()).toBe(true)
  })

  it("updates the step and the class when the item's level changes", async () => {
    const wrapper = mountPart({ partType: "weapon", itemId: "dex_sword", level: 7 })
    expect(wrapper.attributes("data-glow-step")).toBe("7")

    await wrapper.setProps({ level: 12 })
    expect(wrapper.attributes("data-glow-step")).toBe("12")
    expect(wrapper.get(GLOW_COPY).classes()).toContain(getHeroItemGlowStyle(12))

    await wrapper.setProps({ level: 4 })
    expect(wrapper.attributes("data-glow-step")).toBeUndefined()
    expect(wrapper.find(GLOW_COPY).exists()).toBe(false)
  })

  it("never glows the body or an empty slot", () => {
    mountedWrapper = mount(PaperDollPart, { props: { partType: "body", heroAccent: "#d4842a" } })
    expect(mountedWrapper.find(GLOW_COPY).exists()).toBe(false)
    mountedWrapper.unmount()

    mountedWrapper = mount(PaperDollPart, { props: { partType: "weapon", level: 15 } })
    expect(mountedWrapper.find(GLOW_COPY).exists()).toBe(false)
  })
})

describe("PaperDollView hero picture glow", () => {
  const seedWarrior = (
    levels: Partial<Record<EquipSlot, number>>,
    baseIds: Record<string, string>
  ) => {
    const items: Item[] = []
    const equipment: Partial<Record<EquipSlot, Item["id"]>> = {}
    for (const [slot, level] of Object.entries(levels) as [EquipSlot, number][]) {
      const item = {
        ...createItem({ id: toItemId(`glow-${slot}`), baseId: baseIds[slot], rarity: "common" }),
        level,
      }
      items.push(item)
      equipment[slot] = item.id
    }
    seedPlayerState({ inventory: items, heroEquipment: { warrior: equipment } })
  }

  // Only the hero picture's parts: the slot cards keep their own frame glow (data-glow-step).
  const glowSteps = (wrapper: VueWrapper): string[] =>
    wrapper
      .findAll("[data-part-type][data-glow-step]")
      .map((part) => part.attributes("data-glow-step") ?? "")

  it("glows the weapon at +13 and not the armor at +5", () => {
    seedWarrior({ weapon: 13, armor: 5 }, { weapon: "dex_sword", armor: "plate_cuirass" })
    mountedWrapper = mount(PaperDollView)

    expect(glowSteps(mountedWrapper)).toEqual(["13"])
    expect(mountedWrapper.findAll(GLOW_COPY)).toHaveLength(1)
  })

  it("glows both weapon and armor, each in its own step", () => {
    seedWarrior({ weapon: 13, armor: 8 }, { weapon: "dex_sword", armor: "plate_cuirass" })
    mountedWrapper = mount(PaperDollView)

    expect(glowSteps(mountedWrapper).sort()).toEqual(["13", "8"])
  })

  it("adds no glow for a helmet, gloves and boots at +15", () => {
    seedWarrior(
      { helmet: 15, gloves: 15, boots: 15 },
      { helmet: "plate_helm", gloves: "plate_gauntlets", boots: "plate_greaves" }
    )
    mountedWrapper = mount(PaperDollView)

    expect(glowSteps(mountedWrapper)).toEqual([])
    expect(mountedWrapper.find(GLOW_COPY).exists()).toBe(false)
  })
})
