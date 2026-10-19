import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { PaperDollView } from "@/components/meta/PaperDollView"
import { useGameState } from "@/composables/useGameState"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 007 T083 (R17): while a run is on another device, the paper doll shows the hero browsed
// in the hero carousel (its slots and theme). Without view-only it shows the server's hero.

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

const sword: Item = {
  id: toItemId("sword-1"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
}

const RUN_ON_OTHER_DEVICE = { runId: "run-1", sameDevice: false, lockedItemIds: [] }

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  sendActionMock.mockReset()
  resetPlayerState()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const hasEmptyWeaponSlot = (wrapper: VueWrapper): boolean =>
  wrapper.find('button[title="Equip Weapon"]').exists()

describe("PaperDollView", () => {
  it("shows the server's hero: its theme and its equipped weapon", () => {
    seedPlayerState({
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id } },
    })
    mountedWrapper = mount(PaperDollView)

    expect(mountedWrapper.text()).toContain("Warrior")
    expect(hasEmptyWeaponSlot(mountedWrapper)).toBe(false)
  })

  it("shows the browsed hero's slots and theme while view-only", async () => {
    seedPlayerState({
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id } },
      activeRunRef: RUN_ON_OTHER_DEVICE,
    })
    mountedWrapper = mount(PaperDollView)

    useGameState().browseHero("mage")
    await flushPromises()

    expect(mountedWrapper.text()).toContain("Mage")
    expect(mountedWrapper.text()).not.toContain("Warrior")
    expect(hasEmptyWeaponSlot(mountedWrapper)).toBe(true)
  })
})

