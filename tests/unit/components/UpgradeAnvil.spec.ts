import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { defineComponent } from "vue"
import { UpgradeAnvil } from "@/components/meta/UpgradeAnvil"
import type { UpgradeBanner } from "@/components/meta/UpgradeAnvil"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { useConnection } from "@/composables/useConnection"
import { playerMessageFor } from "@/data/playerMessages"
import { formatItemOption } from "@/data/itemOptions.config"
import { ANVIL_FLASH_NEUTRAL, getGlowStep } from "@/styles/tokens"
import { toItemId } from "@/types/ids"
import { MAX_ITEM_LEVEL } from "@/types/item"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import type { Item } from "@/types/item"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 011 T022 (FR-018, FR-019): the 010 anvil content moved out of BlacksmithView into
// UpgradeAnvil with the reason "split into UpgradeAnvil (feature 011)". Every assertion below was
// in BlacksmithView.spec.ts and holds unchanged in meaning (SC-008), except where noted:
//  - the result banner is now an event (`banner`) the screen shows, and
//  - the dismantle scroll notice is gone (FR-019a, feature 011 removed the dismantle scroll chance).

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/runs", () => ({ devGrant: vi.fn() }))
vi.mock("@/api/player", () => ({
  sendAction: sendActionMock,
  getPlayerState: vi.fn(async () => ({ ok: true, data: buildPlayerStateDto() })),
}))
vi.mock("@/components/meta/ItemCard", () => ({
  ItemCard: defineComponent({ name: "ItemCardStub", setup: () => () => null }),
}))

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
  resetPlayerState()
  useConnection().reportResult({ ok: true, data: {} })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
  vi.unstubAllEnvs()
})

const buttonWithText = (wrapper: VueWrapper, label: string) =>
  wrapper.findAll("button").find((button) => button.text() === label)

const mountAnvil = (item: Item | null): VueWrapper => {
  mountedWrapper = mount(UpgradeAnvil, { props: { item } })
  return mountedWrapper
}

const mountWithSelectedSword = (): VueWrapper => {
  // Feature 010: the +3 -> +4 attempt costs 280 gold (the old brackets charged diamonds only).
  seedPlayerState({ gold: 280, diamonds: 10, materials: { scroll_low: 1 }, inventory: [sword] })
  return mountAnvil(sword)
}

const banners = (wrapper: VueWrapper): UpgradeBanner[] =>
  (wrapper.emitted("banner") ?? []).map((args) => args[0] as UpgradeBanner)

describe("UpgradeAnvil hooks", () => {
  it("has the anvil root, the Upgrade button and the Dismantle button", () => {
    const wrapper = mountWithSelectedSword()

    expect(wrapper.find('[data-testid="upgrade-anvil"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="upgrade-button"]').text()).toBe("Upgrade")
    expect(wrapper.find('[data-testid="dismantle-button"]').text()).toBe("Dismantle")
  })

  it("has no Equip or Unequip button (FR-018: equipping is done in the item tooltip)", () => {
    const wrapper = mountWithSelectedSword()

    expect(buttonWithText(wrapper, "Equip")).toBeUndefined()
    expect(buttonWithText(wrapper, "Unequip")).toBeUndefined()
  })

  it("asks for an item when none is selected", () => {
    seedPlayerState({ inventory: [sword] })
    const wrapper = mountAnvil(null)

    expect(wrapper.text()).toContain("Select an item to upgrade")
    expect(wrapper.get('[data-testid="upgrade-button"]').attributes("disabled")).toBeDefined()
    expect(wrapper.get('[data-testid="dismantle-button"]').attributes("disabled")).toBeDefined()
  })
})

