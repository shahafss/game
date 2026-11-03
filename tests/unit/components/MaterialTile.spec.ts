import { afterEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { MaterialTile } from "@/components/meta/MaterialTile"
import { MATERIALS } from "@/data/materials.config"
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
    expect(tile.text()).toContain(MATERIALS.find((m) => m.id === "scroll_medium")?.icon)
    expect(tile.text()).toContain("Medium")
    expect(tile.text()).toContain("×3")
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