// Feature 008 T010 (research R7): seven slot cards. Left Weapon, Amulet, Gloves; right Armor,
// Ring, Boots; Helmet centred above the hero portrait; no locked placeholders.
describe("PaperDollView with seven slots", () => {
  const helmet = createItem({ id: toItemId("helmet-1"), baseId: "plate_helm", rarity: "common" })
  const gloves = createItem({
    id: toItemId("gloves-1"),
    baseId: "leather_gloves",
    rarity: "common",
  })

  const columnText = (wrapper: VueWrapper, column: "left" | "center" | "right"): string =>
    wrapper.get(`[data-testid="slot-column-${column}"]`).text()

  it("shows the seven slot cards with their labels", () => {
    mountedWrapper = mount(PaperDollView)

    for (const label of ["Weapon", "Armor", "Helmet", "Gloves", "Boots", "Amulet", "Ring"]) {
      expect(mountedWrapper.find(`button[title="Equip ${label}"]`).exists(), label).toBe(true)
    }
  })

  it("puts Weapon, Amulet and Gloves on the left, in that order", () => {
    mountedWrapper = mount(PaperDollView)

    const left = columnText(mountedWrapper, "left")
    expect(left.indexOf("Weapon")).toBeGreaterThanOrEqual(0)
    expect(left.indexOf("Amulet")).toBeGreaterThan(left.indexOf("Weapon"))
    expect(left.indexOf("Gloves")).toBeGreaterThan(left.indexOf("Amulet"))
    expect(left).not.toMatch(/Armor|Ring|Boots|Helmet/)
  })

  it("puts Armor, Ring and Boots on the right, in that order", () => {
    mountedWrapper = mount(PaperDollView)

    const right = columnText(mountedWrapper, "right")
    expect(right.indexOf("Armor")).toBeGreaterThanOrEqual(0)
    expect(right.indexOf("Ring")).toBeGreaterThan(right.indexOf("Armor"))
    expect(right.indexOf("Boots")).toBeGreaterThan(right.indexOf("Ring"))
    expect(right).not.toMatch(/Weapon|Amulet|Gloves|Helmet/)
  })

  it("centres the Helmet above the hero portrait", () => {
    mountedWrapper = mount(PaperDollView)

    const center = columnText(mountedWrapper, "center")
    expect(center).toContain("Helmet")
    expect(center.indexOf("Helmet")).toBeLessThan(center.indexOf("Warrior"))
    expect(columnText(mountedWrapper, "left")).not.toContain("Helmet")
    expect(columnText(mountedWrapper, "right")).not.toContain("Helmet")
  })

  it("has no locked slot cards", () => {
    mountedWrapper = mount(PaperDollView)

    expect(mountedWrapper.text()).not.toContain("🔒")
  })

  const mountAttached = (): VueWrapper => {
    mountedWrapper = mount(PaperDollView, { attachTo: document.body })
    return mountedWrapper
  }

  const pickerText = (): string => document.body.textContent ?? ""

  const pickerRowNamed = (name: string): HTMLElement | undefined =>
    Array.from(document.body.querySelectorAll<HTMLElement>("span")).find(
      (span) => span.textContent === name
    )

  it("opens the slot picker for the Helmet card and lists only helmets", async () => {
    seedPlayerState({ inventory: [helmet, gloves, sword] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerText()).toContain("Select Helmet")
    expect(pickerText()).toContain("Plate Helm")
    expect(pickerText()).not.toContain("Leather Gloves")
    expect(pickerText()).not.toContain("iron_sword")
  })

  // Feature 008 T021 (FR-009): the picker is teleported to <body>, outside NavigationShell's
  // stacking context, so its backdrop covers the bottom tab bar and every row is tappable.
  it("renders the open slot picker under document.body, not inside the component root", async () => {
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerText()).toContain("Select Helmet")
    expect(wrapper.text()).not.toContain("Select Helmet")
    expect(wrapper.element.contains(pickerRowNamed("Select Helmet") ?? null)).toBe(false)
    expect(document.body.contains(pickerRowNamed("Select Helmet") ?? null)).toBe(true)
  })

  it("removes the teleported picker when it is closed", async () => {
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAttached()
    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    const closeButton = Array.from(document.body.querySelectorAll("button")).find(
      (button) => button.textContent === "✕"
    )
    closeButton?.click()
    await flushPromises()

    expect(pickerText()).not.toContain("Select Helmet")
  })

  // Feature 008 T023 (US5/AC2): picker rows show the catalog display name and the item's icon.
  it("shows the catalog display name in picker rows, not the base id", async () => {
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerRowNamed("Plate Helm")).toBeDefined()
    expect(pickerText()).not.toContain("plate helm")
  })

  it("falls back to the base id for an item the catalog does not know", async () => {
    const unknown: Item = { ...helmet, id: toItemId("mystery-1"), baseId: "mystery_helm" }
    seedPlayerState({ inventory: [unknown] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerRowNamed("mystery_helm")).toBeDefined()
  })

  it("shows the slot icon for an item without its own art, and no generic gear glyph", async () => {
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(document.body.querySelector('[data-slot-icon="helmet"]')).not.toBeNull()
    expect(pickerText()).not.toContain("⚙")
  })

  it("shows the item's own icon for an item with catalog art", async () => {
    const dexSword = createItem({
      id: toItemId("dex-sword-1"),
      baseId: "dex_sword",
      rarity: "common",
    })
    seedPlayerState({ inventory: [dexSword] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Weapon"]').trigger("click")

    expect(pickerRowNamed("Sword of Dexterity")).toBeDefined()
    expect(
      document.body.querySelector(
        '[data-testid="picker-item-icon"] img, [data-testid="picker-item-icon"] svg'
      )
    ).not.toBeNull()
    expect(document.body.querySelector('[data-slot-icon="weapon"]')).toBeNull()
  })

  it("equips the helmet that is tapped in the picker", async () => {
    seedPlayerState({ inventory: [helmet, gloves, sword] })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          inventory: [helmet, gloves, sword],
          heroEquipment: { warrior: { helmet: helmet.id } },
        }),
        result: { kind: "ok" },
      },
    })
    const wrapper = mountAttached()
    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    pickerRowNamed("Plate Helm")?.click()
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "equip",
      itemId: helmet.id,
      heroId: "warrior",
    })
  })
})
