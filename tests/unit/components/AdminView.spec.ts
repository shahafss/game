import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import * as adminApi from "@/api/admin"
import type { ApiResult } from "@/api/client"
import { AdminView } from "@/components/meta/AdminView"
import { resetAdmin, useAdmin } from "@/composables/useAdmin"
import {
  ADMIN_CURRENCIES,
  ADMIN_MAX_AMOUNT,
  ADMIN_MAX_COPIES,
  ADMIN_MAX_GRANT_LINES,
} from "@/data/admin.config"
import { listItemBasesBySlot } from "@/data/items.catalog"
import { MAX_ITEM_LEVEL, RARITIES } from "@/types/item"
import { toItemId } from "@/types/ids"
import type {
  AdminChangeDto,
  AdminHistoryResponse,
  AdminItemDto,
  AdminPlayerView,
} from "@/types/admin"

// Feature 024 T008 (contracts/admin-ui.md "Layout" 1-3): the panel's header, find and player
// sections. T011 ("Layout" 4-5): the currency change, reason, confirm and apply. T013: item grants
// and removals. T015 ("Layout" 6): the history list.

vi.mock("@/api/admin", () => ({
  getAdminStatus: vi.fn(),
  findPlayer: vi.fn(),
  applyAdminChange: vi.fn(),
  getAdminHistory: vi.fn(),
}))

// The change form reads the signed-in account's id from useAuth (to reload the admin's own state
// after a change to it) and the state reload goes through useGameState.
const auth = vi.hoisted(() => ({ account: { value: null as { id: string } | null } }))
vi.mock("@/composables/useAuth", () => ({ useAuth: () => ({ account: auth.account }) }))
const gameState = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock("@/composables/useGameState", () => ({ useGameState: () => gameState }))

const ACCOUNT_ID = "9b2e5c1a-1d3f-4b7a-8c9e-2f4a6b8c0d1e"

const adminItem = (overrides: Partial<AdminItemDto> = {}): AdminItemDto => ({
  id: toItemId("item-sword"),
  baseId: "dex_sword",
  slot: "weapon",
  rarity: "rare",
  level: 7,
  baseStats: { atk: 19 },
  investedDiamonds: 0,
  weaponType: "sword",
  equippedHeroId: null,
  source: "gear_drop",
  ...overrides,
})

const playerView = (overrides: Partial<AdminPlayerView> = {}): AdminPlayerView => ({
  account: { id: ACCOUNT_ID, kind: "email", email: "player@mail.com" },
  gold: 1234,
  diamonds: 56,
  materials: {
    scroll_low: 1,
    scroll_medium: 2,
    scroll_high: 3,
    scroll_highest: 4,
    enhancement_stone: 5,
    purity_stone: 0,
  },
  items: [],
  version: 4,
  ...overrides,
})

const found = (view: AdminPlayerView): ApiResult<AdminPlayerView> => ({ ok: true, data: view })
const failure = (code: string, status: number): ApiResult<never> =>
  ({
    ok: false,
    error: { kind: "api", status, body: { code, message: "raw server text" } },
  }) as ApiResult<never>

let mountedWrapper: VueWrapper | null = null

const mountView = (): VueWrapper => {
  mountedWrapper = mount(AdminView)
  return mountedWrapper
}

const becomeAdmin = async (): Promise<void> => {
  vi.mocked(adminApi.getAdminStatus).mockResolvedValue({ ok: true, data: { isAdmin: true } })
  await useAdmin().refreshStatus()
}

const findPlayerThrough = async (wrapper: VueWrapper, query = ACCOUNT_ID): Promise<void> => {
  await wrapper.get('[data-testid="admin-query"]').setValue(query)
  await wrapper.get('[data-testid="admin-find"]').trigger("click")
  await flushPromises()
}

