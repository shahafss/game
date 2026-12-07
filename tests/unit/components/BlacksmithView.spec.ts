import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { defineComponent, h, type Component } from "vue"
import { cache } from "@emotion/css"
import { BlacksmithView } from "@/components/meta/BlacksmithView"
import { useGameState } from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { itemDisplayName } from "@/data/displayNames"
import { playerMessageFor } from "@/data/playerMessages"
import { getItemBase, listItemBases } from "@/data/items.catalog"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { RARITIES } from "@/types/item"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import type { Item } from "@/types/item"
import type { MaterialStack } from "@/types/material"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

const sendActionMock = vi.hoisted(() => vi.fn())
const devGrantMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/runs", () => ({ devGrant: devGrantMock }))
vi.mock("@/api/player", () => ({
  sendAction: sendActionMock,
  getPlayerState: vi.fn(async () => ({ ok: true, data: buildPlayerStateDto() })),
}))

// Heavy children are stubbed. The inventory stub offers one button that selects the first item,
// so a spec can pick an item without the real grid. `@/components/shared/Button` is deliberately
// NOT stubbed: the action labels and pending states render inside it.
vi.mock("@/components/meta/InventoryGrid", async () => {
  // The stub also renders the real grid, so the specs see the tab row and the material tiles
  // (feature 012 T010/T011).
  const actual = await vi.importActual<{ InventoryGrid: Component }>(
    "@/components/meta/InventoryGrid"
  )
  return {
    InventoryGrid: defineComponent({
      name: "InventoryGridStub",
      props: {
        // The props the screen is expected to pass; the stub records them for the specs.
        enhanceMode: { type: Boolean, default: false },
        equipped: { type: Object, default: () => ({}) },
        selectedItemId: { type: String, default: null },
      },
      inheritAttrs: false,
      emits: ["select", "equipToggle", "openMaterial"],
      setup(props, { emit, attrs }) {
        const game = useGameState()
        return () => [
          h(
            "button",
            {
              "data-testid": "select-first-item",
              onClick: () => emit("select", game.state.inventory[0]),
            },
            "select"
          ),
          // The tooltip's Equip/Unequip button (the real grid emits `equipToggle` from it).
          h(
            "button",
            {
              "data-testid": "tooltip-equip-first-item",
              onClick: () => emit("equipToggle", game.state.inventory[0]),
            },
            "tooltip equip"
          ),
          h(actual.InventoryGrid, {
            ...attrs,
            ...props,
            onSelect: (item: Item) => emit("select", item),
            onEquipToggle: (item: Item) => emit("equipToggle", item),
            onOpenMaterial: (stack: MaterialStack) => emit("openMaterial", stack),
          }),
        ]
      },
    }),
  }
})
vi.mock("@/components/meta/CurrencyBar", () => ({
  // A marker, so a spec can tell whether the Blacksmith renders a bar of its own (feature 032).
  CurrencyBar: defineComponent({
    name: "CurrencyBarStub",
    setup: () => () => h("div", { "data-testid": "currency-bar-stub" }),
  }),
}))
vi.mock("@/components/meta/ItemCard", () => ({
  ItemCard: defineComponent({ name: "ItemCardStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/TransferConfirmModal", () => ({
  TransferConfirmModal: defineComponent({
    name: "TransferConfirmModalStub",
    props: { ownerId: { type: String, default: "" } },
    emits: ["confirm", "cancel"],
    setup: (props) => () =>
      h("div", { "data-testid": "transfer-modal", "data-owner": props.ownerId }),
  }),
}))

const GRANT_LABELS = ["+ Random Item", "+ All gear", "+ 25 Diamonds", "+ 500 Gold", "+ 5 Scrolls"]

const sword: Item = {
  id: toItemId("sword-1"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 3,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
}

const upgradeAnswer = (): ApiResult<PlayerActionResponse> => ({
  ok: true,
  data: {
    state: buildPlayerStateDto({ gold: 0, diamonds: 10, inventory: [{ ...sword, level: 4 }] }),
    result: {
      kind: "upgrade",
      success: true,
      previousLevel: 3,
      newLevel: 4,
      leveledDown: false,
      spent: { gold: 280, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
    },
  },
})

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  sendActionMock.mockReset()
  devGrantMock.mockReset()
  resetPlayerState()
  // An earlier test may have left the connection down, which refuses every action locally.
  useConnection().reportResult({ ok: true, data: {} })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.unstubAllEnvs()
})

// The mode switch (feature 011) has a tab button named "Upgrade" too; the anvil's actions are the
// buttons that are not tabs.
const buttonWithText = (wrapper: VueWrapper, label: string) =>
  wrapper
    .findAll("button")
    .find((button) => button.attributes("role") !== "tab" && button.text() === label)

const mountWithSelectedSword = async (): Promise<VueWrapper> => {
  // Feature 010: the +3 -> +4 attempt costs 280 gold (the old brackets charged diamonds only).
  seedPlayerState({ gold: 280, diamonds: 10, materials: { scroll_low: 1 }, inventory: [sword] })
  mountedWrapper = mount(BlacksmithView)
  await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
  return mountedWrapper
}

// Feature 007 T024 removed the local grant buttons; T053 brings them back, wired to the dev
// endpoints through useDevTools (components never import `@/api`).
describe("BlacksmithView developer grant buttons", () => {
  it("renders the grant buttons in development", () => {
    vi.stubEnv("DEV", true)
    seedPlayerState()
    mountedWrapper = mount(BlacksmithView)

    const text = mountedWrapper.text()
    for (const label of GRANT_LABELS) {
      expect(text, label).toContain(label)
    }
  })

  it("renders none of them outside development", () => {
    vi.stubEnv("DEV", false)
    seedPlayerState()
    mountedWrapper = mount(BlacksmithView)

    const text = mountedWrapper.text()
    for (const label of GRANT_LABELS) {
      expect(text, label).not.toContain(label)
    }
  })

  it.each([
    ["+ 25 Diamonds", { diamonds: 25 }],
    ["+ 500 Gold", { gold: 500 }],
    [
      "+ 5 Scrolls",
      {
        materials: {
          scroll_low: 5,
          scroll_medium: 5,
          scroll_high: 5,
          scroll_highest: 5,
          enhancement_stone: 2,
          purity_stone: 2,
        },
      },
    ],
  ])("%s asks the dev endpoint for the grant", async (label, request) => {
    vi.stubEnv("DEV", true)
    seedPlayerState()
    devGrantMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto({ gold: 500 }) })
    mountedWrapper = mount(BlacksmithView)

    await buttonWithText(mountedWrapper, label)?.trigger("click")
    await flushPromises()

    expect(devGrantMock).toHaveBeenCalledWith(request)
  })

  it("+ Random Item grants one item of a catalog base and rarity", async () => {
    vi.stubEnv("DEV", true)
    seedPlayerState()
    devGrantMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    mountedWrapper = mount(BlacksmithView)

    await buttonWithText(mountedWrapper, "+ Random Item")?.trigger("click")
    await flushPromises()

    expect(devGrantMock).toHaveBeenCalledTimes(1)
    const [request] = devGrantMock.mock.calls[0]
    expect(request.items).toHaveLength(1)
    expect(listItemBases().map((base) => base.baseId)).toContain(request.items[0].baseId)
    expect(RARITIES).toContain(request.items[0].rarity)
  })

  // Feature 008 T015 (research R8): one press grants one item of every catalog base.
  it("+ All gear grants one item per catalog base, each with a rarity, in one request", async () => {
    vi.stubEnv("DEV", true)
    seedPlayerState()
    devGrantMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    mountedWrapper = mount(BlacksmithView)

    await buttonWithText(mountedWrapper, "+ All gear")?.trigger("click")
    await flushPromises()

    expect(devGrantMock).toHaveBeenCalledTimes(1)
    const [request] = devGrantMock.mock.calls[0]
    const catalogBaseIds = listItemBases().map((base) => base.baseId)
    expect(catalogBaseIds).toHaveLength(21)
    expect(request.items).toHaveLength(21)
    expect(request.items.map((entry: { baseId: string }) => entry.baseId).sort()).toEqual(
      [...catalogBaseIds].sort()
    )
    for (const entry of request.items) expect(RARITIES).toContain(entry.rarity)
    expect(Object.keys(request).sort()).toEqual(["items"])
  })
})

// Feature 011 T022 (FR-018): the 010 anvil tests moved to UpgradeAnvil.spec.ts. What stays here is
// the screen: the shared grid, the result banner, and equipping through the item tooltip.
describe("BlacksmithView anvil panel", () => {
  it("has no Equip or Unequip button inside the anvil in either mode", async () => {
    const wrapper = await mountWithSelectedSword()
    const equipLabels = (anvilId: string): string[] =>
      wrapper
        .get(`[data-testid="${anvilId}"]`)
        .findAll("button")
        .map((button) => button.text())
        .filter((label) => /equip/i.test(label))

    expect(equipLabels("upgrade-anvil")).toEqual([])
    await wrapper.get('[data-testid="mode-enhance"]').trigger("click")
    expect(equipLabels("enhance-anvil")).toEqual([])
  })

  it("shows the upgrade result banner the anvil reports", async () => {
    const wrapper = await mountWithSelectedSword()
    sendActionMock.mockResolvedValue(upgradeAnswer())

    await wrapper.get('[data-testid="upgrade-button"]').trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain("Upgrade Success!")
    expect(wrapper.text()).toContain("iron_sword ascended to +4.")
  })

  it("shows the dismantle banner and clears the selection", async () => {
    // The developer grant buttons name scrolls; the banner must not.
    vi.stubEnv("DEV", false)
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ gold: 40 }),
        result: { kind: "dismantle", refund: { gold: 40, diamonds: 0 } },
      },
    })
    const wrapper = await mountWithSelectedSword()

    await wrapper.get('[data-testid="dismantle-button"]').trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain("Refunded 40 gold")
    expect(wrapper.text()).not.toMatch(/scroll/i)
    expect(wrapper.text()).toContain("Select an item to upgrade")
  })

  it("passes the shown hero's equipment to the grid", async () => {
    seedPlayerState({
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id }, mage: {} },
      // Browsing another hero is allowed while a run is on another device (view-only).
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const wrapper = mount(BlacksmithView)
    mountedWrapper = wrapper
    const grid = () => wrapper.findComponent({ name: "InventoryGridStub" })

    expect(grid().props("equipped")).toEqual({ weapon: sword.id })

    useGameState().browseHero("mage")
    await flushPromises()

    expect(grid().props("equipped")).toEqual({})
  })

  // Review follow-up (T011): guards the screen's `enhanceMode={mode === "enhance"}` wiring.
  it("tells the grid to dim non-enhanceable tiles only in Enhance mode", async () => {
    seedPlayerState({ inventory: [sword] })
    const wrapper = mount(BlacksmithView)
    mountedWrapper = wrapper
    const grid = () => wrapper.findComponent({ name: "InventoryGridStub" })

    expect(grid().props("enhanceMode")).toBe(false)

    await mountedWrapper.get('[data-testid="mode-enhance"]').trigger("click")
    expect(grid().props("enhanceMode")).toBe(true)

    await mountedWrapper.get('[data-testid="mode-upgrade"]').trigger("click")
    expect(grid().props("enhanceMode")).toBe(false)
  })
})

