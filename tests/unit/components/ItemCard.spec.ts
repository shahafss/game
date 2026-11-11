import { afterEach, describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ItemCard } from "@/components/meta/ItemCard"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { cache } from "@emotion/css"
import { getGlowStep } from "@/styles/tokens"

// Feature 008 T016 (FR-014, contracts/gear-catalog.md "UI rules"): armor-like items show which
// hero their theme belongs to; weapons, amulets and rings show no theme line.

const buildItem = (baseId: string) =>
  createItem({ id: toItemId(`${baseId}-1`), baseId, rarity: "common" })

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("ItemCard theme line", () => {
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
    mountedWrapper = mount(ItemCard, { props: { item: buildItem(baseId) } })

    expect(mountedWrapper.get('[data-testid="item-theme"]').text()).toBe(expectedLine)
  })

  it.each(["dex_amulet", "fury_amulet", "dex_ring", "might_ring"])(
    "shows no theme line for %s",
    (baseId) => {
      mountedWrapper = mount(ItemCard, { props: { item: buildItem(baseId) } })

      expect(mountedWrapper.find('[data-testid="item-theme"]').exists()).toBe(false)
      expect(mountedWrapper.text()).not.toContain("gear")
    }
  )

  it("shows the theme line on a compact card too", () => {
    mountedWrapper = mount(ItemCard, { props: { item: buildItem("cloth_hood"), compact: true } })

    expect(mountedWrapper.get('[data-testid="item-theme"]').text()).toBe("Cloth · Mage gear")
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

describe("ItemCard upgrade glow", () => {
  const cardAt = (level: number) => {
    mountedWrapper?.unmount()
    mountedWrapper = mount(ItemCard, { props: { item: { ...buildItem("plate_helm"), level } } })
    return mountedWrapper.get("[role='button']")
  }

  it("has no glow step at +5", () => {
    const element = cardAt(5)
    expect(element.attributes("data-glow-step")).toBeUndefined()
    expect(appliedStyles(element)).not.toContain("!important")
    expect(appliedStyles(element)).not.toContain(glowBorderOf(6))
  })

  it("has the +6 step at +6 and the +7 step at +7", () => {
    const at6 = cardAt(6)
    expect(at6.attributes("data-glow-step")).toBe("6")
    expect(appliedStyles(at6)).toContain(glowBorderOf(6))
    expect(appliedStyles(at6)).not.toContain(glowBorderOf(7))
    const at7 = cardAt(7)
    expect(at7.attributes("data-glow-step")).toBe("7")
    expect(appliedStyles(at7)).toContain(glowBorderOf(7))
    expect(appliedStyles(at7)).not.toContain(glowBorderOf(6))
  })
})

// Feature 011 T010 (FR-015): the card lists an enhanced item's options.
describe("ItemCard options", () => {
  it("lists each option with its player-facing line", () => {
    const item = {
      ...buildItem("plate_helm"),
      options: [
        { kind: "atkPct" as const, value: 7 },
        { kind: "freezeChance" as const, value: 3 },
      ],
    }
    mountedWrapper = mount(ItemCard, { props: { item } })

    const section = mountedWrapper.get('[data-testid="item-options"]')
    expect(section.text()).toContain("+7% Attack")
    expect(section.text()).toContain("3% chance to freeze on hit")
  })

  it("shows no options section for an un-enhanced item", () => {
    mountedWrapper = mount(ItemCard, { props: { item: buildItem("plate_helm") } })

    expect(mountedWrapper.find('[data-testid="item-options"]').exists()).toBe(false)
  })
})

// Feature 014 T005 (FR-008): drop options first (◆), then stone options (✧).
describe("ItemCard drop options", () => {
  const dropOptions = [{ kind: "atkPct" as const, value: 7 }]
  const options = [{ kind: "freezeChance" as const, value: 3 }]

  it("renders the drop group before the stone group", () => {
    mountedWrapper = mount(ItemCard, {
      props: { item: { ...buildItem("plate_helm"), dropOptions, options } },
    })

    const drop = mountedWrapper.get('[data-testid="item-drop-options"]')
    const stone = mountedWrapper.get('[data-testid="item-options"]')
    expect(drop.text()).toContain("Drop options")
    expect(drop.text()).toContain("◆")
    expect(drop.text()).toContain("+7% Attack")
    expect(stone.text()).toContain("✧")
    expect(stone.text()).not.toContain("Attack")
    const html = mountedWrapper.html()
    expect(html.indexOf("item-drop-options")).toBeLessThan(
      html.indexOf('data-testid="item-options"')
    )
  })

  it("renders only the drop group for an item with drop options only", () => {
    mountedWrapper = mount(ItemCard, {
      props: { item: { ...buildItem("plate_helm"), dropOptions } },
    })

    expect(mountedWrapper.find('[data-testid="item-drop-options"]').exists()).toBe(true)
    expect(mountedWrapper.find('[data-testid="item-options"]').exists()).toBe(false)
  })

  it("renders only the stone group for an item with stone options only", () => {
    mountedWrapper = mount(ItemCard, { props: { item: { ...buildItem("plate_helm"), options } } })

    expect(mountedWrapper.find('[data-testid="item-drop-options"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="item-options"]').exists()).toBe(true)
  })

  it("renders neither group for an item without options", () => {
    mountedWrapper = mount(ItemCard, { props: { item: buildItem("plate_helm") } })

    expect(mountedWrapper.find('[data-testid="item-drop-options"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="item-options"]').exists()).toBe(false)
  })
})