beforeEach(() => {
  vi.resetAllMocks()
  gameState.refresh.mockResolvedValue(true)
  auth.account.value = null
  // A find loads the first history page; the tests that care about it set their own answer.
  vi.mocked(adminApi.getAdminHistory).mockResolvedValue({
    ok: true,
    data: { changes: [], nextBefore: null },
  })
  resetAdmin()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("AdminView for someone who is not an admin", () => {
  it("shows only 'Admins only.' and the close button", () => {
    const wrapper = mountView()

    expect(wrapper.get('[data-testid="admin-denied"]').text()).toBe("Admins only.")
    expect(wrapper.find('[data-testid="admin-query"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="admin-find"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="admin-close"]').exists()).toBe(true)
  })

  it("closes through the close button", async () => {
    useAdmin().openAdminView()
    const wrapper = mountView()

    await wrapper.get('[data-testid="admin-close"]').trigger("click")

    expect(useAdmin().adminViewOpen.value).toBe(false)
  })

  it("falls back to 'Admins only.' when a find is answered ADMIN_ONLY", async () => {
    await becomeAdmin()
    vi.mocked(adminApi.findPlayer).mockResolvedValue(failure("ADMIN_ONLY", 403))
    const wrapper = mountView()
    expect(wrapper.find('[data-testid="admin-query"]').exists()).toBe(true)

    await findPlayerThrough(wrapper)

    expect(wrapper.get('[data-testid="admin-denied"]').text()).toBe("Admins only.")
    expect(wrapper.find('[data-testid="admin-query"]').exists()).toBe(false)
  })
})

describe("AdminView find", () => {
  beforeEach(async () => {
    await becomeAdmin()
  })

  it("shows the header, the find field and the find button", () => {
    const wrapper = mountView()

    expect(wrapper.text()).toContain("Admin panel")
    expect(wrapper.text()).toContain("Account id or email")
    expect(wrapper.find('[data-testid="admin-query"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="admin-find"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="admin-player"]').exists()).toBe(false)
  })

  it("keeps Find disabled while the field is empty", async () => {
    const wrapper = mountView()
    expect(wrapper.get('[data-testid="admin-find"]').attributes("disabled")).toBeDefined()

    await wrapper.get('[data-testid="admin-query"]').setValue("  ")
    expect(wrapper.get('[data-testid="admin-find"]').attributes("disabled")).toBeDefined()

    await wrapper.get('[data-testid="admin-query"]').setValue("a@b.com")
    expect(wrapper.get('[data-testid="admin-find"]').attributes("disabled")).toBeUndefined()
  })

  it("sends the typed query, trimmed", async () => {
    vi.mocked(adminApi.findPlayer).mockResolvedValue(found(playerView()))
    const wrapper = mountView()

    await findPlayerThrough(wrapper, "  Player@Mail.com ")

    expect(adminApi.findPlayer).toHaveBeenCalledTimes(1)
    expect(adminApi.findPlayer).toHaveBeenCalledWith("Player@Mail.com")
  })

  it("shows 'No account was found.' and nothing else on a 404", async () => {
    vi.mocked(adminApi.findPlayer).mockResolvedValue(failure("PLAYER_NOT_FOUND", 404))
    const wrapper = mountView()

    await findPlayerThrough(wrapper)

    expect(wrapper.get('[data-testid="admin-not-found"]').text()).toBe("No account was found.")
    expect(wrapper.find('[data-testid="admin-player"]').exists()).toBe(false)
  })

  it("hides an earlier player when the next find misses", async () => {
    vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(found(playerView()))
    const wrapper = mountView()
    await findPlayerThrough(wrapper)
    expect(wrapper.find('[data-testid="admin-player"]').exists()).toBe(true)
    vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(failure("PLAYER_NOT_FOUND", 404))

    await findPlayerThrough(wrapper, "nobody@mail.com")

    expect(wrapper.find('[data-testid="admin-player"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="admin-not-found"]').exists()).toBe(true)
  })

  it("shows the refusal text, not the server's, for another failure", async () => {
    vi.mocked(adminApi.findPlayer).mockResolvedValue(failure("RATE_LIMITED", 429))
    const wrapper = mountView()

    await findPlayerThrough(wrapper)

    const error = wrapper.get('[data-testid="admin-error"]')
    expect(error.text()).toBe("Too many changes. Wait a moment.")
    expect(wrapper.text()).not.toContain("raw server text")
  })
})

describe("AdminView player section", () => {
  beforeEach(async () => {
    await becomeAdmin()
  })

  const showPlayer = async (view: AdminPlayerView): Promise<VueWrapper> => {
    vi.mocked(adminApi.findPlayer).mockResolvedValue(found(view))
    const wrapper = mountView()
    await findPlayerThrough(wrapper)
    return wrapper
  }

  it("shows the id, the email, gold, diamonds and the six materials by name", async () => {
    const wrapper = await showPlayer(playerView())
    const player = wrapper.get('[data-testid="admin-player"]')

    expect(player.text()).toContain(ACCOUNT_ID)
    expect(player.text()).toContain("player@mail.com")
    expect(player.get('[data-testid="admin-player-gold"]').text()).toContain("1234")
    expect(player.get('[data-testid="admin-player-diamonds"]').text()).toContain("56")
    const expectedMaterials: [string, string, string][] = [
      ["scroll_low", "Low Upgrade Scroll", "1"],
      ["scroll_medium", "Medium Upgrade Scroll", "2"],
      ["scroll_high", "High Upgrade Scroll", "3"],
      ["scroll_highest", "Highest Upgrade Scroll", "4"],
      ["enhancement_stone", "Enhancement Stone", "5"],
      ["purity_stone", "Purity Stone", "0"],
    ]
    for (const [materialId, name, count] of expectedMaterials) {
      const row = player.get(`[data-testid="admin-material-${materialId}"]`)
      expect(row.text()).toContain(name)
      expect(row.text()).toContain(count)
    }
  })

  it("shows 'Guest' for an account without an email", async () => {
    const wrapper = await showPlayer(
      playerView({ account: { id: ACCOUNT_ID, kind: "guest", email: null } })
    )

    expect(wrapper.get('[data-testid="admin-player-email"]').text()).toBe("Guest")
  })

  it("copies the id when it is tapped", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } })
    try {
      const wrapper = await showPlayer(playerView())

      await wrapper.get('[data-testid="admin-player-id"]').trigger("click")

      expect(writeText).toHaveBeenCalledWith(ACCOUNT_ID)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("shows no error when the clipboard is missing", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: undefined })
    try {
      const wrapper = await showPlayer(playerView())

      await wrapper.get('[data-testid="admin-player-id"]').trigger("click")
      await flushPromises()

      expect(wrapper.find('[data-testid="admin-error"]').exists()).toBe(false)
      expect(wrapper.text()).not.toContain("Copied")
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("shows no error when the clipboard refuses", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"))
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } })
    try {
      const wrapper = await showPlayer(playerView())

      await wrapper.get('[data-testid="admin-player-id"]').trigger("click")
      await flushPromises()

      expect(wrapper.find('[data-testid="admin-error"]').exists()).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("lists one row per item with name, slot, rarity and level", async () => {
    const wrapper = await showPlayer(
      playerView({
        items: [
          adminItem(),
          adminItem({
            id: toItemId("item-vest"),
            baseId: "dex_vest",
            slot: "armor",
            rarity: "epic",
            level: 0,
          }),
        ],
      })
    )

    const sword = wrapper.get('[data-testid="admin-item-item-sword"]')
    expect(sword.text()).toContain("Sword of Dexterity")
    expect(sword.text()).toContain("Weapon")
    expect(sword.text()).toContain("Rare")
    expect(sword.text()).toContain("+7")
    const vest = wrapper.get('[data-testid="admin-item-item-vest"]')
    expect(vest.text()).toContain("Vest of Dexterity")
    expect(vest.text()).toContain("Armor")
    expect(vest.text()).toContain("Epic")
    expect(vest.text()).toContain("+0")
  })

  it("falls back to the base id for an item the catalog no longer has", async () => {
    const wrapper = await showPlayer(
      playerView({ items: [adminItem({ id: toItemId("item-old"), baseId: "retired_blade" })] })
    )

    expect(wrapper.get('[data-testid="admin-item-item-old"]').text()).toContain("retired_blade")
  })

  it("renders the stone options and the drop options of an item", async () => {
    const wrapper = await showPlayer(
      playerView({
        items: [
          adminItem({
            options: [{ kind: "hpPct", value: 5 }],
            dropOptions: [{ kind: "atkPct", value: 8 }],
          }),
        ],
      })
    )

    const row = wrapper.get('[data-testid="admin-item-item-sword"]')
    expect(row.find('[data-testid="item-options"]').exists()).toBe(true)
    expect(row.find('[data-testid="item-drop-options"]').exists()).toBe(true)
  })

  it("says who wears an item", async () => {
    const wrapper = await showPlayer(
      playerView({
        items: [
          adminItem({ equippedHeroId: "archer" }),
          adminItem({ id: toItemId("item-spare"), equippedHeroId: null }),
        ],
      })
    )

    expect(wrapper.get('[data-testid="admin-item-item-sword"]').text()).toContain("Worn by Archer")
    expect(wrapper.get('[data-testid="admin-item-item-spare"]').text()).not.toContain("Worn by")
  })

  it("tags an admin-granted item and no other", async () => {
    const wrapper = await showPlayer(
      playerView({
        items: [
          adminItem({ source: "admin" }),
          adminItem({ id: toItemId("item-drop"), source: "gear_drop" }),
        ],
      })
    )

    expect(
      wrapper.find('[data-testid="admin-item-item-sword"] [data-testid="admin-tag"]').exists()
    ).toBe(true)
    expect(
      wrapper.find('[data-testid="admin-item-item-drop"] [data-testid="admin-tag"]').exists()
    ).toBe(false)
  })
})