describe("UpgradeAnvil upgrade (server action)", () => {
  it("disables the button and marks it pending while the request is in flight", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = mountWithSelectedSword()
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

  it("reports the server's result", async () => {
    const wrapper = mountWithSelectedSword()
    // Built after the seed, so its version is the newer one.
    sendActionMock.mockResolvedValue(upgradeAnswer())

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(banners(wrapper)).toEqual([
      { flavor: "success", title: "Upgrade Success!", subtitle: "iron_sword ascended to +4." },
    ])
    expect(useGameState().state.gold).toBe(0)
  })

  it("names the item by its catalog name, not its id (feature 035)", async () => {
    const dexSword: Item = { ...sword, baseId: "dex_sword" }
    seedPlayerState({
      gold: 280,
      diamonds: 10,
      materials: { scroll_low: 1 },
      inventory: [dexSword],
    })
    const wrapper = mountAnvil(dexSword)
    sendActionMock.mockResolvedValue(upgradeAnswer())

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(banners(wrapper)[0].subtitle).toBe("Sword of Dexterity ascended to +4.")
  })

  // feature 032: a refusal shows once, as the upgrade notice (no error banner).
  it("reports the refusal's text from playerMessages", async () => {
    sendActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "NOT_ENOUGH_GOLD", message: "raw" } },
    })
    const wrapper = mountWithSelectedSword()

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    const noticeText = wrapper.get('[data-testid="action-notice-upgrade"]').text()
    expect(noticeText).toBe(playerMessageFor("NOT_ENOUGH_GOLD"))
    expect(noticeText).not.toContain("raw")
    expect(banners(wrapper)).toEqual([])
  })

  // feature 032: a refusal shows once, as the upgrade notice (no error banner).
  it("reports the connection text when the request can't be delivered", async () => {
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
    const wrapper = mountWithSelectedSword()

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(wrapper.get('[data-testid="action-notice-upgrade"]').text()).toBe(
      playerMessageFor("unreachable")
    )
    expect(banners(wrapper)).toEqual([])
  })
})

