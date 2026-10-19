import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { defineComponent, h } from "vue"
import { EnhancementView } from "@/components/meta/EnhancementView"
import { useGameState } from "@/composables/useGameState"
import { useConnection } from "@/composables/useConnection"
import { playerMessageFor } from "@/data/playerMessages"
import { getItemBase, listItemBases } from "@/data/items.catalog"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import { RARITIES } from "@/types/item"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import type { Item } from "@/types/item"
import { buildPlayerStateDto, resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

const sendActionMock = vi.hoisted(() => vi.fn())
const devGrantMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/runs", () => ({ devGrant: devGrantMock }))
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn(async () => ({ ok: true, data: buildPlayerStateDto() })) }))

// Heavy children are stubbed. The inventory stub offers one button that selects the first item,
// so a spec can pick an item without the real grid. `@/components/shared/Button` is deliberately
// NOT stubbed: the action labels and pending states render inside it.
vi.mock("@/components/meta/InventoryGrid", () => ({
  InventoryGrid: defineComponent({
    name: "InventoryGridStub",
    emits: ["select", "equipToggle"],
    setup(_props, { emit }) {
      const game = useGameState()
      return () =>
        h(
          "button",
          {
            "data-testid": "select-first-item",
            onClick: () => emit("select", game.state.inventory[0]),
          },
          "select"
        )
    },
  }),
}))
vi.mock("@/components/meta/CurrencyBar", () => ({
  CurrencyBar: defineComponent({ name: "CurrencyBarStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/ItemCard", () => ({
  ItemCard: defineComponent({ name: "ItemCardStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/TransferConfirmModal", () => ({
  TransferConfirmModal: defineComponent({
    name: "TransferConfirmModalStub",
    setup: () => () => null,
  }),
}))

const GRANT_LABELS = ["+ Random Item", "+ All gear", "+ 25 Diamonds", "+ 500 Gold"]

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
    state: buildPlayerStateDto({ diamonds: 8, inventory: [{ ...sword, level: 4 }] }),
    result: {
      kind: "upgrade",
      success: true,
      previousLevel: 3,
      newLevel: 4,
      leveledDown: false,
      diamondsSpent: 2,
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

const buttonWithText = (wrapper: VueWrapper, label: string) =>
  wrapper.findAll("button").find((button) => button.text() === label)

const mountWithSelectedSword = async (): Promise<VueWrapper> => {
  seedPlayerState({ diamonds: 10, inventory: [sword] })
  mountedWrapper = mount(EnhancementView)
  await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
  return mountedWrapper
}

// Feature 007 T024 removed the local grant buttons; T053 brings them back, wired to the dev
// endpoints through useDevTools (components never import `@/api`).
describe("EnhancementView developer grant buttons", () => {
  it("renders the grant buttons in development", () => {
    vi.stubEnv("DEV", true)
    seedPlayerState()
    mountedWrapper = mount(EnhancementView)

    const text = mountedWrapper.text()
    for (const label of GRANT_LABELS) {
      expect(text, label).toContain(label)
    }
  })

  it("renders none of them outside development", () => {
    vi.stubEnv("DEV", false)
    seedPlayerState()
    mountedWrapper = mount(EnhancementView)

    const text = mountedWrapper.text()
    for (const label of GRANT_LABELS) {
      expect(text, label).not.toContain(label)
    }
  })

  it.each([
    ["+ 25 Diamonds", { diamonds: 25 }],
    ["+ 500 Gold", { gold: 500 }],
  ])("%s asks the dev endpoint for the grant", async (label, request) => {
    vi.stubEnv("DEV", true)
    seedPlayerState()
    devGrantMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto({ gold: 500 }) })
    mountedWrapper = mount(EnhancementView)

    await buttonWithText(mountedWrapper, label)?.trigger("click")
    await flushPromises()

    expect(devGrantMock).toHaveBeenCalledWith(request)
  })

  it("+ Random Item grants one item of a catalog base and rarity", async () => {
    vi.stubEnv("DEV", true)
    seedPlayerState()
    devGrantMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    mountedWrapper = mount(EnhancementView)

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
    mountedWrapper = mount(EnhancementView)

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

describe("EnhancementView upgrade (server action)", () => {
  it("disables the button and marks it pending while the request is in flight", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = await mountWithSelectedSword()
    const button = buttonWithText(wrapper, "Upgrade")
    expect(button?.attributes("disabled")).toBeUndefined()

    await button?.trigger("click")
    const pendingButton = buttonWithText(wrapper, "Upgrade")
    expect(pendingButton?.attributes("disabled")).toBeDefined()
    expect(pendingButton?.attributes("data-pending")).toBe("true")
    expect(sendActionMock).toHaveBeenCalledTimes(1)

    answerRequest(upgradeAnswer())
    await flushPromises()
    expect(buttonWithText(wrapper, "Upgrade")?.attributes("data-pending")).toBe("false")
  })

  it("shows the server's result", async () => {
    const wrapper = await mountWithSelectedSword()
    // Built after the seed, so its version is the newer one.
    sendActionMock.mockResolvedValue(upgradeAnswer())

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain("Upgrade Success!")
    expect(useGameState().state.diamonds).toBe(8)
  })

  it("shows the refusal's text from playerMessages", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "NOT_ENOUGH_DIAMONDS", message: "raw" } },
    })
    const wrapper = await mountWithSelectedSword()

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain(playerMessageFor("NOT_ENOUGH_DIAMONDS"))
    expect(wrapper.text()).not.toContain("raw")
  })

  it("shows the connection text when the request can't be delivered", async () => {
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
    const wrapper = await mountWithSelectedSword()

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain(playerMessageFor("unreachable"))
  })
})

describe("EnhancementView dismantle and equip (server actions)", () => {
  it("disables Dismantle while its request is in flight and shows the refund afterwards", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = await mountWithSelectedSword()

    await buttonWithText(wrapper, "Dismantle")?.trigger("click")
    expect(buttonWithText(wrapper, "Dismantle")?.attributes("data-pending")).toBe("true")

    answerRequest({
      ok: true,
      data: {
        state: buildPlayerStateDto({ gold: 40 }),
        result: { kind: "dismantle", refund: { gold: 40, diamonds: 0 } },
      },
    })
    await flushPromises()
    expect(wrapper.text()).toContain("Refunded 40 gold")
  })

  it("equips on the server and rolls back with the refusal text when it is refused", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "ITEM_NOT_FOUND", message: "raw" } },
    })
    const wrapper = await mountWithSelectedSword()

    await buttonWithText(wrapper, "Equip")?.trigger("click")
    await flushPromises()

    expect(useGameState().currentHeroEquipped.value.weapon).toBeUndefined()
    expect(wrapper.get('[data-testid="action-notice-equipment"]').text()).toBe(
      playerMessageFor("ITEM_NOT_FOUND")
    )
  })
})