describe("AdminView currency change", () => {
  beforeEach(async () => {
    await becomeAdmin()
  })

  const showPlayer = async (view: AdminPlayerView = playerView()): Promise<VueWrapper> => {
    vi.mocked(adminApi.findPlayer).mockResolvedValue(found(view))
    const wrapper = mountView()
    await findPlayerThrough(wrapper)
    return wrapper
  }

  const amountField = (wrapper: VueWrapper, currency: string) =>
    wrapper.get(`[data-testid="admin-currency-${currency}-amount"]`)

  const type = async (wrapper: VueWrapper, currency: string, text: string): Promise<void> => {
    await amountField(wrapper, currency).setValue(text)
  }

  const typeReason = async (wrapper: VueWrapper, text: string): Promise<void> => {
    await wrapper.get('[data-testid="admin-note"]').setValue(text)
  }

  const reviewDisabled = (wrapper: VueWrapper): boolean =>
    wrapper.get('[data-testid="admin-review"]').attributes("disabled") !== undefined

  it("shows no change section before a player is found", () => {
    const wrapper = mountView()
    expect(wrapper.find('[data-testid="admin-change"]').exists()).toBe(false)
  })

  it("shows one row per currency with a Grant/Remove switch and the maximum as placeholder", async () => {
    const wrapper = await showPlayer()

    for (const currency of ADMIN_CURRENCIES) {
      const row = wrapper.get(`[data-testid="admin-currency-${currency}"]`)
      const direction = row.get(`[data-testid="admin-currency-${currency}-direction"]`)
      expect(direction.text()).toBe("Grant")
      expect(amountField(wrapper, currency).attributes("placeholder")).toContain(
        String(ADMIN_MAX_AMOUNT[currency])
      )
    }
    expect(
      wrapper.findAll('[data-testid^="admin-currency-"][data-testid$="-amount"]')
    ).toHaveLength(ADMIN_CURRENCIES.length)
  })

  it("switches a row between Grant and Remove", async () => {
    const wrapper = await showPlayer()
    const direction = wrapper.get('[data-testid="admin-currency-gold-direction"]')

    await direction.trigger("click")
    expect(direction.text()).toBe("Remove")
    await direction.trigger("click")
    expect(direction.text()).toBe("Grant")
  })

  it("keeps Review off until there is a part, a valid amount and a reason", async () => {
    const wrapper = await showPlayer()
    expect(reviewDisabled(wrapper)).toBe(true)

    await type(wrapper, "gold", "500")
    expect(reviewDisabled(wrapper)).toBe(true)

    await typeReason(wrapper, "Refund")
    expect(reviewDisabled(wrapper)).toBe(false)
  })

  it.each([
    ["0", "0"],
    ["a fraction", "1.5"],
    ["above the maximum", String(ADMIN_MAX_AMOUNT.gold + 1)],
  ])("marks an amount that is %s and keeps Review off", async (_name, text) => {
    const wrapper = await showPlayer()
    await typeReason(wrapper, "Refund")

    await type(wrapper, "gold", text)

    expect(amountField(wrapper, "gold").attributes("aria-invalid")).toBe("true")
    expect(reviewDisabled(wrapper)).toBe(true)
  })

  it("does not mark an empty amount", async () => {
    const wrapper = await showPlayer()

    expect(amountField(wrapper, "gold").attributes("aria-invalid")).toBe("false")
  })

  it("keeps Review off when one row is invalid even if another is fine", async () => {
    const wrapper = await showPlayer()
    await typeReason(wrapper, "Refund")
    await type(wrapper, "diamonds", "5")
    await type(wrapper, "gold", "0")

    expect(reviewDisabled(wrapper)).toBe(true)
  })

  it("shows a reason counter and keeps Review off for 501 characters", async () => {
    const wrapper = await showPlayer()
    await type(wrapper, "gold", "5")

    await typeReason(wrapper, "n".repeat(500))
    expect(wrapper.get('[data-testid="admin-note-count"]').text()).toBe("500/500")
    expect(reviewDisabled(wrapper)).toBe(false)

    await typeReason(wrapper, "n".repeat(501))
    expect(wrapper.get('[data-testid="admin-note-count"]').text()).toBe("501/500")
    expect(reviewDisabled(wrapper)).toBe(true)
  })

  it("lists every part and the reason in the confirm step", async () => {
    const wrapper = await showPlayer()
    await type(wrapper, "gold", "500")
    await wrapper.get('[data-testid="admin-currency-purity_stone-direction"]').trigger("click")
    await type(wrapper, "purity_stone", "2")
    await typeReason(wrapper, "Refund for the bug")

    await wrapper.get('[data-testid="admin-review"]').trigger("click")

    const confirm = wrapper.get('[data-testid="admin-confirm"]')
    expect(confirm.text()).toContain("+500 Gold")
    expect(confirm.text()).toContain("\u22122 Purity Stone")
    expect(confirm.text()).toContain("Refund for the bug")
    expect(adminApi.applyAdminChange).not.toHaveBeenCalled()
  })

  it("goes back from the confirm step without sending anything", async () => {
    const wrapper = await showPlayer()
    await type(wrapper, "gold", "5")
    await typeReason(wrapper, "Refund")
    await wrapper.get('[data-testid="admin-review"]').trigger("click")

    await wrapper.get('[data-testid="admin-back"]').trigger("click")

    expect(wrapper.find('[data-testid="admin-confirm"]').exists()).toBe(false)
    expect(adminApi.applyAdminChange).not.toHaveBeenCalled()
    expect(amountField(wrapper, "gold").element).toHaveProperty("value", "5")
  })

  it("applies once per tap, shows the new balance and the notice, and clears the draft", async () => {
    const wrapper = await showPlayer()
    await type(wrapper, "gold", "500")
    await typeReason(wrapper, "Refund")
    await wrapper.get('[data-testid="admin-review"]').trigger("click")
    vi.mocked(adminApi.applyAdminChange).mockResolvedValue(found(playerView({ gold: 1734 })))

    await wrapper.get('[data-testid="admin-apply"]').trigger("click")
    await flushPromises()

    expect(adminApi.applyAdminChange).toHaveBeenCalledTimes(1)
    expect(adminApi.applyAdminChange).toHaveBeenCalledWith(
      ACCOUNT_ID,
      expect.objectContaining({
        note: "Refund",
        currencies: [{ currency: "gold", direction: "grant", amount: 500 }],
      })
    )
    expect(wrapper.find('[data-testid="admin-confirm"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="admin-notice"]').text()).toBe("Change applied.")
    expect(wrapper.get('[data-testid="admin-player-gold"]').text()).toContain("1734")
    expect(amountField(wrapper, "gold").element).toHaveProperty("value", "")
  })

  it("disables Apply while the request is in flight", async () => {
    const wrapper = await showPlayer()
    await type(wrapper, "gold", "500")
    await typeReason(wrapper, "Refund")
    await wrapper.get('[data-testid="admin-review"]').trigger("click")
    let resolveApply: (value: ApiResult<AdminPlayerView>) => void = () => {}
    vi.mocked(adminApi.applyAdminChange).mockReturnValue(
      new Promise((resolve) => {
        resolveApply = resolve
      })
    )

    await wrapper.get('[data-testid="admin-apply"]').trigger("click")
    expect(wrapper.get('[data-testid="admin-apply"]').attributes("disabled")).toBeDefined()
    await wrapper.get('[data-testid="admin-apply"]').trigger("click")

    expect(adminApi.applyAdminChange).toHaveBeenCalledTimes(1)
    resolveApply(found(playerView()))
    await flushPromises()
  })

  it("shows the refusal text with the owned amount and keeps the draft", async () => {
    const wrapper = await showPlayer()
    await wrapper.get('[data-testid="admin-currency-gold-direction"]').trigger("click")
    await type(wrapper, "gold", "5000")
    await typeReason(wrapper, "Take back")
    await wrapper.get('[data-testid="admin-review"]').trigger("click")
    vi.mocked(adminApi.applyAdminChange).mockResolvedValue({
      ok: false,
      error: {
        kind: "api",
        status: 409,
        body: {
          code: "BALANCE_TOO_LOW",
          message: "raw server text",
          details: { currency: "gold", owned: 1234, requested: 5000 },
        },
      },
    })

    await wrapper.get('[data-testid="admin-apply"]').trigger("click")
    await flushPromises()

    expect(wrapper.get('[data-testid="admin-error"]').text()).toBe(
      "Can't remove 5000 Gold: the player has 1234. Nothing was changed."
    )
    expect(wrapper.find('[data-testid="admin-confirm"]').exists()).toBe(false)
    expect(amountField(wrapper, "gold").element).toHaveProperty("value", "5000")
    expect(wrapper.text()).not.toContain("raw server text")
  })

  describe("when the answer may have been lost", () => {
    const loseOnce = async (): Promise<VueWrapper> => {
      const wrapper = await showPlayer()
      await type(wrapper, "gold", "500")
      await typeReason(wrapper, "Refund")
      await wrapper.get('[data-testid="admin-review"]').trigger("click")
      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce({
        ok: false,
        error: { kind: "timeout" },
      })
      await wrapper.get('[data-testid="admin-apply"]').trigger("click")
      await flushPromises()
      return wrapper
    }

    it("locks the form and offers Apply again and Discard", async () => {
      const wrapper = await loseOnce()

      expect(wrapper.get('[data-testid="admin-lost"]').text()).toContain(
        "No answer from the server. Apply again to retry."
      )
      expect(wrapper.find('[data-testid="admin-confirm"]').exists()).toBe(false)
      expect(amountField(wrapper, "gold").attributes("disabled")).toBeDefined()
      expect(amountField(wrapper, "diamonds").attributes("disabled")).toBeDefined()
      expect(
        wrapper.get('[data-testid="admin-currency-gold-direction"]').attributes("disabled")
      ).toBeDefined()
      expect(wrapper.get('[data-testid="admin-note"]').attributes("disabled")).toBeDefined()
      expect(wrapper.get('[data-testid="admin-review"]').attributes("disabled")).toBeDefined()
    })

    it("Apply again sends the identical request", async () => {
      const wrapper = await loseOnce()
      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(found(playerView({ gold: 1734 })))

      await wrapper.get('[data-testid="admin-apply-again"]').trigger("click")
      await flushPromises()

      const [firstCall, secondCall] = vi.mocked(adminApi.applyAdminChange).mock.calls
      expect(secondCall).toEqual(firstCall)
      expect(wrapper.find('[data-testid="admin-lost"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="admin-notice"]').text()).toBe("Change applied.")
    })

    it("Discard drops the draft and the player view", async () => {
      const wrapper = await loseOnce()

      await wrapper.get('[data-testid="admin-discard"]').trigger("click")

      expect(wrapper.find('[data-testid="admin-lost"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="admin-player"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="admin-change"]').exists()).toBe(false)
    })
  })
})

