import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { defineComponent } from "vue"
import { EnhanceAnvil } from "@/components/meta/EnhanceAnvil"
import { useConnection } from "@/composables/useConnection"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { createItem } from "@/data/itemFactory"
import { playerMessageFor } from "@/data/playerMessages"
import { toItemId } from "@/types/ids"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import type { Item } from "@/types/item"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 011 T011 (FR-014, FR-015, contracts/blacksmith-ui.md "Enhance anvil"). T020 adds Reset.

const sendActionMock = vi.hoisted(() => vi.fn())
const devGrantMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/runs", () => ({ devGrant: devGrantMock }))
vi.mock("@/api/player", () => ({
  sendAction: sendActionMock,
  getPlayerState: vi.fn(async () => ({ ok: true, data: buildPlayerStateDto() })),
}))
vi.mock("@/components/meta/ItemCard", () => ({
  ItemCard: defineComponent({
    name: "ItemCardStub",
    props: { item: { type: Object, default: null }, compact: { type: Boolean, default: false } },
    setup: () => () => null,
  }),
}))

const helmet: Item = createItem({
  id: toItemId("helm-1"),
  baseId: "plate_helm",
  rarity: "common",
  level: 0,
})
const ring: Item = createItem({
  id: toItemId("ring-1"),
  baseId: "dex_ring",
  rarity: "common",
  level: 0,
})
const enhancedHelmet: Item = {
  ...helmet,
  options: [{ kind: "atkPct", value: 7 }],
}

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  sendActionMock.mockReset()
  devGrantMock.mockReset()
  resetPlayerState()
  useConnection().reportResult({ ok: true, data: {} })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.unstubAllEnvs()
})

const mountAnvil = (item: Item | null): VueWrapper => {
  mountedWrapper = mount(EnhanceAnvil, { props: { item } })
  return mountedWrapper
}

const hook = (wrapper: VueWrapper, testId: string) => wrapper.get(`[data-testid="${testId}"]`)

const enhanceAnswer = (): ApiResult<PlayerActionResponse> => ({
  ok: true,
  data: {
    state: buildPlayerStateDto({
      materials: { enhancement_stone: 1 },
      inventory: [
        {
          ...helmet,
          options: [
            { kind: "atkPct", value: 7 },
            { kind: "lifesteal", value: 0.8 },
          ],
        },
      ],
    }),
    result: {
      kind: "enhance",
      options: [
        { kind: "atkPct", value: 7 },
        { kind: "lifesteal", value: 0.8 },
      ],
    },
  },
})

describe("EnhanceAnvil with an un-enhanced helmet and 2 stones", () => {
  beforeEach(() => {
    seedPlayerState({ materials: { enhancement_stone: 2, purity_stone: 1 }, inventory: [helmet] })
  })

  it("shows the counts, the 1/2/3 chances and every option with its range", () => {
    const wrapper = mountAnvil(helmet)

    expect(wrapper.find('[data-testid="enhance-anvil"]').exists()).toBe(true)
    expect(hook(wrapper, "enhance-stone-count").text()).toBe("Enhancement Stones: 2")
    expect(hook(wrapper, "enhance-purity-count").text()).toBe("Purity Stones: 1")
    expect(hook(wrapper, "enhance-count-chances").text()).toBe(
      "1 option 65% · 2 options 27% · 3 options 8%"
    )
    const list = hook(wrapper, "enhance-option-list")
    expect(list.findAll("li")).toHaveLength(12)
    expect(list.text()).toContain("Attack +4–10% (max +30%)")
    expect(list.text()).toContain(
      "Each option is equally likely (1 in 12, never twice on one item); values are random within the range."
    )
    expect(hook(wrapper, "enhance-item-options").text()).toContain("No options yet")
    expect(hook(wrapper, "enhance-button").attributes("disabled")).toBeUndefined()
    expect(wrapper.find('[data-testid="enhance-blocked-reason"]').exists()).toBe(false)
  })

  it("enhances once, ignores a second click while pending, then shows the result", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = mountAnvil(helmet)

    await hook(wrapper, "enhance-button").trigger("click")
    await hook(wrapper, "enhance-button").trigger("click")
    answerRequest(enhanceAnswer())
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    const result = hook(wrapper, "enhance-result")
    expect(result.attributes("data-option-count")).toBe("2")
    expect(result.text()).toContain("+7% Attack")
    expect(result.text()).toContain("Lifesteal 0.8%")
  })

  it("shows the server's message and no result when the request is refused", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "NOT_ENOUGH_STONES", message: "raw" } },
    })
    const wrapper = mountAnvil(helmet)

    await hook(wrapper, "enhance-button").trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain(playerMessageFor("NOT_ENOUGH_STONES"))
    expect(wrapper.find('[data-testid="enhance-result"]').exists()).toBe(false)
  })

  it("drops the shown result when another item is selected", async () => {
    sendActionMock.mockResolvedValue(enhanceAnswer())
    const wrapper = mountAnvil(helmet)
    await hook(wrapper, "enhance-button").trigger("click")
    await flushPromises()
    expect(wrapper.find('[data-testid="enhance-result"]').exists()).toBe(true)

    await wrapper.setProps({ item: ring })

    expect(wrapper.find('[data-testid="enhance-result"]').exists()).toBe(false)
  })

  it("has no Equip or Unequip button", () => {
    const wrapper = mountAnvil(helmet)

    const labels = wrapper.findAll("button").map((button) => button.text())
    expect(labels.some((label) => /equip/i.test(label))).toBe(false)
  })
})