// FR-018: tapping a tile selects it (the grid opens the tooltip); the tooltip's Equip/Unequip
// button reaches the screen as `equipToggle`.
describe("BlacksmithView equip through the tooltip", () => {
  it("selects the tapped item for the anvil", async () => {
    const wrapper = await mountWithSelectedSword()
    const grid = wrapper.findComponent({ name: "InventoryGridStub" })

    expect(grid.props("selectedItemId")).toBe(sword.id)
    expect(wrapper.get('[data-testid="upgrade-button"]').attributes("disabled")).toBeUndefined()
  })

  it("equips the item on the shown hero when the tooltip's Equip is clicked", async () => {
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          inventory: [sword],
          heroEquipment: { warrior: { weapon: sword.id } },
        }),
        result: { kind: "equip" },
      },
    })
    const wrapper = await mountWithSelectedSword()

    await wrapper.get('[data-testid="tooltip-equip-first-item"]').trigger("click")
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toMatchObject({
      type: "equip",
      itemId: sword.id,
      heroId: "warrior",
    })
    expect(wrapper.text()).toContain("Equipped")
  })

  it("unequips an item the hero wears", async () => {
    seedPlayerState({
      gold: 280,
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id } },
    })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ inventory: [sword], heroEquipment: { warrior: {} } }),
        result: { kind: "unequip" },
      },
    })
    mountedWrapper = mount(BlacksmithView)

    await mountedWrapper.get('[data-testid="tooltip-equip-first-item"]').trigger("click")
    await flushPromises()

    expect(sendActionMock.mock.calls[0][1]).toMatchObject({
      type: "unequip",
      heroId: "warrior",
      slot: "weapon",
    })
  })

  it("opens the transfer confirmation for an item another hero wears", async () => {
    // Jewelry: a sword cannot move between heroes (feature 031 class lock).
    const ring: Item = {
      ...sword,
      id: toItemId("ring-1"),
      baseId: "might_ring",
      slot: "ring",
      weaponType: undefined,
    }
    seedPlayerState({
      inventory: [ring],
      heroEquipment: { mage: { ring: ring.id } },
    })
    mountedWrapper = mount(BlacksmithView)
    expect(mountedWrapper.find('[data-testid="transfer-modal"]').exists()).toBe(false)

    await mountedWrapper.get('[data-testid="tooltip-equip-first-item"]').trigger("click")
    await flushPromises()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(mountedWrapper.get('[data-testid="transfer-modal"]').attributes("data-owner")).toBe(
      "mage"
    )
  })

  it("rolls back with the refusal text when the server refuses", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "ITEM_NOT_FOUND", message: "raw" } },
    })
    const wrapper = await mountWithSelectedSword()

    await wrapper.get('[data-testid="tooltip-equip-first-item"]').trigger("click")
    await flushPromises()

    expect(useGameState().currentHeroEquipped.value.weapon).toBeUndefined()
    expect(wrapper.get('[data-testid="action-notice-equipment"]').text()).toBe(
      playerMessageFor("ITEM_NOT_FOUND")
    )
  })

  it("equips a helmet like any other item (feature 008 T015, FR-011)", async () => {
    const helmet: Item = {
      id: toItemId("helm-1"),
      baseId: "plate_helm",
      slot: "helmet",
      rarity: "common",
      level: 2,
      baseStats: { ...getItemBase("plate_helm")?.baseStats } as Item["baseStats"],
      investedDiamonds: 0,
    }
    seedPlayerState({ gold: 180, diamonds: 10, materials: { scroll_low: 1 }, inventory: [helmet] })
    mountedWrapper = mount(BlacksmithView)
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
    expect(
      mountedWrapper.get('[data-testid="upgrade-button"]').attributes("disabled")
    ).toBeUndefined()
    expect(
      mountedWrapper.get('[data-testid="dismantle-button"]').attributes("disabled")
    ).toBeUndefined()
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          inventory: [helmet],
          heroEquipment: { warrior: { helmet: helmet.id } },
        }),
        result: { kind: "equip" },
      },
    })

    await mountedWrapper.get('[data-testid="tooltip-equip-first-item"]').trigger("click")
    await flushPromises()

    expect(sendActionMock.mock.calls[0][1]).toMatchObject({ type: "equip", itemId: helmet.id })
  })
})

