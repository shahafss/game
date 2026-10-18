import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { defineComponent, h } from "vue"
import { CharacterView } from "@/components/meta/CharacterView"
import { useGameState } from "@/composables/useGameState"
import { playerMessageFor } from "@/data/playerMessages"
import { toItemId } from "@/types/ids"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import type { Item } from "@/types/item"
import { buildPlayerStateDto, resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 007 T024: equip and unequip from the Character tab are server actions. They show their
// change at once, mark the screen pending while the request is in flight, and say why when the
// server refuses them.

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

// The inventory stub offers one button that toggles the first item. The other children are
// stubbed because this spec is about the equip actions, not about the paper doll or the stats.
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
            "data-testid": "toggle-first-item",
            onClick: () => emit("equipToggle", game.state.inventory[0]),
          },
          "toggle"
        )
    },
  }),
}))
vi.mock("@/components/meta/PaperDollView", () => ({
  PaperDollView: defineComponent({ name: "PaperDollViewStub", setup: () => () => null }),
}))
vi.mock("@/components/meta/CharacterStatsPanel", () => ({
  CharacterStatsPanel: defineComponent({ name: "CharacterStatsPanelStub", setup: () => () => null }),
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
    expect(wrapper.get('[data-component="character-view"]').attributes("data-pending")).toBe(
      "true"
    )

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