// Feature 010 T007 (FR-005, FR-009): the anvil shows every material the step costs, the success
// chance and the level-drop chance before the attempt, and names what the player is short of.
describe("UpgradeAnvil preview", () => {
  const swordAt = (level: number): Item => ({ ...sword, level })
  const mountAt = (level: number, balances: Parameters<typeof seedPlayerState>[0] = {}) => {
    seedPlayerState({ ...balances, inventory: [swordAt(level)] })
    return mountAnvil(swordAt(level))
  }

  it("shows a gold row only, the success chance and 'level kept' for a +3 item", () => {
    const wrapper = mountAt(3, { gold: 280, materials: { scroll_low: 3 } })

    expect(wrapper.get('[data-testid="anvil-cost-gold"]').text()).toContain("280")
    expect(wrapper.find('[data-testid="anvil-cost-diamonds"]').exists()).toBe(false)
    // Every step costs scrolls now (feature 012 FR-003), so the chip shows below +10 as well.
    expect(wrapper.get('[data-testid="anvil-cost-scrolls"]').text()).toContain("Low scroll × 1")
    expect(wrapper.get('[data-testid="anvil-success"]').text()).toBe("Success 90%")
    expect(wrapper.get('[data-testid="anvil-on-failure"]').text()).toBe("On failure: level kept")
  })

  it("shows gold, diamonds and scrolls, the success chance and the level-drop chance for a +10 item", () => {
    const wrapper = mountAt(10, { gold: 5000, diamonds: 50, materials: { scroll_low: 3 } })

    expect(wrapper.get('[data-testid="anvil-cost-gold"]').text()).toContain("1,750")
    expect(wrapper.get('[data-testid="anvil-cost-diamonds"]').text()).toContain("14")
    expect(wrapper.get('[data-testid="anvil-cost-scrolls"]').text()).toContain("Low scroll × 3")
    expect(wrapper.get('[data-testid="anvil-scroll-owned"]').text()).toBe("You have 3")
    expect(wrapper.get('[data-testid="anvil-success"]').text()).toBe("Success 40%")
    expect(wrapper.get('[data-testid="anvil-on-failure"]').text()).toBe(
      "On failure: 30% chance of level −1"
    )
    expect(buttonWithText(wrapper, "Upgrade")?.attributes("disabled")).toBeUndefined()
  })

  it("disables the button and names each missing material with the amount short", () => {
    const wrapper = mountAt(10, { gold: 1750, diamonds: 11, materials: { scroll_low: 0 } })

    expect(buttonWithText(wrapper, "Upgrade")?.attributes("disabled")).toBeDefined()
    const missing = wrapper.get('[data-testid="anvil-missing"]').text()
    expect(missing).toContain("Needs 3 more diamonds")
    expect(missing).toContain("3 more Low scrolls")
    expect(missing).not.toContain("gold")
  })

  it("names the gold that is short", () => {
    const wrapper = mountAt(3, { gold: 100, materials: { scroll_low: 3 } })

    expect(wrapper.get('[data-testid="anvil-missing"]').text()).toContain("Needs 180 more gold")
  })

  // Feature 012 T009 (US1 AC1, AC3): guarding.
  it("shows a rare item's Medium scroll cost, the owned count and the odds at +7", () => {
    seedPlayerState({
      gold: 5000,
      diamonds: 50,
      materials: { scroll_medium: 2 },
      inventory: [{ ...swordAt(7), rarity: "rare" }],
    })
    const wrapper = mountAnvil({ ...swordAt(7), rarity: "rare" })

    expect(wrapper.get('[data-testid="anvil-cost-scrolls"]').text()).toContain("Medium scroll × 2")
    expect(wrapper.get('[data-testid="anvil-scroll-owned"]').text()).toBe("You have 2")
    expect(wrapper.get('[data-testid="anvil-success"]').text()).toBe("Success 55%")
    expect(wrapper.get('[data-testid="anvil-on-failure"]').text()).toContain("15% chance")
  })

  it("disables the attempt and says 'Needs a Highest scroll' for a legendary with only lower ranks", () => {
    const legendary = { ...swordAt(0), rarity: "legendary" as const }
    seedPlayerState({
      gold: 5000,
      materials: { scroll_low: 5, scroll_medium: 5, scroll_high: 5 },
      inventory: [legendary],
    })
    const wrapper = mountAnvil(legendary)

    expect(buttonWithText(wrapper, "Upgrade")?.attributes("disabled")).toBeDefined()
    expect(wrapper.get('[data-testid="anvil-missing"]').text()).toBe("Needs a Highest scroll")
    expect(wrapper.get('[data-testid="anvil-scroll-owned"]').text()).toBe("You have 0")
  })

  it("shows the scroll chip for every level below +15", () => {
    for (let level = 0; level < 15; level++) {
      const wrapper = mountAt(level, { gold: 99_999 })
      expect(wrapper.find('[data-testid="anvil-cost-scrolls"]').exists()).toBe(true)
    }
  })

  it("shows MAX and no cost block at +15", () => {
    const wrapper = mountAt(15, { gold: 9999, diamonds: 99, materials: { scroll_low: 9 } })

    expect(wrapper.text()).toContain("MAX")
    expect(wrapper.find('[data-testid="anvil-cost-block"]').exists()).toBe(false)
    expect(buttonWithText(wrapper, "Max Level")?.attributes("disabled")).toBeDefined()
    expect(wrapper.get('[data-testid="upgrade-button"]').text()).toBe("Max Level")
  })

  // Feature 032 T015 (FR-013, research R10): at +15 the header reads "Max level", not "Success: 0%".
  it("shows 'Max level' in the header at the top level, with no Success text there", () => {
    const wrapper = mountAt(MAX_ITEM_LEVEL, {
      gold: 9999,
      diamonds: 99,
      materials: { scroll_low: 9 },
    })

    const header = wrapper.get('[data-testid="anvil-header-status"]')
    expect(header.text()).toBe("Max level")
    expect(header.text()).not.toContain("Success:")
    expect(wrapper.get('[data-testid="upgrade-button"]').attributes("disabled")).toBeDefined()
  })

  it("shows the real success chance in the header one level below the top", () => {
    const wrapper = mountAt(MAX_ITEM_LEVEL - 1, {
      gold: 99999,
      diamonds: 99,
      materials: { scroll_highest: 9 },
    })
    const chance = Number(
      wrapper
        .get('[data-testid="anvil-success"]')
        .text()
        .match(/(\d+)%/)?.[1]
    )

    const header = wrapper.get('[data-testid="anvil-header-status"]')
    expect(header.text()).toBe(`Success: ${chance}%`)
    expect(chance).toBeGreaterThan(0)
  })

  const failureAnswer = (previousLevel: number, newLevel: number, leveledDown: boolean) => ({
    ok: true,
    data: {
      state: buildPlayerStateDto({ inventory: [swordAt(newLevel)] }),
      result: {
        kind: "upgrade",
        success: false,
        previousLevel,
        newLevel,
        leveledDown,
        spent: { gold: 420, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
      },
    },
  })

  it("says 'Materials lost' on a failed attempt", async () => {
    sendActionMock.mockResolvedValue(failureAnswer(4, 4, false))
    const wrapper = mountAt(4, { gold: 420, materials: { scroll_low: 3 } })

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    const [banner] = banners(wrapper)
    expect(banner.title).toBe("Upgrade Failed")
    expect(banner.subtitle).toContain("Materials lost")
    expect(banner.subtitle).not.toContain("Diamonds lost")
  })

  it("says 'Materials lost' on a failed attempt that dropped a level", async () => {
    sendActionMock.mockResolvedValue(failureAnswer(9, 8, true))
    const wrapper = mountAt(9, { gold: 1400, diamonds: 11, materials: { scroll_low: 2 } })

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    const [banner] = banners(wrapper)
    expect(banner.flavor).toBe("failure-demoted")
    expect(banner.subtitle).toContain("Level dropped to +8")
    expect(banner.subtitle).toContain("Materials lost")
  })
})

// Dismantle (FR-019a, feature 011): no scroll chance and no scroll in the result; an enhanced item
// says its options are lost.
describe("UpgradeAnvil dismantle", () => {
  it("disables Dismantle while its request is in flight and reports the refund afterwards", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    const wrapper = mountWithSelectedSword()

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

    expect(banners(wrapper)).toEqual([
      { flavor: "success", title: "Dismantled", subtitle: "Refunded 40 gold, 0 diamonds." },
    ])
    expect(wrapper.emitted("dismantled")).toHaveLength(1)
  })

  it("never mentions scrolls in the result (FR-019a)", async () => {
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({ gold: 40 }),
        result: { kind: "dismantle", refund: { gold: 40, diamonds: 2 } },
      },
    })
    const wrapper = mountWithSelectedSword()

    await buttonWithText(wrapper, "Dismantle")?.trigger("click")
    await flushPromises()

    expect(banners(wrapper)[0].subtitle).toBe("Refunded 40 gold, 2 diamonds.")
    expect(JSON.stringify(banners(wrapper))).not.toMatch(/scroll/i)
  })

  // feature 032: a refusal shows once, as the upgrade notice (no "Dismantle Failed" banner).
  it("reports a refusal as the upgrade notice and does not say it was dismantled", async () => {
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
    const wrapper = mountWithSelectedSword()

    await buttonWithText(wrapper, "Dismantle")?.trigger("click")
    await flushPromises()

    expect(wrapper.get('[data-testid="action-notice-upgrade"]').text()).toBe(
      playerMessageFor("unreachable")
    )
    expect(banners(wrapper)).toEqual([])
    expect(wrapper.emitted("dismantled")).toBeUndefined()
  })

  const mountWithItem = (overrides: Partial<Item>): VueWrapper => {
    const item = { ...sword, ...overrides }
    seedPlayerState({
      gold: 100000,
      diamonds: 100,
      materials: { scroll_low: 5 },
      inventory: [item],
    })
    return mountAnvil(item)
  }

  it("shows no scroll chance for a +8 item or a legendary item", () => {
    const plus8 = mountWithItem({ level: 8 })
    expect(plus8.find('[data-testid="dismantle-scroll-chance"]').exists()).toBe(false)
    expect(plus8.text()).not.toMatch(/scroll chance/i)
    plus8.unmount()
    const legendary = mountWithItem({ level: 0, rarity: "legendary" })
    expect(legendary.find('[data-testid="dismantle-scroll-chance"]').exists()).toBe(false)
  })

  const enhanced: Partial<Item> = {
    options: [
      { kind: "atkPct", value: 7 },
      { kind: "lifesteal", value: 0.8 },
    ],
  }
  const dismantleAnswer = () => ({
    ok: true,
    data: {
      state: buildPlayerStateDto({ gold: 40 }),
      result: { kind: "dismantle", refund: { gold: 40, diamonds: 0 } },
    },
  })

  // User decision (feature 011): only an enhanced item asks first; others dismantle in one tap.
  it("dismantles an item without options in one tap, with no dialog and no options note", async () => {
    sendActionMock.mockResolvedValue(dismantleAnswer())
    const wrapper = mountWithItem({ level: 7 })

    await buttonWithText(wrapper, "Dismantle")?.trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="dismantle-options-lost"]').exists()).toBe(false)
    expect(sendActionMock).toHaveBeenCalledTimes(1)
  })

  it("asks first for an enhanced item: lists each option, says they are lost, sends nothing yet", async () => {
    const wrapper = mountWithItem(enhanced)

    await buttonWithText(wrapper, "Dismantle")?.trigger("click")

    const dialog = wrapper.get('[data-testid="confirm-dialog"]')
    expect(dialog.text()).toContain("Its options are lost.")
    expect(dialog.text()).toContain(formatItemOption({ kind: "atkPct", value: 7 }))
    expect(dialog.text()).toContain(formatItemOption({ kind: "lifesteal", value: 0.8 }))
    expect(dialog.text()).not.toMatch(/scroll|stone/i)
    expect(sendActionMock).not.toHaveBeenCalled()
    // The anvil itself carries no such line.
    expect(wrapper.find('[data-testid="dismantle-options-lost"]').exists()).toBe(false)
  })

  it("sends nothing when the dialog is cancelled", async () => {
    const wrapper = mountWithItem(enhanced)
    await buttonWithText(wrapper, "Dismantle")?.trigger("click")

    await wrapper.get('[data-testid="confirm-cancel"]').trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
    expect(wrapper.emitted("dismantled")).toBeUndefined()
  })

  // Feature 014 T005 (FR-008, contracts/ui.md "Dismantle confirmation").
  it("asks first for an item with only drop options and lists them", async () => {
    const wrapper = mountWithItem({ dropOptions: [{ kind: "atkPct", value: 7 }] })

    await buttonWithText(wrapper, "Dismantle")?.trigger("click")

    const dialog = wrapper.get('[data-testid="confirm-dialog"]')
    expect(wrapper.get('[data-testid="dismantle-confirm-drop-options"]').text()).toContain(
      formatItemOption({ kind: "atkPct", value: 7 })
    )
    expect(dialog.find('[data-testid="dismantle-confirm-options"]').exists()).toBe(false)
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("lists both groups for an item with drop and stone options", async () => {
    const wrapper = mountWithItem({
      dropOptions: [{ kind: "atkPct", value: 7 }],
      options: [{ kind: "lifesteal", value: 0.8 }],
    })

    await buttonWithText(wrapper, "Dismantle")?.trigger("click")

    expect(wrapper.get('[data-testid="dismantle-confirm-drop-options"]').text()).toContain(
      formatItemOption({ kind: "atkPct", value: 7 })
    )
    expect(wrapper.get('[data-testid="dismantle-confirm-options"]').text()).toContain(
      formatItemOption({ kind: "lifesteal", value: 0.8 })
    )
  })

  it("dismantles once when the dialog is confirmed", async () => {
    sendActionMock.mockResolvedValue(dismantleAnswer())
    const wrapper = mountWithItem(enhanced)
    await buttonWithText(wrapper, "Dismantle")?.trigger("click")

    await wrapper.get('[data-testid="confirm-accept"]').trigger("click")
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toMatchObject({ type: "dismantleItem" })
    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false)
    expect(wrapper.emitted("dismantled")).toHaveLength(1)
  })
})