describe("EnhancementView with an item from a running run", () => {
  it("disables Upgrade, Equip and Dismantle when the selected item is locked", async () => {
    seedPlayerState({
      diamonds: 10,
      inventory: [sword],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [sword.id] },
    })
    mountedWrapper = mount(EnhancementView)
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")

    expect(buttonWithText(mountedWrapper, "Upgrade")?.attributes("disabled")).toBeDefined()
    expect(buttonWithText(mountedWrapper, "Dismantle")?.attributes("disabled")).toBeDefined()
    expect(buttonWithText(mountedWrapper, "Equip")?.attributes("disabled")).toBeDefined()
    await buttonWithText(mountedWrapper, "Upgrade")?.trigger("click")
    await buttonWithText(mountedWrapper, "Dismantle")?.trigger("click")
    await buttonWithText(mountedWrapper, "Equip")?.trigger("click")
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("enables them again once the run has ended", async () => {
    seedPlayerState({
      diamonds: 10,
      inventory: [sword],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [sword.id] },
    })
    mountedWrapper = mount(EnhancementView)
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")

    seedPlayerState({ diamonds: 10, inventory: [sword], activeRunRef: null })
    await flushPromises()

    expect(buttonWithText(mountedWrapper, "Upgrade")?.attributes("disabled")).toBeUndefined()
    expect(buttonWithText(mountedWrapper, "Dismantle")?.attributes("disabled")).toBeUndefined()
    expect(buttonWithText(mountedWrapper, "Equip")?.attributes("disabled")).toBeUndefined()
  })
})

describe("EnhancementView while a run is on another device (view-only)", () => {
  it("shows the browsed hero's equipment for the selected item", async () => {
    seedPlayerState({
      diamonds: 10,
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id } },
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    mountedWrapper = mount(EnhancementView)
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
    expect(buttonWithText(mountedWrapper, "Unequip")).toBeDefined()

    useGameState().browseHero("mage")
    await flushPromises()

    expect(buttonWithText(mountedWrapper, "Equip")).toBeDefined()
    expect(buttonWithText(mountedWrapper, "Unequip")).toBeUndefined()
  })
})

// Feature 008 T015 (FR-011): the Blacksmith treats an item of a new slot like any other item.
describe("EnhancementView with a helmet", () => {
  const helmet: Item = {
    id: toItemId("helm-1"),
    baseId: "plate_helm",
    slot: "helmet",
    rarity: "common",
    level: 2,
    baseStats: { ...getItemBase("plate_helm")?.baseStats } as Item["baseStats"],
    investedDiamonds: 0,
  }

  it("a helmet can be selected and equipped; upgrade and dismantle are enabled", async () => {
    seedPlayerState({ diamonds: 10, inventory: [helmet] })
    mountedWrapper = mount(EnhancementView)
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")

    expect(buttonWithText(mountedWrapper, "Upgrade")?.attributes("disabled")).toBeUndefined()
    expect(buttonWithText(mountedWrapper, "Dismantle")?.attributes("disabled")).toBeUndefined()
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
    await buttonWithText(mountedWrapper, "Equip")?.trigger("click")
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toMatchObject({
      type: "equip",
      itemId: helmet.id,
    })
  })
})

// Feature 009 T010 (*guarding*): the Enhancement screen shows no class match marker (contract "UI
// rules"). The inventory grid is stubbed here, so the spec also checks that the screen does not
// ask the grid for markers.
describe("EnhancementView class match markers", () => {
  it("shows none and does not pass showClassMatch to the inventory grid", () => {
    const helm = createItem({ id: toItemId("helm-1"), baseId: "plate_helm", rarity: "common" })
    seedPlayerState({ inventory: [helm] })
    mountedWrapper = mount(EnhancementView)

    expect(mountedWrapper.find('[data-testid="class-match"]').exists()).toBe(false)
    const grid = mountedWrapper.findComponent({ name: "InventoryGridStub" })
    expect(grid.exists()).toBe(true)
    expect(grid.vm.$attrs.showClassMatch).toBeUndefined()
  })
})