// Feature 031 T009 (US2 AS2, spec Assumptions): the inventory tooltip shows the class-lock line for
// a wrong-class item, and the item can still be put on the anvil.
describe("BlacksmithView class lock line", () => {
  const clothHood: Item = {
    id: toItemId("hood-1"),
    baseId: "cloth_hood",
    slot: "helmet",
    rarity: "common",
    level: 2,
    baseStats: { ...getItemBase("cloth_hood")?.baseStats } as Item["baseStats"],
    investedDiamonds: 0,
  }

  it("shows the lock line in the inventory tooltip and no Equip button", async () => {
    seedPlayerState({ inventory: [clothHood] })
    mountedWrapper = mount(BlacksmithView, { attachTo: document.body })

    await mountedWrapper.get('[data-component="inventory-tiles"] [role="button"]').trigger("click")

    const lockLine = document.body.querySelector('[data-testid="item-class-lock"]')
    expect(lockLine?.textContent?.trim()).toBe("Can be equipped by Mage only")
    const labels = Array.from(document.body.querySelectorAll("button")).map((button) =>
      button.textContent?.trim()
    )
    expect(labels).not.toContain("Equip")
  })

  it("still puts a wrong-class item on the anvil", async () => {
    seedPlayerState({
      gold: 180,
      diamonds: 10,
      materials: { scroll_low: 1 },
      inventory: [clothHood],
    })
    mountedWrapper = mount(BlacksmithView)

    await mountedWrapper.get('[data-component="inventory-tiles"] [role="button"]').trigger("click")

    expect(
      mountedWrapper.get('[data-testid="upgrade-button"]').attributes("disabled")
    ).toBeUndefined()
    expect(
      mountedWrapper.get('[data-testid="dismantle-button"]').attributes("disabled")
    ).toBeUndefined()
  })
})

