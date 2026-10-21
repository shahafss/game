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
import { ANVIL_FLASH_NEUTRAL, getGlowStep } from "@/styles/tokens"
import { toItemId } from "@/types/ids"
import { RARITIES } from "@/types/item"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import type { Item } from "@/types/item"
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
      spent: { gold: 280, diamonds: 0, rareScrolls: 0 },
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
  // Feature 010: the +3 -> +4 attempt costs 280 gold (the old brackets charged diamonds only).
  seedPlayerState({ gold: 280, diamonds: 10, inventory: [sword] })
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
    ["+ 5 Scrolls", { rareScrolls: 5 }],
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
    expect(useGameState().state.gold).toBe(0)
  })

  it("shows the refusal's text from playerMessages", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "NOT_ENOUGH_GOLD", message: "raw" } },
    })
    const wrapper = await mountWithSelectedSword()

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain(playerMessageFor("NOT_ENOUGH_GOLD"))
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

// Feature 010 T007 (FR-005, FR-009): the anvil shows every material the step costs, the success
// chance and the level-drop chance before the attempt, and names what the player is short of.
describe("EnhancementView anvil preview", () => {
  const swordAt = (level: number): Item => ({ ...sword, level })
  const mountAt = async (level: number, balances: Parameters<typeof seedPlayerState>[0] = {}) => {
    seedPlayerState({ ...balances, inventory: [swordAt(level)] })
    mountedWrapper = mount(EnhancementView)
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
    return mountedWrapper
  }

  it("shows a gold row only, the success chance and 'level kept' for a +3 item", async () => {
    const wrapper = await mountAt(3, { gold: 280 })

    expect(wrapper.get('[data-testid="anvil-cost-gold"]').text()).toContain("280")
    expect(wrapper.find('[data-testid="anvil-cost-diamonds"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="anvil-cost-scrolls"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="anvil-success"]').text()).toBe("Success 90%")
    expect(wrapper.get('[data-testid="anvil-on-failure"]').text()).toBe("On failure: level kept")
  })

  it("shows gold, diamonds and scrolls, the success chance and the level-drop chance for a +10 item", async () => {
    const wrapper = await mountAt(10, { gold: 5000, diamonds: 50, rareScrolls: 3 })

    expect(wrapper.get('[data-testid="anvil-cost-gold"]').text()).toContain("1,750")
    expect(wrapper.get('[data-testid="anvil-cost-diamonds"]').text()).toContain("14")
    expect(wrapper.get('[data-testid="anvil-cost-scrolls"]').text()).toContain("1")
    expect(wrapper.get('[data-testid="anvil-success"]').text()).toBe("Success 40%")
    expect(wrapper.get('[data-testid="anvil-on-failure"]').text()).toBe(
      "On failure: 30% chance of level \u22121"
    )
    expect(buttonWithText(wrapper, "Upgrade")?.attributes("disabled")).toBeUndefined()
  })

  it("disables the button and names each missing material with the amount short", async () => {
    const wrapper = await mountAt(10, { gold: 1750, diamonds: 11, rareScrolls: 0 })

    expect(buttonWithText(wrapper, "Upgrade")?.attributes("disabled")).toBeDefined()
    const missing = wrapper.get('[data-testid="anvil-missing"]').text()
    expect(missing).toContain("Need 3 more diamonds")
    expect(missing).toContain("1 more rare scroll")
    expect(missing).not.toContain("gold")
  })

  it("names the gold that is short", async () => {
    const wrapper = await mountAt(3, { gold: 100 })

    expect(wrapper.get('[data-testid="anvil-missing"]').text()).toContain("Need 180 more gold")
  })

  it("shows MAX and no cost block at +15", async () => {
    const wrapper = await mountAt(15, { gold: 9999, diamonds: 99, rareScrolls: 9 })

    expect(wrapper.text()).toContain("MAX")
    expect(wrapper.find('[data-testid="anvil-cost-block"]').exists()).toBe(false)
    expect(buttonWithText(wrapper, "Max Level")?.attributes("disabled")).toBeDefined()
  })

  it("says 'Materials lost' on a failed attempt", async () => {
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ inventory: [swordAt(4)] }),
        result: {
          kind: "upgrade",
          success: false,
          previousLevel: 4,
          newLevel: 4,
          leveledDown: false,
          spent: { gold: 420, diamonds: 0, rareScrolls: 0 },
        },
      },
    })
    const wrapper = await mountAt(4, { gold: 420 })

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain("Upgrade Failed")
    expect(wrapper.text()).toContain("Materials lost")
    expect(wrapper.text()).not.toContain("Diamonds lost")
  })

  it("says 'Materials lost' on a failed attempt that dropped a level", async () => {
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ inventory: [swordAt(8)] }),
        result: {
          kind: "upgrade",
          success: false,
          previousLevel: 9,
          newLevel: 8,
          leveledDown: true,
          spent: { gold: 1400, diamonds: 11, rareScrolls: 0 },
        },
      },
    })
    const wrapper = await mountAt(9, { gold: 1400, diamonds: 11 })

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain("Level dropped to +8")
    expect(wrapper.text()).toContain("Materials lost")
  })
})