describe("UpgradeAnvil with an item from a running run", () => {
  it("disables Upgrade and Dismantle when the selected item is locked", async () => {
    seedPlayerState({
      diamonds: 10,
      inventory: [sword],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [sword.id] },
    })
    const wrapper = mountAnvil(sword)

    expect(buttonWithText(wrapper, "Upgrade")?.attributes("disabled")).toBeDefined()
    expect(buttonWithText(wrapper, "Dismantle")?.attributes("disabled")).toBeDefined()
    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await buttonWithText(wrapper, "Dismantle")?.trigger("click")
    expect(sendActionMock).not.toHaveBeenCalled()
  })

  it("enables them again once the run has ended", async () => {
    seedPlayerState({
      diamonds: 10,
      inventory: [sword],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [sword.id] },
    })
    const wrapper = mountAnvil(sword)

    seedPlayerState({
      gold: 280,
      diamonds: 10,
      materials: { scroll_low: 1 },
      inventory: [sword],
      activeRunRef: null,
    })
    await flushPromises()

    expect(buttonWithText(wrapper, "Upgrade")?.attributes("disabled")).toBeUndefined()
    expect(buttonWithText(wrapper, "Dismantle")?.attributes("disabled")).toBeUndefined()
  })
})

// Feature 010 T011 (FR-011, user decision at the Phase B gate): a success to +1..+5 still flashes,
// in the neutral parchment colour; from +6 the flash takes that level's glow colour.
describe("UpgradeAnvil success burst colour", () => {
  const succeedTo = async (previousLevel: number): Promise<VueWrapper> => {
    const startItem: Item = { ...sword, level: previousLevel }
    seedPlayerState({
      gold: 100000,
      diamonds: 100,
      materials: { scroll_low: 10 },
      inventory: [startItem],
    })
    const wrapper = mountAnvil(startItem)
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
          spent: { gold: 0, diamonds: 0, scrolls: 0, scrollMaterial: "scroll_low" },
        },
      },
    })
    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()
    return wrapper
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