// Feature 011 T011 (FR-014, FR-018): the Upgrade | Enhance switch over one shared grid.
describe("BlacksmithView mode switch", () => {
  const helmet: Item = createItem({
    id: toItemId("helm-1"),
    baseId: "plate_helm",
    rarity: "common",
    level: 0,
  })

  const mountInMode = (): VueWrapper => {
    seedPlayerState({
      materials: { enhancement_stone: 2 },
      gold: 280,
      diamonds: 10,
      inventory: [helmet],
    })
    mountedWrapper = mount(BlacksmithView)
    return mountedWrapper
  }

  it("defaults to Upgrade and switches to Enhance with one click", async () => {
    const wrapper = mountInMode()
    const upgradeTab = wrapper.get('[data-testid="mode-upgrade"]')
    const enhanceTab = wrapper.get('[data-testid="mode-enhance"]')

    expect(wrapper.get('[data-testid="blacksmith-mode-switch"]').attributes("role")).toBe("tablist")
    expect(upgradeTab.attributes("aria-selected")).toBe("true")
    expect(enhanceTab.attributes("aria-selected")).toBe("false")
    expect(wrapper.find('[data-testid="upgrade-anvil"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enhance-anvil"]').exists()).toBe(false)

    await enhanceTab.trigger("click")

    expect(upgradeTab.attributes("aria-selected")).toBe("false")
    expect(enhanceTab.attributes("aria-selected")).toBe("true")
    expect(wrapper.find('[data-testid="enhance-anvil"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="upgrade-anvil"]').exists()).toBe(false)
  })

  it("keeps the same grid and the selected item across a mode change", async () => {
    const wrapper = mountInMode()
    await wrapper.get('[data-testid="select-first-item"]').trigger("click")
    const gridBefore = wrapper.get('[data-testid="select-first-item"]').element

    await wrapper.get('[data-testid="mode-enhance"]').trigger("click")

    expect(wrapper.get('[data-testid="select-first-item"]').element).toBe(gridBefore)
    // The selected helmet is un-enhanced and a stone is held, so Enhance is ready.
    expect(wrapper.get('[data-testid="enhance-button"]').attributes("disabled")).toBeUndefined()

    await wrapper.get('[data-testid="mode-upgrade"]').trigger("click")

    expect(wrapper.find('[data-testid="anvil-cost-block"]').exists()).toBe(true)
  })

  it("shows Enhance text without the word upgrade, and Upgrade text without enhance", async () => {
    const wrapper = mountInMode()
    await wrapper.get('[data-testid="select-first-item"]').trigger("click")

    // The mode buttons themselves name both words; scan the rest of the screen.
    const textOutsideSwitch = (): string => {
      const switchText = wrapper.get('[data-testid="blacksmith-mode-switch"]').text()
      return wrapper.text().replace(switchText, "")
    }
    expect(textOutsideSwitch().toLowerCase()).not.toContain("enhanc")

    await wrapper.get('[data-testid="mode-enhance"]').trigger("click")

    expect(textOutsideSwitch().toLowerCase()).not.toContain("upgrad")
  })

  // FR-017: the wrong word never appears in the wrong mode, in any state.
  it("keeps 'enhanc' out of the Upgrade anvil and 'upgrad' out of the Enhance anvil, in every state", async () => {
    const enhancedHelmet: Item = { ...helmet, options: [{ kind: "atkPct", value: 7 }] }
    const states: Item[][] = [[], [helmet], [enhancedHelmet]]
    for (const inventory of states) {
      seedPlayerState({ materials: { enhancement_stone: 0, purity_stone: 1 }, inventory })
      mountedWrapper = mount(BlacksmithView)
      if (inventory.length > 0) {
        await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
      }
      const upgradeText = mountedWrapper.get('[data-testid="upgrade-anvil"]').text().toLowerCase()
      expect(upgradeText).not.toContain("enhanc")
      await mountedWrapper.get('[data-testid="mode-enhance"]').trigger("click")
      const enhanceText = mountedWrapper.get('[data-testid="enhance-anvil"]').text().toLowerCase()
      expect(enhanceText).not.toContain("upgrad")
      mountedWrapper.unmount()
      mountedWrapper = null
    }
  })

  it("shows the empty-state text in Enhance mode when only jewelry and enhanced items remain", async () => {
    const ring = createItem({ id: toItemId("ring-1"), baseId: "dex_ring", rarity: "common" })
    const enhancedHelmet: Item = { ...helmet, options: [{ kind: "atkPct", value: 7 }] }
    seedPlayerState({ materials: { enhancement_stone: 2 }, inventory: [ring, enhancedHelmet] })
    mountedWrapper = mount(BlacksmithView)

    await mountedWrapper.get('[data-testid="mode-enhance"]').trigger("click")

    expect(mountedWrapper.get('[data-testid="enhance-anvil"]').text()).toContain(
      "Nothing to enhance: jewelry can't take stones, and enhanced items need a reset first."
    )
  })
})

