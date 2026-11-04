import { afterEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { MaterialTile } from "@/components/meta/MaterialTile"
import { MATERIAL_IDS } from "@/data/materials.config"
import { itemIconUrl } from "@/assets/items"
import { materialArtKey } from "@/itemArt/art"
import { rarityPalette } from "@/styles/tokens"
import type { MaterialStack } from "@/types/material"

// Feature 012 T011 (FR-008, FR-009, contracts/inventory-ui.md "MaterialTile").

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountTile = (stack: MaterialStack): VueWrapper => {
  mountedWrapper = mount(MaterialTile, { props: { stack } })
  return mountedWrapper
}

const stackOf = (material: MaterialStack["material"], count: number): MaterialStack => ({
  material,
  count,
  key: `${material}#0`,
})

// Emotion writes its rules into <style> tags; the text holds the colour used by the tile's class.
const stylesFor = (className: string): string => {
  const rules: string[] = []
  document.querySelectorAll("style").forEach((style) => {
    const sheetRules = Array.from((style as HTMLStyleElement).sheet?.cssRules ?? [])
    sheetRules.forEach((rule) => rules.push(rule.cssText))
    if (style.textContent) rules.push(style.textContent)
  })
  return rules.filter((rule) => rule.includes(className)).join("\n")
}

describe("MaterialTile", () => {
  it("shows the data attributes, icon, short name and count badge", () => {
    const wrapper = mountTile(stackOf("scroll_medium", 3))
    const tile = wrapper.get('[data-testid="material-tile"]')

    expect(tile.attributes("data-material")).toBe("scroll_medium")
    expect(tile.attributes("data-count")).toBe("3")
    expect(tile.get("img").attributes("src")).toBe(itemIconUrl(materialArtKey("scroll_medium")))
    expect(tile.text()).toContain("Medium")
    expect(tile.text()).toContain("×3")
  })

  // Feature 025 T012 (FR-007): a picture per material, no emoji, four scrolls told apart.
  it("shows a picture for each of the six materials and no emoji", () => {
    MATERIAL_IDS.forEach((material) => {
      const wrapper = mountTile(stackOf(material, 1))
      const tile = wrapper.get('[data-testid="material-tile"]')
      expect(tile.get("img").attributes("src")).toBe(itemIconUrl(materialArtKey(material)))
      expect(tile.text()).not.toMatch(/\p{Extended_Pictographic}/u)
      wrapper.unmount()
    })
  })

  it("shows four different pictures for the four scroll ranks", () => {
    const sources = (["scroll_low", "scroll_medium", "scroll_high", "scroll_highest"] as const).map(
      (material) => {
        const wrapper = mountTile(stackOf(material, 1))
        const source = wrapper.get("img").attributes("src")
        wrapper.unmount()
        return source
      }
    )
    expect(new Set(sources).size).toBe(4)
  })

  it("falls back to the fallback picture when the picture fails, and again after a change of material", async () => {
    const wrapper = mountTile(stackOf("scroll_low", 1))
    await wrapper.get("img").trigger("error")
    expect(wrapper.get("img").attributes("src")).toBe(itemIconUrl("fallback"))

    // The same element is reused for another material: it loads, then fails again
    await wrapper.get("img").trigger("load")
    await wrapper.setProps({ stack: stackOf("scroll_high", 1) })
    expect(wrapper.get("img").attributes("src")).toBe(itemIconUrl("scroll_high"))
    await wrapper.get("img").trigger("error")
    expect(wrapper.get("img").attributes("src")).toBe(itemIconUrl("fallback"))
  })

  it("uses the short names Low, Medium, High, Highest, Stone and Purity", () => {
    const shortNames: Array<[MaterialStack["material"], string]> = [
      ["scroll_low", "Low"],
      ["scroll_medium", "Medium"],
      ["scroll_high", "High"],
      ["scroll_highest", "Highest"],
      ["enhancement_stone", "Stone"],
      ["purity_stone", "Purity"],
    ]
    shortNames.forEach(([material, label]) => {
      const wrapper = mountTile(stackOf(material, 1))
      expect(wrapper.get('[data-testid="material-tile"]').text()).toContain(label)
      wrapper.unmount()
    })
  })

  it("wears the rarity colour of the scroll rank", () => {
    const ranks: Array<[MaterialStack["material"], keyof typeof rarityPalette]> = [
      ["scroll_low", "common"],
      ["scroll_medium", "rare"],
      ["scroll_high", "epic"],
      ["scroll_highest", "legendary"],
    ]
    ranks.forEach(([material, rarity]) => {
      const wrapper = mountTile(stackOf(material, 1))
      const className = wrapper.get('[data-testid="material-tile"]').classes()[0]
      expect(stylesFor(className).toLowerCase()).toContain(rarityPalette[rarity].fg.toLowerCase())
      wrapper.unmount()
    })
  })

  it("emits open with the stack on a click and nothing else", async () => {
    const stack = stackOf("scroll_high", 4)
    const wrapper = mountTile(stack)

    await wrapper.get('[data-testid="material-tile"]').trigger("click")

    expect(wrapper.emitted("open")).toHaveLength(1)
    expect(wrapper.emitted("open")?.[0][0]).toEqual(stack)
    expect(wrapper.emitted("select")).toBeUndefined()
    expect(wrapper.emitted("equip")).toBeUndefined()
  })
})