describe("EnhanceAnvil disabled states", () => {
  it("asks for a stone when there is none", () => {
    seedPlayerState({ materials: { enhancement_stone: 0 }, inventory: [helmet] })
    const wrapper = mountAnvil(helmet)

    expect(hook(wrapper, "enhance-button").attributes("disabled")).toBeDefined()
    expect(hook(wrapper, "enhance-blocked-reason").text()).toBe("You need an Enhancement Stone.")
  })

  it("explains that jewelry can't be enhanced", () => {
    seedPlayerState({ materials: { enhancement_stone: 2 }, inventory: [ring] })
    const wrapper = mountAnvil(ring)

    expect(hook(wrapper, "enhance-button").attributes("disabled")).toBeDefined()
    expect(hook(wrapper, "enhance-blocked-reason").text()).toBe("Jewelry can't be enhanced.")
  })

  // Feature 011 T022 review follow-up: the options are listed once (by `enhance-item-options`), so
  // the card is the compact one, which does not list them.
  it("shows the item on a compact card so its options are listed only once", () => {
    seedPlayerState({ materials: { enhancement_stone: 2 }, inventory: [enhancedHelmet] })
    const wrapper = mountAnvil(enhancedHelmet)

    expect(wrapper.findComponent({ name: "ItemCardStub" }).props("compact")).toBe(true)
    expect(hook(wrapper, "enhance-item-options").text()).toContain("+7% Attack")
  })

  it("says that jewelry can't be enhanced once, under Enhance only", () => {
    seedPlayerState({ materials: { enhancement_stone: 2, purity_stone: 2 }, inventory: [ring] })
    const wrapper = mountAnvil(ring)

    expect(wrapper.text().split("Jewelry can't be enhanced.")).toHaveLength(2)
    expect(wrapper.find('[data-testid="reset-blocked-reason"]').exists()).toBe(false)
    expect(hook(wrapper, "reset-button").attributes("disabled")).toBeDefined()
  })

  it("asks to reset an enhanced item first, and lists its options", () => {
    seedPlayerState({ materials: { enhancement_stone: 2 }, inventory: [enhancedHelmet] })
    const wrapper = mountAnvil(enhancedHelmet)

    expect(hook(wrapper, "enhance-button").attributes("disabled")).toBeDefined()
    expect(hook(wrapper, "enhance-blocked-reason").text()).toBe("Reset this item first.")
    expect(hook(wrapper, "enhance-item-options").text()).toContain("+7% Attack")
  })

  it("keeps the odds visible and the button disabled with no item selected", () => {
    seedPlayerState({ materials: { enhancement_stone: 2 }, inventory: [helmet] })
    const wrapper = mountAnvil(null)

    expect(hook(wrapper, "enhance-button").attributes("disabled")).toBeDefined()
    expect(wrapper.find('[data-testid="enhance-count-chances"]').exists()).toBe(true)
  })

  it("says what to do when nothing in the inventory can be enhanced", () => {
    seedPlayerState({ materials: { enhancement_stone: 2 }, inventory: [ring, enhancedHelmet] })
    const wrapper = mountAnvil(null)

    expect(wrapper.text()).toContain(
      "Nothing to enhance: jewelry can't take stones, and enhanced items need a reset first."
    )
  })
})