// FR-017: "enhanc" never appears in the Upgrade anvil, in any state.
describe("UpgradeAnvil words", () => {
  const textFor = (item: Item | null): string => {
    seedPlayerState({ gold: 0, diamonds: 0, inventory: item ? [item] : [] })
    const wrapper = mountAnvil(item)
    const text = wrapper.text().toLowerCase()
    wrapper.unmount()
    mountedWrapper = null
    return text
  }

  it("never says 'enhanc' in the empty, normal, short, max and enhanced states", () => {
    const enhanced: Item = { ...sword, options: [{ kind: "atkPct", value: 7 }] }
    const states: Array<Item | null> = [
      null,
      sword,
      { ...sword, level: 10 },
      { ...sword, level: 15 },
      enhanced,
    ]
    for (const item of states) {
      expect(textFor(item), JSON.stringify(item?.level)).not.toContain("enhanc")
    }
  })
})

// Feature 032 T016 (FR-014, research R11, contracts/ui-behaviour.md "Notices", "Refusal shown once"):
// the upgrade scope's notice shows above the buttons, and a refusal shows once (notice, no banner).
describe("UpgradeAnvil notice (feature 032)", () => {
  const noticeSelector = '[data-testid="action-notice-upgrade"]'
  const swordElsewhere: Item = { ...sword, id: toItemId("sword-2") }
  const okAnswer = (): ApiResult<PlayerActionResponse> => ({
    ok: true,
    data: { state: buildPlayerStateDto({ inventory: [sword] }), result: { kind: "ok" } },
  })

  it("shows a network failure of Upgrade as the notice above the buttons, with no error banner", async () => {
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
    const wrapper = mountWithSelectedSword()

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    const anvil = wrapper.get('[data-testid="upgrade-anvil"]')
    const notice = anvil.get(noticeSelector)
    expect(notice.text()).toBe(playerMessageFor("unreachable"))
    const upgradeButton = anvil.get('[data-testid="upgrade-button"]')
    expect(
      notice.element.compareDocumentPosition(upgradeButton.element) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(banners(wrapper).filter((banner) => banner.flavor === "error")).toEqual([])
  })

  it("shows 'please wait' as the notice while another action runs, and clears it when that ends", async () => {
    seedPlayerState({
      gold: 280,
      diamonds: 10,
      materials: { scroll_low: 1 },
      inventory: [sword, swordElsewhere],
    })
    let answerOther: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerOther = resolve
      })
    )
    const wrapper = mountAnvil(sword)
    const other = usePlayerActions().equip(swordElsewhere.id, "warrior")

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(wrapper.get(noticeSelector).text()).toBe(playerMessageFor("busy"))
    expect(banners(wrapper).filter((banner) => banner.flavor === "error")).toEqual([])
    answerOther(okAnswer())
    await other
    await flushPromises()
    expect(wrapper.find(noticeSelector).exists()).toBe(false)
  })

  it("shows the view-only refusal as the notice", async () => {
    seedPlayerState({
      gold: 280,
      diamonds: 10,
      materials: { scroll_low: 1 },
      inventory: [sword],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    const wrapper = mountAnvil(sword)

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(wrapper.get(noticeSelector).text()).toBe(playerMessageFor("run-elsewhere"))
    expect(banners(wrapper).filter((banner) => banner.flavor === "error")).toEqual([])
  })

  it("clears the notice when the anvil's item changes", async () => {
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
    const wrapper = mountWithSelectedSword()
    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()
    expect(wrapper.find(noticeSelector).exists()).toBe(true)

    await wrapper.setProps({ item: swordElsewhere })

    expect(wrapper.find(noticeSelector).exists()).toBe(false)
  })

  it("keeps the error banner for an error that writes no notice, and clears an older notice first", async () => {
    sendActionMock.mockResolvedValue({ ok: false, error: { kind: "unreachable" } })
    const wrapper = mountWithSelectedSword()
    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()
    expect(wrapper.find(noticeSelector).exists()).toBe(true)
    // The item is gone from the player's state: the local check answers ITEM_NOT_FOUND.
    seedPlayerState({ gold: 280, diamonds: 10, materials: { scroll_low: 1 }, inventory: [] })
    sendActionMock.mockClear()

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(sendActionMock).not.toHaveBeenCalled()
    expect(wrapper.find(noticeSelector).exists()).toBe(false)
    const errorBanners = banners(wrapper).filter((banner) => banner.flavor === "error")
    expect(errorBanners).toHaveLength(1)
    expect(errorBanners[0].subtitle).toBe(playerMessageFor("ITEM_NOT_FOUND"))
  })

  it("shows nothing for a late failure after another item was picked", async () => {
    let answerLate: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerLate = resolve
      })
    )
    seedPlayerState({
      gold: 280,
      diamonds: 10,
      materials: { scroll_low: 1 },
      inventory: [sword, swordElsewhere],
    })
    const wrapper = mountAnvil(sword)
    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await wrapper.setProps({ item: swordElsewhere })

    answerLate({ ok: false, error: { kind: "unreachable" } })
    await flushPromises()

    expect(wrapper.find(noticeSelector).exists()).toBe(false)
    expect(banners(wrapper).filter((banner) => banner.flavor === "error")).toEqual([])
  })

  it("guard: a successful upgrade still emits its banner and shows no notice", async () => {
    const wrapper = mountWithSelectedSword()
    sendActionMock.mockResolvedValue(upgradeAnswer())

    await buttonWithText(wrapper, "Upgrade")?.trigger("click")
    await flushPromises()

    expect(banners(wrapper)[0]).toMatchObject({ flavor: "success", title: "Upgrade Success!" })
    expect(wrapper.find(noticeSelector).exists()).toBe(false)
  })
})

// Feature 044 T024 (contracts/tutorial-ui.md U4a): the fragment's <aside> carries the marker.
describe("UpgradeAnvil tutorial marker", () => {
  it("marks the upgrade-anvil aside once, and nothing else", () => {
    const wrapper = mountWithSelectedSword()

    const marked = wrapper.findAll('[data-tutorial-target="blacksmithAnvil"]')
    expect(marked).toHaveLength(1)
    expect(marked[0].attributes("data-testid")).toBe("upgrade-anvil")
  })
})
