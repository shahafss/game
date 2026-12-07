import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { defineComponent, h, type Component } from "vue"
import { CharacterView } from "@/components/meta/CharacterView"
import { useGameState } from "@/composables/useGameState"
import { playerMessageFor } from "@/data/playerMessages"
import { createItem } from "@/data/itemFactory"
import { toItemId } from "@/types/ids"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import type { Item } from "@/types/item"
import type { MaterialStack } from "@/types/material"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 007 T024: equip and unequip from the Character tab are server actions. They show their
// change at once, mark the screen pending while the request is in flight, and say why when the
// server refuses them.

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

// The inventory stub offers one button that toggles the first item. The other children are
// stubbed because this spec is about the equip actions, not about the paper doll or the stats.
vi.mock("@/components/meta/InventoryGrid", async () => {
  // The stub also renders the real grid, so the specs see the tab row and the material tiles
  // (feature 012 T010/T011).
  const actual = await vi.importActual<{ InventoryGrid: Component }>(
    "@/components/meta/InventoryGrid"
  )
  return {
    InventoryGrid: defineComponent({
      name: "InventoryGridStub",
      inheritAttrs: false,
      emits: ["select", "equipToggle", "openMaterial"],
      setup(_props, { emit, attrs }) {
        const game = useGameState()
        return () => [
          h(
            "button",
            {
              "data-testid": "toggle-first-item",
              onClick: () => emit("equipToggle", game.state.inventory[0]),
            },
            "toggle"
          ),
          h(actual.InventoryGrid, {
            ...attrs,
            onSelect: (item: Item) => emit("select", item),
            onEquipToggle: (item: Item) => emit("equipToggle", item),
            onOpenMaterial: (stack: MaterialStack) => emit("openMaterial", stack),
          }),
        ]
      },
    }),
  }
})
vi.mock("@/components/meta/PaperDollView", () => ({
  PaperDollView: defineComponent({ name: "PaperDollViewStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/CharacterStatsPanel", () => ({
  CharacterStatsPanel: defineComponent({
    name: "CharacterStatsPanelStub",
    setup: () => () => null,
  }),
}))
vi.mock("@/components/meta/TransferConfirmModal", () => ({
  TransferConfirmModal: defineComponent({
    name: "TransferConfirmModalStub",
    setup: () => () => null,
  }),
}))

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

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  sendActionMock.mockReset()
  resetPlayerState()
  seedPlayerState({ inventory: [sword] })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const mountView = (): VueWrapper => {
  mountedWrapper = mount(CharacterView)
  return mountedWrapper
}

describe("CharacterView equipment actions", () => {
  it("equips on the server, shows the item at once and marks the screen pending", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = mountView()

    await wrapper.get('[data-testid="toggle-first-item"]').trigger("click")

    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "equip",
      itemId: "sword-1",
      heroId: "warrior",
    })
    expect(useGameState().currentHeroEquipped.value.weapon).toBe("sword-1")
    expect(wrapper.get('[data-component="character-view"]').attributes("data-pending")).toBe("true")

    answerRequest({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          inventory: [sword],
          heroEquipment: { warrior: { weapon: sword.id } },
        }),
        result: { kind: "ok" },
      },
    })
    await flushPromises()
    expect(wrapper.get('[data-component="character-view"]').attributes("data-pending")).toBe(
      "false"
    )
  })

  it("unequips an equipped item on the server", async () => {
    seedPlayerState({ inventory: [sword], heroEquipment: { warrior: { weapon: sword.id } } })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: { state: buildPlayerStateDto({ inventory: [sword] }), result: { kind: "ok" } },
    })
    const wrapper = mountView()

    await wrapper.get('[data-testid="toggle-first-item"]').trigger("click")
    await flushPromises()

    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "unequip",
      heroId: "warrior",
      slot: "weapon",
    })
    expect(useGameState().currentHeroEquipped.value.weapon).toBeUndefined()
  })

  it("puts the change back and shows the refusal text when the server refuses", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "ITEM_NOT_FOUND", message: "raw" } },
    })
    const wrapper = mountView()

    await wrapper.get('[data-testid="toggle-first-item"]').trigger("click")
    await flushPromises()

    expect(useGameState().currentHeroEquipped.value.weapon).toBeUndefined()
    expect(wrapper.get('[data-testid="action-notice-equipment"]').text()).toBe(
      playerMessageFor("ITEM_NOT_FOUND")
    )
  })
})