// ─── Reset with a Purity Stone (feature 011 T020, FR-007, FR-014) ────────────

const twoOptionHelmet: Item = {
  ...helmet,
  options: [
    { kind: "atkPct", value: 7 },
    { kind: "lifesteal", value: 0.8 },
  ],
}

const resetAnswer = (): ApiResult<PlayerActionResponse> => ({
  ok: true,
  data: {
    state: buildPlayerStateDto({
      materials: { enhancement_stone: 1, purity_stone: 0 },
      inventory: [helmet],
    }),
    result: { kind: "resetOptions" },
  },
})

describe("EnhanceAnvil Reset", () => {
  it("is disabled with the no-stone-options reason for an item without options", () => {
    seedPlayerState({ materials: { enhancement_stone: 1, purity_stone: 1 }, inventory: [helmet] })
    const wrapper = mountAnvil(helmet)

    expect(hook(wrapper, "reset-button").text()).toBe("Reset (Purity Stone)")
    expect(hook(wrapper, "reset-button").attributes("disabled")).toBeDefined()
    expect(hook(wrapper, "reset-blocked-reason").text()).toBe("This item has no stone options")
  })

  it("is disabled with 'You need a Purity Stone.' for an enhanced item and no Purity Stone", () => {
    seedPlayerState({ materials: { purity_stone: 0 }, inventory: [enhancedHelmet] })
    const wrapper = mountAnvil(enhancedHelmet)

    expect(hook(wrapper, "reset-button").attributes("disabled")).toBeDefined()
    expect(hook(wrapper, "reset-blocked-reason").text()).toBe("You need a Purity Stone.")
  })

  it("is disabled without an item, and names no reason", () => {
    seedPlayerState({ materials: { purity_stone: 1 }, inventory: [enhancedHelmet] })
    const wrapper = mountAnvil(null)

    expect(hook(wrapper, "reset-button").attributes("disabled")).toBeDefined()
    expect(wrapper.find('[data-testid="reset-blocked-reason"]').exists()).toBe(false)
  })

  it("is enabled for an enhanced item with a Purity Stone and shows no reason", () => {
    seedPlayerState({ materials: { purity_stone: 1 }, inventory: [enhancedHelmet] })
    const wrapper = mountAnvil(enhancedHelmet)

    expect(hook(wrapper, "reset-button").attributes("disabled")).toBeUndefined()
    expect(wrapper.find('[data-testid="reset-blocked-reason"]').exists()).toBe(false)
  })

  it("opens a confirmation that lists every option to be lost and says one Purity Stone is used", async () => {
    seedPlayerState({ materials: { purity_stone: 1 }, inventory: [twoOptionHelmet] })
    const wrapper = mountAnvil(twoOptionHelmet)

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    await hook(wrapper, "reset-button").trigger("click")

    const dialog = hook(wrapper, "confirm-dialog")
    expect(dialog.text()).toContain("+7% Attack")
    expect(dialog.text()).toContain("Lifesteal 0.8%")
    expect(dialog.text()).toContain("one Purity Stone")
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("sends nothing when the confirmation is cancelled", async () => {
    seedPlayerState({ materials: { purity_stone: 1 }, inventory: [enhancedHelmet] })
    const wrapper = mountAnvil(enhancedHelmet)
    await hook(wrapper, "reset-button").trigger("click")

    await hook(wrapper, "confirm-cancel").trigger("click")

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("sends once on confirm, then shows 'No options yet' and an enabled Enhance", async () => {
    seedPlayerState({
      materials: { enhancement_stone: 1, purity_stone: 1 },
      inventory: [enhancedHelmet],
    })
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = mountAnvil(enhancedHelmet)
    expect(hook(wrapper, "enhance-button").attributes("disabled")).toBeDefined()
    await hook(wrapper, "reset-button").trigger("click")

    await hook(wrapper, "confirm-accept").trigger("click")
    // A second tap while the request is in flight does nothing.
    await wrapper.find('[data-testid="confirm-accept"]').trigger("click")
    answerRequest(resetAnswer())
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "resetItemOptions",
      itemId: "helm-1",
    })
    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(hook(wrapper, "enhance-item-options").text()).toContain("No options yet")
    expect(hook(wrapper, "enhance-button").attributes("disabled")).toBeUndefined()
    expect(hook(wrapper, "reset-button").attributes("disabled")).toBeDefined()
    expect(hook(wrapper, "enhance-purity-count").text()).toBe("Purity Stones: 0")
  })

  it("shows the server's message and keeps the options when the reset is refused", async () => {
    seedPlayerState({ materials: { purity_stone: 1 }, inventory: [enhancedHelmet] })
    sendActionMock.mockResolvedValue({
      ok: false,
      error: {
        kind: "api",
        status: 409,
        body: { code: "NOT_ENOUGH_PURITY_STONES", message: "raw" },
      },
    })
    const wrapper = mountAnvil(enhancedHelmet)
    await hook(wrapper, "reset-button").trigger("click")

    await hook(wrapper, "confirm-accept").trigger("click")
    await flushPromises()

    expect(wrapper.text()).toContain(playerMessageFor("NOT_ENOUGH_PURITY_STONES"))
    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(hook(wrapper, "enhance-item-options").text()).toContain("+7% Attack")
  })
})

describe("EnhanceAnvil developer grants", () => {
  it.each([
    ["+5 Stones", { materials: { enhancement_stone: 5 } }],
    ["+2 Purity", { materials: { purity_stone: 2 } }],
  ])("%s asks the dev endpoint for the grant in development", async (label, request) => {
    vi.stubEnv("DEV", true)
    seedPlayerState({ inventory: [helmet] })
    devGrantMock.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    const wrapper = mountAnvil(helmet)

    await wrapper
      .findAll("button")
      .find((button) => button.text() === label)
      ?.trigger("click")
    await flushPromises()

    expect(devGrantMock).toHaveBeenCalledWith(request)
  })

  it("renders no grant buttons outside development", () => {
    vi.stubEnv("DEV", false)
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAnvil(helmet)

    expect(wrapper.text()).not.toContain("+5 Stones")
    expect(wrapper.text()).not.toContain("+2 Purity")
  })
})

// Feature 014 T005 (FR-008, FR-002, contracts/ui.md "Enhance view").
describe("EnhanceAnvil drop options", () => {
  const dropHelmet: Item = {
    ...helmet,
    dropOptions: [
      { kind: "atkPct", value: 7 },
      { kind: "lifesteal", value: 0.8 },
    ],
  }

  it("enables Enhance for an item with only drop options and disables Reset with its reason", () => {
    seedPlayerState({
      materials: { enhancement_stone: 1, purity_stone: 1 },
      inventory: [dropHelmet],
    })
    const wrapper = mountAnvil(dropHelmet)

    expect(hook(wrapper, "enhance-button").attributes("disabled")).toBeUndefined()
    expect(hook(wrapper, "reset-button").attributes("disabled")).toBeDefined()
    expect(hook(wrapper, "reset-blocked-reason").text()).toBe("This item has no stone options")
  })

  it("lists the drop options and greys out their kinds in Possible options", () => {
    seedPlayerState({ materials: { enhancement_stone: 1 }, inventory: [dropHelmet] })
    const wrapper = mountAnvil(dropHelmet)

    expect(wrapper.find('[data-testid="item-drop-options"]').exists()).toBe(true)
    const excluded = hook(wrapper, "enhance-option-list").findAll('[data-excluded="true"]')
    expect(excluded).toHaveLength(2)
    expect(excluded[0].text()).toContain("Attack")
    expect(wrapper.text()).toContain(
      "Drop options stay; a stone never rolls an option the item already has."
    )
  })

  it("greys out nothing and omits the stay line for an item without drop options", () => {
    seedPlayerState({ materials: { enhancement_stone: 1 }, inventory: [helmet] })
    const wrapper = mountAnvil(helmet)

    expect(wrapper.find('[data-excluded="true"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain("Drop options stay")
  })

  it("shows the drop option chance line", () => {
    seedPlayerState({ materials: { enhancement_stone: 1 }, inventory: [helmet] })
    const wrapper = mountAnvil(helmet)

    expect(hook(wrapper, "drop-option-chance").text()).toBe(
      "Chest gear has a 3% chance to come with 1–3 drop options."
    )
  })

  it("lists only the stone options in the reset confirmation and says drop options are kept", async () => {
    const both: Item = { ...dropHelmet, options: [{ kind: "freezeChance", value: 3 }] }
    seedPlayerState({ materials: { purity_stone: 1 }, inventory: [both] })
    const wrapper = mountAnvil(both)

    await hook(wrapper, "reset-button").trigger("click")

    const dialog = hook(wrapper, "confirm-dialog")
    expect(hook(wrapper, "reset-confirm-options").text()).toContain("3% chance to freeze on hit")
    expect(hook(wrapper, "reset-confirm-options").text()).not.toContain("Attack")
    expect(dialog.text()).toContain("Drop options are kept.")
  })
})

// Feature 032 T017 (FR-014, research R11, contracts/ui-behaviour.md "Notices", "Refusal shown once"):
// the enhancement scope's notice shows above the buttons, and a refusal shows once (notice, no
// `enhance-error` line).
describe("EnhanceAnvil notice (feature 032)", () => {
  const noticeSelector = '[data-testid="action-notice-enhancement"]'
  const unreachable = { ok: false, error: { kind: "unreachable" } }

  const comesBefore = (first: Element, second: Element): boolean =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

  const seedEnhanceable = (): void => {
    seedPlayerState({
      materials: { enhancement_stone: 2, purity_stone: 1 },
      inventory: [helmet],
    })
  }
  const seedResettable = (): void => {
    seedPlayerState({
      materials: { enhancement_stone: 2, purity_stone: 1 },
      inventory: [enhancedHelmet],
    })
  }

  it("shows a network failure of Enhance as the notice above the buttons, with no enhance-error", async () => {
    seedEnhanceable()
    sendActionMock.mockResolvedValue(unreachable)
    const wrapper = mountAnvil(helmet)

    await hook(wrapper, "enhance-button").trigger("click")
    await flushPromises()

    const anvil = hook(wrapper, "enhance-anvil")
    const notice = anvil.get(noticeSelector)
    expect(notice.text()).toBe(playerMessageFor("unreachable"))
    expect(comesBefore(notice.element, hook(wrapper, "enhance-button").element)).toBe(true)
    expect(comesBefore(notice.element, hook(wrapper, "reset-button").element)).toBe(true)
    expect(wrapper.find('[data-testid="enhance-error"]').exists()).toBe(false)
  })

  it("shows a network failure of Reset, after its confirmation, as the notice", async () => {
    seedResettable()
    sendActionMock.mockResolvedValue(unreachable)
    const wrapper = mountAnvil(enhancedHelmet)
    await hook(wrapper, "reset-button").trigger("click")

    await hook(wrapper, "confirm-accept").trigger("click")
    await flushPromises()

    const notice = hook(wrapper, "enhance-anvil").get(noticeSelector)
    expect(notice.text()).toBe(playerMessageFor("unreachable"))
    expect(comesBefore(notice.element, hook(wrapper, "reset-button").element)).toBe(true)
    expect(wrapper.find('[data-testid="enhance-error"]').exists()).toBe(false)
  })

  it("shows 'please wait' as the notice while another action runs, and clears it when that ends", async () => {
    seedPlayerState({
      materials: { enhancement_stone: 2 },
      inventory: [helmet, ring],
    })
    let answerOther: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerOther = resolve
      })
    )
    const wrapper = mountAnvil(helmet)
    const other = usePlayerActions().equip(ring.id, "warrior")

    await hook(wrapper, "enhance-button").trigger("click")
    await flushPromises()

    expect(hook(wrapper, "enhance-anvil").get(noticeSelector).text()).toBe(playerMessageFor("busy"))
    expect(wrapper.find('[data-testid="enhance-error"]').exists()).toBe(false)
    answerOther({
      ok: true,
      data: { state: buildPlayerStateDto({ inventory: [helmet, ring] }), result: { kind: "ok" } },
    })
    await other
    await flushPromises()
    expect(wrapper.find(noticeSelector).exists()).toBe(false)
  })

  it("shows the view-only refusal as the notice", async () => {
    seedPlayerState({
      materials: { enhancement_stone: 2 },
      inventory: [helmet],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const wrapper = mountAnvil(helmet)

    await hook(wrapper, "enhance-button").trigger("click")
    await flushPromises()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(hook(wrapper, "enhance-anvil").get(noticeSelector).text()).toBe(
      playerMessageFor("run-elsewhere")
    )
    expect(wrapper.find('[data-testid="enhance-error"]').exists()).toBe(false)
  })

  it("clears the notice when the anvil's item changes", async () => {
    seedEnhanceable()
    sendActionMock.mockResolvedValue(unreachable)
    const wrapper = mountAnvil(helmet)
    await hook(wrapper, "enhance-button").trigger("click")
    await flushPromises()
    expect(wrapper.find(noticeSelector).exists()).toBe(true)

    await wrapper.setProps({ item: ring })

    expect(wrapper.find(noticeSelector).exists()).toBe(false)
  })

  it("keeps enhance-error for an error that writes no notice, and clears an older notice first", async () => {
    seedEnhanceable()
    sendActionMock.mockResolvedValue(unreachable)
    const wrapper = mountAnvil(helmet)
    await hook(wrapper, "enhance-button").trigger("click")
    await flushPromises()
    expect(wrapper.find(noticeSelector).exists()).toBe(true)
    // The failed request marked the connection down: bring it back, so the next one is sent.
    useConnection().reportResult({ ok: true, data: {} })
    // An unexpected answer kind: the composable's own INTERNAL fallback, which writes no notice.
    sendActionMock.mockResolvedValue({
      ok: true,
      data: { state: buildPlayerStateDto({ inventory: [helmet] }), result: { kind: "ok" } },
    })

    await hook(wrapper, "enhance-button").trigger("click")
    await flushPromises()

    expect(wrapper.find(noticeSelector).exists()).toBe(false)
    expect(hook(wrapper, "enhance-error").text()).toBe(playerMessageFor("INTERNAL"))
  })

  it("shows nothing for a late failed Enhance after another item was picked", async () => {
    seedEnhanceable()
    let answerLate: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerLate = resolve
      })
    )
    const wrapper = mountAnvil(helmet)
    await hook(wrapper, "enhance-button").trigger("click")
    await wrapper.setProps({ item: ring })

    answerLate(unreachable as ApiResult<PlayerActionResponse>)
    await flushPromises()

    expect(wrapper.find(noticeSelector).exists()).toBe(false)
    expect(wrapper.find('[data-testid="enhance-error"]').exists()).toBe(false)
  })

  it("shows nothing for a late failed Reset after another item was picked", async () => {
    seedResettable()
    let answerLate: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerLate = resolve
      })
    )
    const wrapper = mountAnvil(enhancedHelmet)
    await hook(wrapper, "reset-button").trigger("click")
    await hook(wrapper, "confirm-accept").trigger("click")
    await wrapper.setProps({ item: ring })

    answerLate(unreachable as ApiResult<PlayerActionResponse>)
    await flushPromises()

    expect(wrapper.find(noticeSelector).exists()).toBe(false)
    expect(wrapper.find('[data-testid="enhance-error"]').exists()).toBe(false)
  })

  it("guard: an enhancement result shows as today, with no notice", async () => {
    seedEnhanceable()
    sendActionMock.mockResolvedValue(enhanceAnswer())
    const wrapper = mountAnvil(helmet)

    await hook(wrapper, "enhance-button").trigger("click")
    await flushPromises()

    expect(hook(wrapper, "enhance-result").attributes("data-option-count")).toBe("2")
    expect(wrapper.find(noticeSelector).exists()).toBe(false)
  })
})

// Feature 044 T024 (contracts/tutorial-ui.md U4a): the fragment's <aside> carries the marker.
describe("EnhanceAnvil tutorial marker", () => {
  it("marks the enhance-anvil aside once, and nothing else", () => {
    seedPlayerState({ materials: { enhancement_stone: 2, purity_stone: 1 }, inventory: [helmet] })
    const wrapper = mountAnvil(helmet)

    const marked = wrapper.findAll('[data-tutorial-target="blacksmithAnvil"]')
    expect(marked).toHaveLength(1)
    expect(marked[0].attributes("data-testid")).toBe("enhance-anvil")
  })
})