// Feature 012 T010/T011 (FR-010, FR-011, US2 AC2/AC3/AC5): the Materials tab on the Blacksmith.
describe("BlacksmithView materials tab", () => {
  const openMaterialsTab = async (wrapper: VueWrapper): Promise<void> => {
    await wrapper.get('[data-testid="inventory-tab-materials"]').trigger("click")
  }
  const tooltip = (): Element | null =>
    document.body.querySelector('[data-testid="material-tooltip"]')

  it("shows the Gear and Materials tab row (AC3)", () => {
    seedPlayerState({ inventory: [sword] })
    mountedWrapper = mount(BlacksmithView, { attachTo: document.body })

    expect(mountedWrapper.find('[data-testid="inventory-tab-gear"]').exists()).toBe(true)
    expect(mountedWrapper.find('[data-testid="inventory-tab-materials"]').exists()).toBe(true)
  })

  it.each(["upgrade", "enhance"] as const)(
    "a tap on a material opens the tooltip and keeps the anvil's item in %s mode",
    async (mode) => {
      seedPlayerState({
        gold: 1000,
        inventory: [sword],
        materials: { scroll_medium: 2, enhancement_stone: 1 },
      })
      mountedWrapper = mount(BlacksmithView, { attachTo: document.body })
      await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
      await mountedWrapper.get(`[data-testid="mode-${mode}"]`).trigger("click")
      const grid = mountedWrapper.findComponent({ name: "InventoryGridStub" })
      expect(grid.props("selectedItemId")).toBe(sword.id)

      await openMaterialsTab(mountedWrapper)
      await mountedWrapper.get('[data-material="scroll_medium"]').trigger("click")

      expect(tooltip()?.textContent).toContain("Medium Upgrade Scroll")
      expect(grid.props("selectedItemId")).toBe(sword.id)
      ;(
        document.body.querySelector('[data-testid="material-tooltip"] button') as HTMLElement
      ).click()
      await flushPromises()
      expect(tooltip()).toBeNull()
    }
  )

  it("reads the scroll count by the selected item's rank and the stone counts from the materials (AC5)", async () => {
    seedPlayerState({
      gold: 1000,
      inventory: [sword],
      materials: { scroll_low: 3, scroll_medium: 9, enhancement_stone: 4, purity_stone: 1 },
    })
    mountedWrapper = mount(BlacksmithView, { attachTo: document.body })
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")

    expect(mountedWrapper.get('[data-testid="anvil-scroll-owned"]').text()).toContain("3")

    await mountedWrapper.get('[data-testid="mode-enhance"]').trigger("click")
    expect(mountedWrapper.get('[data-testid="enhance-stone-count"]').text()).toContain("4")
  })
})