describe("AdminView item grants and removals", () => {
  const SWORD_ID = toItemId("item-sword")
  const VEST_ID = toItemId("item-vest")

  beforeEach(async () => {
    await becomeAdmin()
  })

  const swordItem = adminItem({ id: SWORD_ID, rarity: "epic", level: 3, equippedHeroId: "archer" })
  const vestItem = adminItem({
    id: VEST_ID,
    baseId: "dex_vest",
    slot: "armor",
    weaponType: undefined,
    rarity: "uncommon",
    level: 1,
  })

  const showPlayer = async (view?: AdminPlayerView): Promise<VueWrapper> => {
    vi.mocked(adminApi.findPlayer).mockResolvedValue(
      found(view ?? playerView({ items: [swordItem, vestItem] }))
    )
    const wrapper = mountView()
    await findPlayerThrough(wrapper)
    return wrapper
  }

  const grantField = (wrapper: VueWrapper, name: string) =>
    wrapper.get(`[data-testid="admin-grant-${name}"]`)

  const optionTexts = (wrapper: VueWrapper, name: string): string[] =>
    grantField(wrapper, name)
      .findAll("option")
      .map((option) => option.text())

  const addLine = async (wrapper: VueWrapper): Promise<void> => {
    await grantField(wrapper, "add").trigger("click")
  }

  const typeReason = async (wrapper: VueWrapper, text = "Because"): Promise<void> => {
    await wrapper.get('[data-testid="admin-note"]').setValue(text)
  }

  const reviewDisabled = (wrapper: VueWrapper): boolean =>
    wrapper.get('[data-testid="admin-review"]').attributes("disabled") !== undefined

  const weaponNames = listItemBasesBySlot("weapon").map((base) => base.displayName)

  describe("the grant form", () => {
    it("offers the weapon catalog first, every rarity, levels 0 to 15 and copies 1 to 10", async () => {
      const wrapper = await showPlayer()

      expect(grantField(wrapper, "slot").element).toHaveProperty("value", "weapon")
      expect(optionTexts(wrapper, "item")).toEqual(weaponNames)
      expect(optionTexts(wrapper, "rarity")).toEqual([
        "Common",
        "Uncommon",
        "Rare",
        "Epic",
        "Legendary",
      ])
      expect(RARITIES).toHaveLength(5)
      expect(optionTexts(wrapper, "level")).toEqual(
        Array.from({ length: MAX_ITEM_LEVEL + 1 }, (_value, level) => String(level))
      )
      expect(optionTexts(wrapper, "copies")).toEqual(
        Array.from({ length: ADMIN_MAX_COPIES }, (_value, count) => String(count + 1))
      )
    })

    it("filters the catalog by the chosen slot", async () => {
      const wrapper = await showPlayer()

      await grantField(wrapper, "slot").setValue("ring")

      expect(optionTexts(wrapper, "item")).toEqual(
        listItemBasesBySlot("ring").map((base) => base.displayName)
      )
      expect(optionTexts(wrapper, "item")).not.toEqual(weaponNames)
    })

    it("adds a line to the draft list and lets it be removed", async () => {
      const wrapper = await showPlayer()
      await grantField(wrapper, "rarity").setValue("rare")
      await grantField(wrapper, "level").setValue("7")
      await grantField(wrapper, "copies").setValue("2")

      await addLine(wrapper)

      expect(wrapper.get('[data-testid="admin-grant-line-0"]').text()).toContain(
        `+2 Rare ${weaponNames[0]} +7`
      )
      await wrapper.get('[data-testid="admin-grant-line-0-remove"]').trigger("click")
      expect(wrapper.find('[data-testid="admin-grant-line-0"]').exists()).toBe(false)
    })

    it("takes at most ten lines, then Add is disabled", async () => {
      const wrapper = await showPlayer()

      for (let count = 0; count < ADMIN_MAX_GRANT_LINES; count++) {
        expect(grantField(wrapper, "add").attributes("disabled")).toBeUndefined()
        await addLine(wrapper)
      }

      expect(grantField(wrapper, "add").attributes("disabled")).toBeDefined()
      expect(wrapper.findAll('[data-testid^="admin-grant-line-"][data-testid$="-remove"]')).toHaveLength(
        ADMIN_MAX_GRANT_LINES
      )
    })

    it("lets a change hold only a grant: Review needs a line and a reason", async () => {
      const wrapper = await showPlayer()
      await typeReason(wrapper)
      expect(reviewDisabled(wrapper)).toBe(true)

      await addLine(wrapper)

      expect(reviewDisabled(wrapper)).toBe(false)
    })
  })

  describe("removing items", () => {
    it("toggles an item row for removal by tapping it", async () => {
      const wrapper = await showPlayer()
      const row = wrapper.get(`[data-testid="admin-item-${VEST_ID}"]`)
      expect(row.text()).not.toContain("Marked for removal")

      await row.trigger("click")
      expect(row.text()).toContain("Marked for removal")
      expect(row.attributes("aria-pressed")).toBe("true")

      await row.trigger("click")
      expect(row.text()).not.toContain("Marked for removal")
      expect(row.attributes("aria-pressed")).toBe("false")
    })

    it("says a worn item will be taken off, and an unworn one not", async () => {
      const wrapper = await showPlayer()
      const worn = wrapper.get(`[data-testid="admin-item-${SWORD_ID}"]`)
      const spare = wrapper.get(`[data-testid="admin-item-${VEST_ID}"]`)

      expect(worn.text()).not.toContain("Will be taken off")
      await worn.trigger("click")
      await spare.trigger("click")

      expect(worn.text()).toContain("Will be taken off")
      expect(spare.text()).not.toContain("Will be taken off")
    })

    it("lets a change hold only a removal", async () => {
      const wrapper = await showPlayer()
      await typeReason(wrapper)
      expect(reviewDisabled(wrapper)).toBe(true)

      await wrapper.get(`[data-testid="admin-item-${VEST_ID}"]`).trigger("click")

      expect(reviewDisabled(wrapper)).toBe(false)
    })
  })

  describe("review and apply", () => {
    const draftBoth = async (wrapper: VueWrapper): Promise<void> => {
      await grantField(wrapper, "rarity").setValue("rare")
      await grantField(wrapper, "level").setValue("7")
      await addLine(wrapper)
      await wrapper.get(`[data-testid="admin-item-${SWORD_ID}"]`).trigger("click")
      await typeReason(wrapper, "Swap")
    }

    it("lists the grant and the removal in the confirm step", async () => {
      const wrapper = await showPlayer()
      await draftBoth(wrapper)

      await wrapper.get('[data-testid="admin-review"]').trigger("click")

      const confirm = wrapper.get('[data-testid="admin-confirm"]').text()
      expect(confirm).toContain(`+1 Rare ${weaponNames[0]} +7`)
      expect(confirm).toContain(`Remove Epic ${weaponNames[0]} +3 (worn by Archer)`)
    })

    it("sends grantItems and removeItemIds exactly as drafted", async () => {
      const wrapper = await showPlayer()
      await draftBoth(wrapper)
      await wrapper.get('[data-testid="admin-review"]').trigger("click")
      vi.mocked(adminApi.applyAdminChange).mockResolvedValue(found(playerView()))

      await wrapper.get('[data-testid="admin-apply"]').trigger("click")
      await flushPromises()

      expect(adminApi.applyAdminChange).toHaveBeenCalledWith(ACCOUNT_ID, {
        requestId: expect.any(String),
        note: "Swap",
        grantItems: [
          { baseId: listItemBasesBySlot("weapon")[0].baseId, rarity: "rare", level: 7, copies: 1 },
        ],
        removeItemIds: [SWORD_ID],
      })
      expect(wrapper.get('[data-testid="admin-notice"]').text()).toBe("Change applied.")
      expect(wrapper.find('[data-testid="admin-grant-line-0"]').exists()).toBe(false)
    })

    it("shows the ITEM_NOT_FOUND text and keeps the draft", async () => {
      const wrapper = await showPlayer()
      await draftBoth(wrapper)
      await wrapper.get('[data-testid="admin-review"]').trigger("click")
      vi.mocked(adminApi.applyAdminChange).mockResolvedValue(failure("ITEM_NOT_FOUND", 409))

      await wrapper.get('[data-testid="admin-apply"]').trigger("click")
      await flushPromises()

      expect(wrapper.get('[data-testid="admin-error"]').text()).toBe(
        "An item to remove is no longer in the player's inventory. Find the player again."
      )
      expect(wrapper.find('[data-testid="admin-grant-line-0"]').exists()).toBe(true)
      expect(wrapper.text()).not.toContain("raw server text")
    })
  })

  describe("while a change is being sent or waits for a retry (R12)", () => {
    const sendAndHold = async (wrapper: VueWrapper): Promise<(value: ApiResult<AdminPlayerView>) => void> => {
      await grantField(wrapper, "rarity").setValue("rare")
      await addLine(wrapper)
      await wrapper.get(`[data-testid="admin-item-${SWORD_ID}"]`).trigger("click")
      await wrapper.get('[data-testid="admin-currency-gold-amount"]').setValue("500")
      await typeReason(wrapper, "Swap")
      await wrapper.get('[data-testid="admin-review"]').trigger("click")
      let resolveApply: (value: ApiResult<AdminPlayerView>) => void = () => {}
      vi.mocked(adminApi.applyAdminChange).mockReturnValue(
        new Promise((resolve) => {
          resolveApply = resolve
        })
      )
      await wrapper.get('[data-testid="admin-apply"]').trigger("click")
      return resolveApply
    }

    const disabledOf = (wrapper: VueWrapper, testId: string): boolean =>
      wrapper.get(`[data-testid="${testId}"]`).attributes("disabled") !== undefined

    it("disables every field and changes nothing in the draft while the request is pending", async () => {
      const wrapper = await showPlayer()
      const resolveApply = await sendAndHold(wrapper)
      const admin = useAdmin()
      expect(admin.busy.value).toBe(true)

      for (const testId of [
        "admin-currency-gold-amount",
        "admin-currency-gold-direction",
        "admin-note",
        "admin-grant-slot",
        "admin-grant-item",
        "admin-grant-rarity",
        "admin-grant-level",
        "admin-grant-copies",
        "admin-grant-add",
        "admin-grant-line-0-remove",
      ]) {
        expect(disabledOf(wrapper, testId), testId).toBe(true)
      }
      // A tap on an item row and an edit made in code change nothing either.
      await wrapper.get(`[data-testid="admin-item-${VEST_ID}"]`).trigger("click")
      admin.setCurrencyAmount("gold", "999")
      admin.setNote("Other")
      admin.removeGrant(0)

      expect(admin.draft.removeItemIds).toEqual([SWORD_ID])
      expect(admin.draft.currencies.gold.amount).toBe("500")
      expect(admin.draft.note).toBe("Swap")
      expect(admin.draft.grants).toHaveLength(1)

      resolveApply(found(playerView()))
      await flushPromises()
    })

    it("keeps the fields and the item rows locked after a lost answer", async () => {
      const wrapper = await showPlayer()
      const resolveApply = await sendAndHold(wrapper)
      resolveApply({ ok: false, error: { kind: "timeout" } })
      await flushPromises()

      for (const testId of [
        "admin-currency-gold-amount",
        "admin-grant-add",
        "admin-grant-slot",
        "admin-grant-line-0-remove",
      ]) {
        expect(disabledOf(wrapper, testId), testId).toBe(true)
      }
      await wrapper.get(`[data-testid="admin-item-${VEST_ID}"]`).trigger("click")
      expect(useAdmin().draft.removeItemIds).toEqual([SWORD_ID])
    })
  })

  describe("the admin's own account (reloads the state after a change)", () => {
    const applyGold = async (wrapper: VueWrapper): Promise<void> => {
      await wrapper.get('[data-testid="admin-currency-gold-amount"]').setValue("5")
      await typeReason(wrapper, "Self")
      await wrapper.get('[data-testid="admin-review"]').trigger("click")
      vi.mocked(adminApi.applyAdminChange).mockResolvedValue(found(playerView()))
      await wrapper.get('[data-testid="admin-apply"]').trigger("click")
      await flushPromises()
    }

    it("refreshes the game state when the change is to the signed-in account", async () => {
      auth.account.value = { id: ACCOUNT_ID }
      const wrapper = await showPlayer()

      await applyGold(wrapper)

      expect(adminApi.applyAdminChange).toHaveBeenCalledTimes(1)
      expect(gameState.refresh).toHaveBeenCalledTimes(1)
      expect(gameState.refresh).toHaveBeenCalledWith({ background: true })
    })

    it("does not refresh it for another account", async () => {
      auth.account.value = { id: "11111111-2222-4333-8444-555555555555" }
      const wrapper = await showPlayer()
      await applyGold(wrapper)
      expect(gameState.refresh).not.toHaveBeenCalled()
    })

    it("does not refresh it when no account is signed in", async () => {
      auth.account.value = null
      const wrapper = await showPlayer()
      await applyGold(wrapper)
      expect(adminApi.applyAdminChange).toHaveBeenCalledTimes(1)
      expect(gameState.refresh).not.toHaveBeenCalled()
    })
  })
})

