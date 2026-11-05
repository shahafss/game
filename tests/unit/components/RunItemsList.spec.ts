import { describe, it, expect, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { RunItemsList } from "@/components/game/RunItemsList"
import { rarityPalette } from "@/styles/tokens"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { nanoid } from "nanoid"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { Item, Rarity } from "@/types/item"

let mountedWrapper: VueWrapper | null = null

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const buildItem = (catalogIndex: number, rarity: Rarity): Item =>
  createItem({ id: toItemId(nanoid(10)), baseId: Object.keys(ITEM_CATALOG)[catalogIndex], rarity })

describe("RunItemsList", () => {
  it("renders one row per item with its id, name, rarity label and rarity colour", () => {
    const common = buildItem(0, "common")
    const epic = buildItem(1, "epic")
    mountedWrapper = mount(RunItemsList, {
      props: { items: [common, epic], emptyText: "Nothing yet" },
      attachTo: document.body,
    })

    const rows = mountedWrapper.findAll('[data-testid="run-item"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].attributes("data-item-id")).toBe(common.id)
    expect(rows[1].attributes("data-item-id")).toBe(epic.id)
    expect(rows[0].text()).toContain(common.baseId.replace(/_/g, " "))
    expect(rows[0].text()).toContain("Common")
    expect(rows[1].text()).toContain(epic.baseId.replace(/_/g, " "))
    expect(rows[1].text()).toContain("Epic")
    // Emotion classes carry the colour; compare the computed colour of each rarity label.
    const colourOf = (label: Element): string => getComputedStyle(label).color
    const commonLabel = rows[0].element.querySelector('[data-testid="run-item-rarity"]') as Element
    const epicLabel = rows[1].element.querySelector('[data-testid="run-item-rarity"]') as Element
    expect(colourOf(commonLabel)).toBe(rarityPalette.common.fg)
    expect(colourOf(epicLabel)).toBe(rarityPalette.epic.fg)
    expect(mountedWrapper.text()).not.toContain("Nothing yet")
  })

  // feature 026 (FR-016): a dropped +N piece shows its level after the name.
  it("shows +2 after the name of a level-2 item and nothing for level 0", () => {
    const plain = buildItem(0, "rare")
    const upgraded = createItem({
      id: toItemId(nanoid(10)),
      baseId: Object.keys(ITEM_CATALOG)[1],
      rarity: "rare",
      level: 2,
    })
    mountedWrapper = mount(RunItemsList, {
      props: { items: [plain, upgraded], emptyText: "Nothing yet" },
    })

    const rows = mountedWrapper.findAll('[data-testid="run-item"]')
    const nameOf = (row: (typeof rows)[number]): string =>
      row.get('[data-testid="run-item-name"]').text()
    expect(nameOf(rows[0])).toBe(plain.baseId.replace(/_/g, " "))
    expect(nameOf(rows[1])).toBe(`${upgraded.baseId.replace(/_/g, " ")} +2`)
  })

  it("renders the empty text and no rows for an empty list", () => {
    mountedWrapper = mount(RunItemsList, {
      props: { items: [], emptyText: "Nothing yet" },
    })

    expect(mountedWrapper.find('[data-testid="run-items-list"]').exists()).toBe(true)
    expect(mountedWrapper.findAll('[data-testid="run-item"]')).toHaveLength(0)
    expect(mountedWrapper.text()).toContain("Nothing yet")
  })

  it("shows the drop options of a chest item and nothing for an item without them", () => {
    const plain = buildItem(0, "rare")
    const withDrop = createItem({
      id: toItemId(nanoid(10)),
      baseId: Object.keys(ITEM_CATALOG)[1],
      rarity: "rare",
      dropOptions: [{ kind: "atkPct", value: 6 }],
    })
    mountedWrapper = mount(RunItemsList, {
      props: { items: [plain, withDrop], emptyText: "Nothing yet" },
    })

    const rows = mountedWrapper.findAll('[data-testid="run-item"]')
    expect(rows[0].find('[data-testid="item-drop-options"]').exists()).toBe(false)
    const group = rows[1].get('[data-testid="item-drop-options"]')
    expect(group.text()).toContain("◆")
    expect(group.text()).toContain("Attack")
  })
})