// Feature 032 T002 (FR-001, FR-002, FR-003, FR-009): the Blacksmith fits a phone and shows one
// currency bar. happy-dom does not lay out, so the layout rules are read from Emotion's registered
// styles; Cypress (blacksmith-phone.cy.ts) proves the real positions.
describe("BlacksmithView phone layout (feature 032)", () => {
  const PHONE_QUERY = /@media\s*\(max-width:\s*54rem\)\s*\{([^}]*)\}/

  const mountEmpty = (): VueWrapper => {
    seedPlayerState()
    mountedWrapper = mount(BlacksmithView)
    return mountedWrapper
  }

  // The element's own rules, whitespace removed; `phone` holds the rules inside the 54rem query.
  const stylesOf = (element: Element): { wide: string; phone: string } => {
    const all = Array.from(element.classList)
      .map((name) => cache.registered[name] ?? "")
      .join("")
    const phoneMatch = PHONE_QUERY.exec(all)
    const squash = (text: string): string => text.replace(/\s+/g, "")
    return {
      wide: squash(all.replace(PHONE_QUERY, "")),
      phone: squash(phoneMatch?.[1] ?? ""),
    }
  }

  const panelOf = (wrapper: VueWrapper): Element => {
    const panel = wrapper.get('[data-testid="blacksmith-inventory-scroll"]').element.parentElement
    if (!panel) throw new Error("The inventory panel is missing")
    return panel
  }

  const orderOf = (text: string): number => Number(/order:(\d+)/.exec(text)?.[1] ?? Number.NaN)

  it("renders no currency bar of its own (the shell has one)", () => {
    const wrapper = mountEmpty()
    expect(wrapper.find('[data-testid="currency-bar-stub"]').exists()).toBe(false)
  })

  it("holds the header, mode switch, body and equipment notice in the scroll wrapper", () => {
    const wrapper = mountEmpty()
    const scroll = wrapper.get('[data-testid="blacksmith-scroll"]').element
    expect(scroll.querySelector("header")).not.toBeNull()
    expect(scroll.querySelector('[data-testid="blacksmith-mode-switch"]')).not.toBeNull()
    expect(scroll.querySelector("section")).not.toBeNull()
    expect(scroll.querySelector('[data-testid="blacksmith-notice"]')).not.toBeNull()
    // The wrapper is a direct child of the root.
    expect(scroll.parentElement).toBe(wrapper.element)
  })

  it("keeps the result banner outside the scroll wrapper", async () => {
    const wrapper = await mountWithSelectedSword()
    sendActionMock.mockResolvedValue(upgradeAnswer())
    await wrapper.get('[data-testid="upgrade-button"]').trigger("click")
    await flushPromises()

    const bannerTitle = wrapper.findAll("div").find((div) => div.text() === "Upgrade Success!")
    if (!bannerTitle) throw new Error("The result banner is not shown")
    const scroll = wrapper.get('[data-testid="blacksmith-scroll"]').element
    expect(scroll.contains(bannerTitle.element)).toBe(false)
    // The banner box is a direct child of the root, which stays its positioning parent.
    expect(bannerTitle.element.parentElement?.parentElement).toBe(wrapper.element)
  })

  it("keeps the transfer modal a direct child of the root, outside the scroll wrapper", async () => {
    const ring: Item = {
      ...sword,
      id: toItemId("ring-1"),
      baseId: "might_ring",
      slot: "ring",
      weaponType: undefined,
    }
    seedPlayerState({ inventory: [ring], heroEquipment: { mage: { ring: ring.id } } })
    mountedWrapper = mount(BlacksmithView)
    await mountedWrapper.get('[data-testid="tooltip-equip-first-item"]').trigger("click")
    await flushPromises()

    const modal = mountedWrapper.get('[data-testid="transfer-modal"]').element
    expect(modal.parentElement).toBe(mountedWrapper.element)
    const scroll = mountedWrapper.get('[data-testid="blacksmith-scroll"]').element
    expect(scroll.contains(modal)).toBe(false)
  })

  it("keeps the material tooltip outside the scroll wrapper", async () => {
    seedPlayerState({ inventory: [sword], materials: { scroll_medium: 2 } })
    mountedWrapper = mount(BlacksmithView, { attachTo: document.body })
    await mountedWrapper.get('[data-testid="inventory-tab-materials"]').trigger("click")
    await mountedWrapper.get('[data-material="scroll_medium"]').trigger("click")

    // The tooltip is teleported to <body>, so it can never sit inside the scroll wrapper.
    const tooltip = document.body.querySelector('[data-testid="material-tooltip"]')
    if (!tooltip) throw new Error("The material tooltip is not shown")
    const scroll = mountedWrapper.get('[data-testid="blacksmith-scroll"]').element
    expect(scroll.contains(tooltip)).toBe(false)
    expect(mountedWrapper.element.contains(tooltip)).toBe(false)
  })

  it("scrolls the wrapper on a phone only, and the wrapper is not positioned", () => {
    const wrapper = mountEmpty()
    const { wide, phone } = stylesOf(wrapper.get('[data-testid="blacksmith-scroll"]').element)
    expect(wide).toContain("flex:1")
    expect(wide).toContain("min-height:0")
    expect(wide).not.toContain("overflow-y")
    expect(wide).not.toContain("position:")
    expect(phone).toContain("overflow-y:auto")
    expect(phone).not.toContain("position:")
  })

  it("puts the equipment notice after the body when wide and before it on a phone", () => {
    const wrapper = mountEmpty()
    const body = stylesOf(wrapper.get("section").element)
    const notice = stylesOf(wrapper.get('[data-testid="blacksmith-notice"]').element)
    const header = stylesOf(wrapper.get("header").element)
    const modeSwitch = stylesOf(wrapper.get('[data-testid="blacksmith-mode-switch"]').element)

    expect(orderOf(header.wide)).toBeLessThan(orderOf(modeSwitch.wide))
    expect(orderOf(modeSwitch.wide)).toBeLessThan(orderOf(body.wide))
    expect(orderOf(notice.wide)).toBeGreaterThan(orderOf(body.wide))
    // Below 54rem: between the mode switch and the body.
    expect(orderOf(notice.phone)).toBeGreaterThan(orderOf(modeSwitch.wide))
    expect(orderOf(notice.phone)).toBeLessThan(orderOf(body.wide))
  })

  it("keeps the wide layout rules (FR-003)", () => {
    const wrapper = mountEmpty()
    const root = stylesOf(wrapper.element)
    expect(root.wide).toContain("position:relative")
    expect(root.wide).toContain("overflow:hidden")
    expect(root.wide).toContain("max-height:100vh")
    expect(root.wide).not.toContain("padding:")
    expect(root.wide).not.toContain("gap:")

    const body = stylesOf(wrapper.get("section").element)
    expect(body.wide).toContain("grid-template-columns:minmax(0,2fr)minmax(17.5rem,1fr)")

    const panel = stylesOf(panelOf(wrapper))
    expect(panel.wide).toContain("padding:")
    expect(panel.wide).toContain("border:")
    expect(panel.wide).toContain("background:")
    expect(panel.wide).toContain("box-shadow:")
  })

  it("flattens the inventory panel and lets the tile area grow with its tiles on a phone", () => {
    const wrapper = mountEmpty()
    const body = stylesOf(wrapper.get("section").element)
    expect(body.phone).toContain("grid-template-rows:autoauto")
    expect(body.phone).toContain("flex:none")

    const panel = stylesOf(panelOf(wrapper))
    expect(panel.phone).toContain("padding:0")
    expect(panel.phone).toContain("border:none")
    expect(panel.phone).toContain("background:transparent")
    expect(panel.phone).toContain("box-shadow:none")
    expect(panel.phone).toContain("backdrop-filter:none")

    const tileArea = stylesOf(wrapper.get('[data-testid="blacksmith-inventory-scroll"]').element)
    expect(tileArea.phone).toContain("flex:none")
    expect(tileArea.phone).toContain("overflow-y:visible")
    expect(tileArea.phone).toContain("padding-right:0")
  })
})