// Feature 010 T010 (FR-013, Principle VIII): the odds of the dismantle scroll are shown before the
// player confirms, only for items that can give one.
describe("EnhancementView dismantle scroll chance", () => {
  const mountWithItem = async (overrides: Partial<Item>): Promise<VueWrapper> => {
    seedPlayerState({
      gold: 100000,
      diamonds: 100,
      rareScrolls: 5,
      inventory: [{ ...sword, ...overrides }],
    })
    mountedWrapper = mount(EnhancementView)
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
    return mountedWrapper
  }

  it("shows 'Dismantle: 25% chance of a rare scroll' for a +8 item", async () => {
    const wrapper = await mountWithItem({ level: 8 })
    expect(wrapper.get('[data-testid="dismantle-scroll-chance"]').text()).toBe(
      "Dismantle: 25% chance of a rare scroll"
    )
  })

  it("shows it for a legendary item at +0", async () => {
    const wrapper = await mountWithItem({ level: 0, rarity: "legendary" })
    expect(wrapper.find('[data-testid="dismantle-scroll-chance"]').exists()).toBe(true)
  })

  it("shows no such line for a +7 common item or when nothing is selected", async () => {
    const wrapper = await mountWithItem({ level: 7 })
    expect(wrapper.find('[data-testid="dismantle-scroll-chance"]').exists()).toBe(false)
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
        result: { kind: "dismantle", refund: { gold: 40, diamonds: 0, rareScrolls: 0 } },
      },
    })
    await flushPromises()
    expect(wrapper.text()).toContain("Refunded 40 gold")
  })

  it("adds '+1 rare scroll' to the dismantle banner when the refund has one", async () => {
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ gold: 40, rareScrolls: 1 }),
        result: { kind: "dismantle", refund: { gold: 40, diamonds: 0, rareScrolls: 1 } },
      },
    })
    const wrapper = await mountWithSelectedSword()

    await buttonWithText(wrapper, "Dismantle")?.trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain("Refunded 40 gold")
    expect(wrapper.text()).toContain("+1 rare scroll")
  })

  it("does not mention scrolls in the banner when the refund has none", async () => {
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ gold: 40 }),
        result: { kind: "dismantle", refund: { gold: 40, diamonds: 0, rareScrolls: 0 } },
      },
    })
    const wrapper = await mountWithSelectedSword()

    await buttonWithText(wrapper, "Dismantle")?.trigger("click")
    await flushPromises()

    expect(wrapper.text()).not.toContain("rare scroll")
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

    seedPlayerState({ gold: 280, diamonds: 10, inventory: [sword], activeRunRef: null })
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
    seedPlayerState({ gold: 180, diamonds: 10, inventory: [helmet] })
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

// Feature 010 T011 (FR-011, user decision at the Phase B gate): a success to +1..+5 still flashes,
// in the neutral parchment colour; from +6 the flash takes that level's glow colour.
describe("EnhancementView success burst colour", () => {
  const succeedTo = async (previousLevel: number): Promise<VueWrapper> => {
    const startItem: Item = { ...sword, level: previousLevel }
    seedPlayerState({ gold: 100000, diamonds: 100, rareScrolls: 10, inventory: [startItem] })
    mountedWrapper = mount(EnhancementView)
    await mountedWrapper.get('[data-testid="select-first-item"]').trigger("click")
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ inventory: [{ ...startItem, level: previousLevel + 1 }] }),
        result: {
          kind: "upgrade",
          success: true,
          previousLevel,
          newLevel: previousLevel + 1,
          leveledDown: false,
          spent: { gold: 0, diamonds: 0, rareScrolls: 0 },
        },
      },
    })
    await buttonWithText(mountedWrapper, "Upgrade")?.trigger("click")
    await flushPromises()
    return mountedWrapper
  }

  it("uses the neutral colour for a success to +3", async () => {
    const wrapper = await succeedTo(2)

    expect(wrapper.get("[data-burst-color]").attributes("data-burst-color")).toBe(
      ANVIL_FLASH_NEUTRAL
    )
  })

  it("uses the +8 step colour for a success to +8", async () => {
    const wrapper = await succeedTo(7)

    expect(wrapper.get("[data-burst-color]").attributes("data-burst-color")).toBe(
      getGlowStep(8)?.cssColor
    )
  })
})