// Feature 031 T009 (US2 AS2): the Character inventory shows the class-lock line for a wrong-class
// item.
describe("CharacterView class lock line", () => {
  it("shows the lock line for a Cloth item with the Warrior shown", async () => {
    const clothHood = createItem({
      id: toItemId("hood-1"),
      baseId: "cloth_hood",
      rarity: "common",
    })
    seedPlayerState({ inventory: [clothHood] })
    mountedWrapper = mount(CharacterView, { attachTo: document.body })

    await mountedWrapper.get('[data-component="inventory-tiles"] [role="button"]').trigger("click")

    const lockLine = document.body.querySelector('[data-testid="item-class-lock"]')
    expect(lockLine?.textContent?.trim()).toBe("Can be equipped by Mage only")
  })
})

// Feature 031 (reason: feature 031 removes the set line and the star marker).
describe("CharacterView has no class match markers", () => {
  it("shows no class-match marker and no set row anywhere", () => {
    const helm = createItem({ id: toItemId("helm-1"), baseId: "plate_helm", rarity: "common" })
    seedPlayerState({
      inventory: [helm],
      heroEquipment: { warrior: { helmet: helm.id } },
    })
    mountedWrapper = mount(CharacterView)

    expect(mountedWrapper.findAll('[data-testid="class-match"]')).toHaveLength(0)
    expect(mountedWrapper.find('[data-testid="class-set-row"]').exists()).toBe(false)
  })
})

describe("CharacterView with an item from a running run", () => {
  it("sends nothing for a locked item and shows the in-run text", async () => {
    // sameDevice: true, the device that plays the run: on another device the action answers
    // RUN_ELSEWHERE before the item check (FR-014b, R17).
    seedPlayerState({
      inventory: [sword],
      activeRunRef: { runId: "run-1", sameDevice: true, lockedItemIds: [sword.id] },
    })
    const wrapper = mountView()

    await wrapper.get('[data-testid="toggle-first-item"]').trigger("click")
    await flushPromises()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain(playerMessageFor("ITEM_IN_RUN"))
  })
})

// Feature 012 T010/T011 (FR-010, FR-011, US2 AC2/AC3): the Materials tab on the Character screen.
describe("CharacterView materials tab", () => {
  it("shows the Gear and Materials tab row (AC3)", () => {
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="inventory-tab-gear"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="inventory-tab-materials"]').exists()).toBe(true)
  })

  it("opens the material tooltip on a tap and never reaches a gear slot", async () => {
    seedPlayerState({ inventory: [sword], materials: { scroll_high: 2 } })
    mountedWrapper = mount(CharacterView, { attachTo: document.body })

    await mountedWrapper.get('[data-testid="inventory-tab-materials"]').trigger("click")
    await mountedWrapper.get('[data-material="scroll_high"]').trigger("click")

    const tooltip = document.body.querySelector('[data-testid="material-tooltip"]')
    expect(tooltip?.textContent).toContain("High Upgrade Scroll")
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(useGameState().currentHeroEquipped.value.weapon).toBeUndefined()
    ;(
      document.body.querySelector('[data-testid="material-tooltip-backdrop"]') as HTMLElement
    ).click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="material-tooltip"]')).toBeNull()
  })
})

// Feature 044 T024 (contracts/tutorial-ui.md U4a)
describe("CharacterView tutorial markers", () => {
  it("has each target exactly once", async () => {
    mountedWrapper = mount(CharacterView)
    expect(
      mountedWrapper.findAll('[data-tutorial-target="characterPower"]'),
      "characterPower"
    ).toHaveLength(1)
    expect(
      mountedWrapper.findAll('[data-tutorial-target="characterInventory"]'),
      "characterInventory"
    ).toHaveLength(1)
  })
})