// Feature 032 T018 (research R11.3): a notice belongs to the moment it was made, so a mode switch
// and leaving the tab clear both anvil scopes.
describe("BlacksmithView anvil notices (feature 032)", () => {
  const helmet: Item = createItem({
    id: toItemId("helm-1"),
    baseId: "plate_helm",
    rarity: "common",
    level: 0,
  })

  // A run on another device refuses every action locally and writes the scope's notice.
  const mountWithBothNotices = async (): Promise<VueWrapper> => {
    seedPlayerState({
      materials: { enhancement_stone: 2 },
      inventory: [helmet],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    mountedWrapper = mount(BlacksmithView)
    const actions = usePlayerActions()
    await actions.upgradeItem(helmet.id)
    await actions.enhanceItem(helmet.id)
    expect(actions.noticeFor("upgrade")).not.toBeNull()
    expect(actions.noticeFor("enhancement")).not.toBeNull()
    return mountedWrapper
  }

  it.each([
    ["Upgrade to Enhance", "mode-enhance"],
    ["Enhance to Upgrade", "mode-upgrade"],
  ])("clears both notices when switching %s", async (_label, targetTestId) => {
    const wrapper = await mountWithBothNotices()
    // Start from the other mode so the click is a real switch.
    if (targetTestId === "mode-upgrade") {
      await wrapper.get('[data-testid="mode-enhance"]').trigger("click")
      const actions = usePlayerActions()
      await actions.upgradeItem(helmet.id)
      await actions.enhanceItem(helmet.id)
    }

    await wrapper.get(`[data-testid="${targetTestId}"]`).trigger("click")

    expect(usePlayerActions().noticeFor("upgrade")).toBeNull()
    expect(usePlayerActions().noticeFor("enhancement")).toBeNull()
  })

  it("clears both notices when the view unmounts", async () => {
    const wrapper = await mountWithBothNotices()

    wrapper.unmount()
    mountedWrapper = null

    expect(usePlayerActions().noticeFor("upgrade")).toBeNull()
    expect(usePlayerActions().noticeFor("enhancement")).toBeNull()
  })
})

// Feature 035 (FR-013): banners name the item, slot and hero, never a raw id.
describe("BlacksmithView banner texts", () => {
  const dexSword: Item = { ...sword, id: toItemId("dex-1"), baseId: "dex_sword" }

  it("says which item went into which slot", async () => {
    seedPlayerState({ inventory: [dexSword] })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          inventory: [dexSword],
          heroEquipment: { warrior: { weapon: dexSword.id } },
        }),
        result: { kind: "equip" },
      },
    })
    mountedWrapper = mount(BlacksmithView)

    await mountedWrapper.get('[data-testid="tooltip-equip-first-item"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.text()).toContain("Sword of Dexterity now in Weapon slot.")
    expect(mountedWrapper.text()).not.toContain("dex_sword")
  })

  it("says which item returned to the inventory", async () => {
    seedPlayerState({
      inventory: [dexSword],
      heroEquipment: { warrior: { weapon: dexSword.id } },
    })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ inventory: [dexSword], heroEquipment: { warrior: {} } }),
        result: { kind: "unequip" },
      },
    })
    mountedWrapper = mount(BlacksmithView)

    await mountedWrapper.get('[data-testid="tooltip-equip-first-item"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.text()).toContain("Sword of Dexterity returned to inventory.")
    expect(mountedWrapper.text()).not.toContain("dex_sword")
  })

  it("says which item moved to which hero by name", async () => {
    const ring: Item = {
      ...sword,
      id: toItemId("ring-2"),
      baseId: "might_ring",
      slot: "ring",
      weaponType: undefined,
    }
    seedPlayerState({ inventory: [ring], heroEquipment: { mage: { ring: ring.id } } })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          inventory: [ring],
          heroEquipment: { warrior: { ring: ring.id }, mage: {} },
        }),
        result: { kind: "equip" },
      },
    })
    mountedWrapper = mount(BlacksmithView)
    await mountedWrapper.get('[data-testid="tooltip-equip-first-item"]').trigger("click")
    await flushPromises()

    mountedWrapper.findComponent({ name: "TransferConfirmModalStub" }).vm.$emit("confirm")
    await flushPromises()

    expect(mountedWrapper.text()).toContain(`${itemDisplayName("might_ring")} moved to Warrior.`)
    expect(mountedWrapper.text()).not.toContain("might_ring")
    expect(mountedWrapper.text()).not.toContain("moved to warrior")
  })

  it("names the item in the upgrade banner", async () => {
    const upgradedSword: Item = { ...dexSword, level: 5 }
    seedPlayerState({
      gold: 5000,
      diamonds: 50,
      materials: { scroll_low: 5 },
      inventory: [upgradedSword],
    })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ inventory: [{ ...upgradedSword, level: 6 }] }),
        result: {
          kind: "upgrade",
          success: true,
          previousLevel: 5,
          newLevel: 6,
          leveledDown: false,
          spent: { gold: 280, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
        },
      },
    })
    mountedWrapper = mount(BlacksmithView)
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
    await mountedWrapper.get('[data-testid="upgrade-button"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.text()).toContain("Sword of Dexterity ascended to +6.")
  })
})

// Feature 044 T024 (contracts/tutorial-ui.md U4a)
describe("BlacksmithView tutorial markers", () => {
  it("has each target exactly once", async () => {
    seedPlayerState()
    mountedWrapper = mount(BlacksmithView)
    expect(
      mountedWrapper.findAll('[data-tutorial-target="blacksmithModes"]'),
      "blacksmithModes"
    ).toHaveLength(1)
    expect(
      mountedWrapper.findAll('[data-tutorial-target="blacksmithInventory"]'),
      "blacksmithInventory"
    ).toHaveLength(1)
  })
})