describe("AdminView history", () => {
  const ADMIN_ACCOUNT_ID = "22222222-2222-4222-8222-222222222222"
  const OTHER_ADMIN_ID = "33333333-3333-4333-8333-333333333333"

  const change = (number: number, overrides: Partial<AdminChangeDto> = {}): AdminChangeDto => ({
    requestId: `10000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
    at: `2026-11-0${number}T10:30:00.000Z`,
    adminAccountId: OTHER_ADMIN_ID,
    note: `Reason ${number}`,
    currencies: { gold: 500 },
    itemsGranted: [],
    itemsRemoved: [],
    ...overrides,
  })

  const page = (
    changes: AdminChangeDto[],
    nextBefore: number | null = null
  ): ApiResult<AdminHistoryResponse> => ({ ok: true, data: { changes, nextBefore } })

  beforeEach(async () => {
    await becomeAdmin()
    auth.account.value = { id: ADMIN_ACCOUNT_ID }
  })

  const showPlayer = async (): Promise<VueWrapper> => {
    vi.mocked(adminApi.findPlayer).mockResolvedValue(found(playerView()))
    const wrapper = mountView()
    await findPlayerThrough(wrapper)
    return wrapper
  }

  const entries = (wrapper: VueWrapper) =>
    wrapper.findAll('[data-testid="admin-history-entry"]')

  it("shows nothing before a player is found", () => {
    const wrapper = mountView()

    expect(wrapper.find('[data-testid="admin-history"]').exists()).toBe(false)
  })

  it("loads the first page for the found player and lists the changes in the order given", async () => {
    vi.mocked(adminApi.getAdminHistory).mockResolvedValue(page([change(2), change(1)]))

    const wrapper = await showPlayer()

    expect(adminApi.getAdminHistory).toHaveBeenCalledWith(ACCOUNT_ID)
    const texts = entries(wrapper).map((entry) => entry.text())
    expect(texts).toHaveLength(2)
    expect(texts[0]).toContain("Reason 2")
    expect(texts[1]).toContain("Reason 1")
  })

  it("shows each change's time, the admin id, the parts in the confirm wording and the reason", async () => {
    vi.mocked(adminApi.getAdminHistory).mockResolvedValue(
      page([
        change(1, {
          currencies: { gold: 500, purity_stone: -2 },
          itemsGranted: [
            { itemId: "a", baseId: "dex_sword", rarity: "rare", level: 7 },
            { itemId: "b", baseId: "dex_sword", rarity: "rare", level: 7 },
          ],
          itemsRemoved: [{ itemId: "c", baseId: "dex_vest", rarity: "epic", level: 3 }],
        }),
      ])
    )

    const wrapper = await showPlayer()
    const [entry] = entries(wrapper)

    expect(entry.get('[data-testid="admin-history-time"]').text()).toBe(
      new Date("2026-11-01T10:30:00.000Z").toLocaleString()
    )
    expect(entry.get('[data-testid="admin-history-admin"]').text()).toContain(OTHER_ADMIN_ID)
    const parts = entry.findAll('[data-testid="admin-history-part"]').map((part) => part.text())
    expect(parts).toEqual([
      "+500 Gold",
      "\u22122 Purity Stone",
      "+2 Rare Sword of Dexterity +7",
      "Remove Epic Vest of Dexterity +3",
    ])
    expect(entry.get('[data-testid="admin-history-note"]').text()).toBe("Reason 1")
  })

  it("shows 'You' when the admin of a change is the signed-in account, else the id", async () => {
    vi.mocked(adminApi.getAdminHistory).mockResolvedValue(
      page([
        change(2, { adminAccountId: ADMIN_ACCOUNT_ID.toUpperCase() }),
        change(1, { adminAccountId: OTHER_ADMIN_ID }),
      ])
    )

    const wrapper = await showPlayer()
    const [mine, theirs] = entries(wrapper).map((entry) =>
      entry.get('[data-testid="admin-history-admin"]').text()
    )

    expect(mine).toBe("You")
    expect(theirs).toContain(OTHER_ADMIN_ID)
    expect(theirs).not.toContain("You")
  })

  it("shows the admin id when nobody is signed in", async () => {
    auth.account.value = null
    vi.mocked(adminApi.getAdminHistory).mockResolvedValue(
      page([change(1, { adminAccountId: ADMIN_ACCOUNT_ID })])
    )

    const wrapper = await showPlayer()

    expect(entries(wrapper)[0].get('[data-testid="admin-history-admin"]').text()).toContain(
      ADMIN_ACCOUNT_ID
    )
  })

  it("says so when the player has no admin changes", async () => {
    const wrapper = await showPlayer()

    expect(wrapper.get('[data-testid="admin-history"]').text()).toContain("No admin changes yet.")
    expect(entries(wrapper)).toHaveLength(0)
    expect(wrapper.find('[data-testid="admin-history-older"]').exists()).toBe(false)
  })

  it("shows 'Load older' only while nextBefore is not null, and appends the next page", async () => {
    vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(page([change(3)], 41))
    const wrapper = await showPlayer()
    const older = wrapper.get('[data-testid="admin-history-older"]')
    expect(older.text()).toBe("Load older")

    vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(page([change(2), change(1)], null))
    await older.trigger("click")
    await flushPromises()

    expect(adminApi.getAdminHistory).toHaveBeenLastCalledWith(ACCOUNT_ID, 41)
    expect(entries(wrapper)).toHaveLength(3)
    expect(wrapper.find('[data-testid="admin-history-older"]').exists()).toBe(false)
  })

  it("reloads the first page after a successful change and shows the new entry", async () => {
    vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(page([]))
    const wrapper = await showPlayer()
    expect(entries(wrapper)).toHaveLength(0)

    vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(page([change(5)]))
    vi.mocked(adminApi.applyAdminChange).mockResolvedValue(found(playerView({ gold: 1734 })))
    await wrapper.get('[data-testid="admin-currency-gold-amount"]').setValue("500")
    await wrapper.get('[data-testid="admin-note"]').setValue("Refund")
    await wrapper.get('[data-testid="admin-review"]').trigger("click")
    await wrapper.get('[data-testid="admin-apply"]').trigger("click")
    await flushPromises()

    expect(entries(wrapper)).toHaveLength(1)
    expect(entries(wrapper)[0].text()).toContain("Reason 5")
  })

  it("shows an error with a retry when the history can't be loaded", async () => {
    vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce({
      ok: false,
      error: { kind: "unreachable" },
    })
    const wrapper = await showPlayer()

    expect(wrapper.get('[data-testid="admin-history-error"]').text()).toContain(
      "The history could not be loaded."
    )

    vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(page([change(1)]))
    await wrapper.get('[data-testid="admin-history-retry"]').trigger("click")
    await flushPromises()

    expect(wrapper.find('[data-testid="admin-history-error"]').exists()).toBe(false)
    expect(entries(wrapper)).toHaveLength(1)
  })
})
