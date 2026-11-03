import { describe, it, expect, vi, beforeEach } from "vitest"
import { resetAdmin, useAdmin } from "@/composables/useAdmin"
import * as adminApi from "@/api/admin"
import type { ApiResult } from "@/api/client"
import { ADMIN_MAX_GRANT_LINES, ADMIN_MAX_REMOVALS } from "@/data/admin.config"
import { toItemId } from "@/types/ids"
import type {
  AdminChangeDto,
  AdminHistoryResponse,
  AdminItemDto,
  AdminItemGrant,
  AdminPlayerView,
  AdminStatusResponse,
} from "@/types/admin"

// Feature 024 T007 (contracts/admin-ui.md "Entry", "Behaviour"): the admin panel's state.

vi.mock("@/api/admin", () => ({
  getAdminStatus: vi.fn(),
  findPlayer: vi.fn(),
  applyAdminChange: vi.fn(),
  getAdminHistory: vi.fn(),
}))
const uuids = vi.hoisted(() => ({ counter: 0, randomUuid: vi.fn() }))
vi.mock("@/api/uuid", () => ({ randomUuid: uuids.randomUuid }))
const gameState = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock("@/composables/useGameState", () => ({ useGameState: () => gameState }))
const persistence = vi.hoisted(() => ({
  loadAuthRecord: vi.fn(),
  updateAuthRecord: vi.fn(),
  loadOrCreateDeviceRecord: vi.fn(),
  createPreferencesTokenStore: vi.fn(),
}))
vi.mock("@/composables/usePersistence", () => persistence)

const PLAYER_VIEW: AdminPlayerView = {
  account: { id: "11111111-1111-4111-8111-111111111111", kind: "email", email: "p@mail.com" },
  gold: 10,
  diamonds: 2,
  materials: {
    scroll_low: 0,
    scroll_medium: 0,
    scroll_high: 0,
    scroll_highest: 0,
    enhancement_stone: 0,
    purity_stone: 0,
  },
  items: [],
  version: 3,
}

const apiFailure = (code: string, status = 409) =>
  ({
    ok: false,
    error: { kind: "api", status, body: { code, message: "server text" } },
  }) as ApiResult<never>

const statusOk = (isAdmin: boolean): ApiResult<AdminStatusResponse> => ({
  ok: true,
  data: { isAdmin },
})
const viewOk = (view: AdminPlayerView = PLAYER_VIEW): ApiResult<AdminPlayerView> => ({
  ok: true,
  data: view,
})
const unreachable = { ok: false, error: { kind: "unreachable" } } as ApiResult<never>

const changeDto = (number: number): AdminChangeDto => ({
  requestId: `10000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
  at: "2026-11-02T10:00:00.000Z",
  adminAccountId: "22222222-2222-4222-8222-222222222222",
  note: `Change ${number}`,
  currencies: { gold: number },
  itemsGranted: [],
  itemsRemoved: [],
})
const historyOk = (
  changes: AdminChangeDto[],
  nextBefore: number | null = null
): ApiResult<AdminHistoryResponse> => ({ ok: true, data: { changes, nextBefore } })

const requestIdOf = (number: number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`

describe("useAdmin", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    uuids.counter = 0
    // Distinct, valid-looking ids: request-1, request-2, ...
    uuids.randomUuid.mockImplementation(
      () => `00000000-0000-4000-8000-${String(++uuids.counter).padStart(12, "0")}`
    )
    gameState.refresh.mockResolvedValue(true)
    // A find or a change loads the first history page; most tests don't care about it.
    vi.mocked(adminApi.getAdminHistory).mockResolvedValue(historyOk([]))
    resetAdmin()
  })

  describe("refreshStatus", () => {
    it("sets isAdmin from the answer", async () => {
      vi.mocked(adminApi.getAdminStatus).mockResolvedValue(statusOk(true))
      const admin = useAdmin()
      expect(admin.isAdmin.value).toBe(false)

      await admin.refreshStatus()

      expect(admin.isAdmin.value).toBe(true)
    })

    it("sets isAdmin back to false when the answer says so", async () => {
      vi.mocked(adminApi.getAdminStatus).mockResolvedValueOnce(statusOk(true))
      const admin = useAdmin()
      await admin.refreshStatus()
      vi.mocked(adminApi.getAdminStatus).mockResolvedValueOnce(statusOk(false))

      await admin.refreshStatus()

      expect(admin.isAdmin.value).toBe(false)
    })

    it.each([
      ["a network failure", unreachable],
      ["an api failure", apiFailure("SESSION_INVALID", 401)],
    ])("leaves isAdmin false on %s", async (_name, failure) => {
      vi.mocked(adminApi.getAdminStatus).mockResolvedValue(failure)
      const admin = useAdmin()

      await admin.refreshStatus()

      expect(admin.isAdmin.value).toBe(false)
    })

    it("clears an earlier true when a later check fails", async () => {
      vi.mocked(adminApi.getAdminStatus).mockResolvedValueOnce(statusOk(true))
      const admin = useAdmin()
      await admin.refreshStatus()
      vi.mocked(adminApi.getAdminStatus).mockResolvedValueOnce(unreachable)

      await admin.refreshStatus()

      expect(admin.isAdmin.value).toBe(false)
    })

    it("leaves isAdmin false when the call throws", async () => {
      vi.mocked(adminApi.getAdminStatus).mockRejectedValue(new Error("boom"))
      const admin = useAdmin()

      await admin.refreshStatus()

      expect(admin.isAdmin.value).toBe(false)
    })
  })

  describe("the panel", () => {
    it("opens and closes", () => {
      const admin = useAdmin()
      expect(admin.adminViewOpen.value).toBe(false)

      admin.openAdminView()
      expect(admin.adminViewOpen.value).toBe(true)

      admin.closeAdminView()
      expect(admin.adminViewOpen.value).toBe(false)
    })
  })

  describe("find", () => {
    it("stores the view and clears the last error", async () => {
      const admin = useAdmin()
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(unreachable)
      await admin.find("first")
      expect(admin.lastError.value).not.toBeNull()
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(viewOk())

      const found = await admin.find("p@mail.com")

      expect(found).toBe(true)
      expect(adminApi.findPlayer).toHaveBeenLastCalledWith("p@mail.com")
      expect(admin.view.value).toEqual(PLAYER_VIEW)
      expect(admin.lastError.value).toBeNull()
      expect(admin.notFound.value).toBe(false)
    })

    it("clears the view and sets the not-found state on PLAYER_NOT_FOUND", async () => {
      const admin = useAdmin()
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(viewOk())
      await admin.find("p@mail.com")
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(apiFailure("PLAYER_NOT_FOUND", 404))

      const found = await admin.find("nobody@mail.com")

      expect(found).toBe(false)
      expect(admin.view.value).toBeNull()
      expect(admin.notFound.value).toBe(true)
      expect(admin.lastError.value).toBeNull()
    })

    it("clears the not-found state on the next successful find", async () => {
      const admin = useAdmin()
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(apiFailure("PLAYER_NOT_FOUND", 404))
      await admin.find("nobody@mail.com")
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(viewOk())

      await admin.find("p@mail.com")

      expect(admin.notFound.value).toBe(false)
    })

    it("keeps the earlier view and keeps the error for a failure that is not a miss", async () => {
      const admin = useAdmin()
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(viewOk())
      await admin.find("p@mail.com")
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(unreachable)

      await admin.find("p@mail.com")

      expect(admin.view.value).toEqual(PLAYER_VIEW)
      expect(admin.lastError.value).toEqual({ kind: "unreachable" })
    })

    it("sets isAdmin to false, clears the view and shows the error on any ADMIN_ONLY answer", async () => {
      const admin = useAdmin()
      vi.mocked(adminApi.getAdminStatus).mockResolvedValue(statusOk(true))
      await admin.refreshStatus()
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(viewOk())
      await admin.find("p@mail.com")
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(apiFailure("ADMIN_ONLY", 403))

      await admin.find("p@mail.com")

      expect(admin.isAdmin.value).toBe(false)
      expect(admin.view.value).toBeNull()
      expect(admin.lastError.value).toMatchObject({ kind: "api", body: { code: "ADMIN_ONLY" } })
    })

    it("sends one request at a time", async () => {
      const admin = useAdmin()
      let resolveFirst: (value: ApiResult<AdminPlayerView>) => void = () => {}
      vi.mocked(adminApi.findPlayer).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve
        })
      )
      const first = admin.find("a@mail.com")
      expect(admin.busy.value).toBe(true)

      expect(await admin.find("b@mail.com")).toBe(false)
      expect(adminApi.findPlayer).toHaveBeenCalledTimes(1)

      resolveFirst(viewOk())
      await first
      expect(admin.busy.value).toBe(false)
    })

    it("drops an answer that arrives after the account changed", async () => {
      const admin = useAdmin()
      let resolveFind: (value: ApiResult<AdminPlayerView>) => void = () => {}
      vi.mocked(adminApi.findPlayer).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFind = resolve
        })
      )
      const pending = admin.find("p@mail.com")

      resetAdmin()
      resolveFind(viewOk())
      await pending

      expect(admin.view.value).toBeNull()
      expect(admin.busy.value).toBe(false)
    })
  })

  describe("persistence", () => {
    it("never writes isAdmin or anything else to storage", async () => {
      vi.mocked(adminApi.getAdminStatus).mockResolvedValue(statusOk(true))
      vi.mocked(adminApi.findPlayer).mockResolvedValue(viewOk())
      const admin = useAdmin()

      await admin.refreshStatus()
      admin.openAdminView()
      await admin.find("p@mail.com")
      resetAdmin()

      for (const spy of Object.values(persistence)) expect(spy).not.toHaveBeenCalled()
    })
  })

  describe("resetAdmin (the signed-in account changed or signed out)", () => {
    it("resets every ref: no entry, no view, no error, panel closed", async () => {
      vi.mocked(adminApi.getAdminStatus).mockResolvedValue(statusOk(true))
      vi.mocked(adminApi.findPlayer).mockResolvedValue(viewOk())
      const admin = useAdmin()
      await admin.refreshStatus()
      admin.openAdminView()
      await admin.find("p@mail.com")
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(unreachable)
      await admin.find("p@mail.com")

      resetAdmin()

      expect(admin.isAdmin.value).toBe(false)
      expect(admin.adminViewOpen.value).toBe(false)
      expect(admin.view.value).toBeNull()
      expect(admin.notFound.value).toBe(false)
      expect(admin.lastError.value).toBeNull()
      expect(admin.busy.value).toBe(false)
    })

    it("does not ask the server by default", () => {
      resetAdmin()
      expect(adminApi.getAdminStatus).not.toHaveBeenCalled()
    })

    it("checks the status again for the new account when asked to", async () => {
      vi.mocked(adminApi.getAdminStatus).mockResolvedValue(statusOk(false))
      const admin = useAdmin()

      resetAdmin({ refresh: true })
      await vi.waitFor(() => expect(adminApi.getAdminStatus).toHaveBeenCalledTimes(1))

      expect(admin.isAdmin.value).toBe(false)
    })

    it("drops a status answer of the old account that arrives after the reset", async () => {
      let resolveStatus: (value: ApiResult<AdminStatusResponse>) => void = () => {}
      vi.mocked(adminApi.getAdminStatus).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveStatus = resolve
        })
      )
      const admin = useAdmin()
      const pending = admin.refreshStatus()

      resetAdmin()
      resolveStatus(statusOk(true))
      await pending

      expect(admin.isAdmin.value).toBe(false)
    })
  })

  describe("the change draft", () => {
    const requestId = (number: number) =>
      `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`

    const withPlayer = async () => {
      const admin = useAdmin()
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(viewOk())
      await admin.find("p@mail.com")
      return admin
    }

    const draftGold = (admin: ReturnType<typeof useAdmin>, amount = "500") => {
      admin.setCurrencyAmount("gold", amount)
      admin.setNote("Refund")
    }

    it("starts with a request id from src/api/uuid and no parts", () => {
      const admin = useAdmin()

      expect(admin.draft.requestId).toBe(requestId(1))
      expect(admin.request.value).toBeNull()
      expect(admin.canReview.value).toBe(false)
    })

    it("builds the request from the filled rows and the trimmed reason", async () => {
      const admin = await withPlayer()
      admin.setCurrencyAmount("gold", "500")
      admin.setCurrencyDirection("purity_stone", "remove")
      admin.setCurrencyAmount("purity_stone", "2")
      admin.setNote("  Refund  ")

      expect(admin.request.value).toEqual({
        requestId: requestId(1),
        note: "Refund",
        currencies: [
          { currency: "gold", direction: "grant", amount: 500 },
          { currency: "purity_stone", direction: "remove", amount: 2 },
        ],
      })
      expect(admin.canReview.value).toBe(true)
    })

    it.each(["0", "1.5", "-3", "1e3", "abc", "1000001"])(
      "marks the amount %s invalid and keeps review off",
      async (text) => {
        const admin = await withPlayer()
        draftGold(admin, text)

        expect(admin.invalidCurrencies.value).toContain("gold")
        expect(admin.canReview.value).toBe(false)
      }
    )

    it("does not mark an empty row and does not count it as a part", async () => {
      const admin = await withPlayer()
      admin.setNote("Refund")
      admin.setCurrencyAmount("gold", "  ")

      expect(admin.invalidCurrencies.value).toEqual([])
      expect(admin.canReview.value).toBe(false)
    })

    it("needs a reason of 1 to 500 characters after trimming", async () => {
      const admin = await withPlayer()
      admin.setCurrencyAmount("gold", "5")

      admin.setNote("   ")
      expect(admin.canReview.value).toBe(false)
      admin.setNote("n".repeat(500))
      expect(admin.canReview.value).toBe(true)
      admin.setNote("n".repeat(501))
      expect(admin.canReview.value).toBe(false)
    })

    it("applies: sends the request to the viewed account and replaces the view", async () => {
      const admin = await withPlayer()
      draftGold(admin)
      const after = { ...PLAYER_VIEW, gold: 510, version: 4 }
      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(viewOk(after))

      const ok = await admin.applyChange(null)

      expect(ok).toBe(true)
      expect(adminApi.applyAdminChange).toHaveBeenCalledWith(PLAYER_VIEW.account.id, {
        requestId: requestId(1),
        note: "Refund",
        currencies: [{ currency: "gold", direction: "grant", amount: 500 }],
      })
      expect(admin.view.value).toEqual(after)
      expect(admin.notice.value).toBe("Change applied.")
      expect(admin.lastError.value).toBeNull()
      expect(admin.locked.value).toBe(false)
      // The draft is cleared and the next draft gets a new id.
      expect(admin.request.value).toBeNull()
      expect(admin.draft.requestId).toBe(requestId(2))
      expect(admin.draft.note).toBe("")
      expect(admin.draft.currencies.gold.amount).toBe("")
    })

    it("sends nothing without a valid draft or a viewed player", async () => {
      const admin = useAdmin()
      expect(await admin.applyChange(null)).toBe(false)
      const withView = await withPlayer()
      expect(await withView.applyChange(null)).toBe(false)
      expect(adminApi.applyAdminChange).not.toHaveBeenCalled()
    })

    it("sends one request at a time", async () => {
      const admin = await withPlayer()
      draftGold(admin)
      let resolveFirst: (value: ApiResult<AdminPlayerView>) => void = () => {}
      vi.mocked(adminApi.applyAdminChange).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve
        })
      )
      const first = admin.applyChange(null)
      expect(admin.busy.value).toBe(true)

      expect(await admin.applyChange(null)).toBe(false)
      expect(adminApi.applyAdminChange).toHaveBeenCalledTimes(1)

      resolveFirst(viewOk())
      await first
      expect(admin.busy.value).toBe(false)
    })

    describe("an answer that may have been lost", () => {
      const lost: [string, ApiResult<never>][] = [
        ["a timeout", { ok: false, error: { kind: "timeout" } }],
        ["offline", { ok: false, error: { kind: "offline" } }],
        ["an unreachable server", unreachable],
        ["a 503", apiFailure("INTERNAL", 503)],
        ["a 500 INTERNAL", apiFailure("INTERNAL", 500)],
      ]

      it.each(lost)(
        "after %s keeps the id, locks the draft and retries the identical request",
        async (_name, failure) => {
          const admin = await withPlayer()
          draftGold(admin)
          vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(failure)

          const ok = await admin.applyChange(null)

          expect(ok).toBe(false)
          expect(admin.locked.value).toBe(true)
          expect(admin.view.value).toEqual(PLAYER_VIEW)
          // No field can change while the draft is locked.
          admin.setCurrencyAmount("gold", "999")
          admin.setCurrencyDirection("gold", "remove")
          admin.setCurrencyAmount("diamonds", "3")
          admin.setNote("Something else")
          expect(admin.draft.currencies.gold).toEqual({ direction: "grant", amount: "500" })
          expect(admin.draft.currencies.diamonds.amount).toBe("")
          expect(admin.draft.note).toBe("Refund")

          vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(
            viewOk({ ...PLAYER_VIEW, gold: 510 })
          )
          const again = await admin.applyChange(null)

          expect(again).toBe(true)
          expect(adminApi.applyAdminChange).toHaveBeenCalledTimes(2)
          const [firstCall, secondCall] = vi.mocked(adminApi.applyAdminChange).mock.calls
          expect(secondCall).toEqual(firstCall)
          expect(secondCall[1].requestId).toBe(requestId(1))
          expect(admin.locked.value).toBe(false)
          expect(admin.draft.requestId).toBe(requestId(2))
        }
      )

      it("keeps the view and does not start a find while locked", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(unreachable)
        await admin.applyChange(null)

        const found = await admin.find("other@mail.com")

        expect(found).toBe(false)
        expect(adminApi.findPlayer).toHaveBeenCalledTimes(1)
      })

      it("Discard drops the draft and the view and unlocks, with a new id", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(unreachable)
        await admin.applyChange(null)

        admin.discardDraft()

        expect(admin.locked.value).toBe(false)
        expect(admin.view.value).toBeNull()
        expect(admin.request.value).toBeNull()
        expect(admin.draft.requestId).toBe(requestId(2))
        expect(admin.draft.note).toBe("")
        expect(admin.lastError.value).toBeNull()
      })
    })

    describe("a refusal (4xx)", () => {
      it("keeps the draft editable, starts a new id and keeps the error", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce({
          ok: false,
          error: {
            kind: "api",
            status: 409,
            body: {
              code: "BALANCE_TOO_LOW",
              message: "raw",
              details: { currency: "gold", owned: 5, requested: 500 },
            },
          },
        })

        const ok = await admin.applyChange(null)

        expect(ok).toBe(false)
        expect(admin.locked.value).toBe(false)
        expect(admin.lastError.value).toMatchObject({
          kind: "api",
          body: {
            code: "BALANCE_TOO_LOW",
            details: { currency: "gold", owned: 5, requested: 500 },
          },
        })
        expect(admin.draft.currencies.gold.amount).toBe("500")
        expect(admin.draft.requestId).toBe(requestId(2))
        // The next attempt carries the new id.
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(viewOk())
        await admin.applyChange(null)
        expect(vi.mocked(adminApi.applyAdminChange).mock.calls[1][1].requestId).toBe(requestId(2))
      })

      it("clears the error when the draft is edited", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(apiFailure("BALANCE_TOO_LOW"))
        await admin.applyChange(null)
        expect(admin.lastError.value).not.toBeNull()

        admin.setCurrencyAmount("gold", "5")

        expect(admin.lastError.value).toBeNull()
      })

      it("PLAYER_NOT_FOUND clears the view and sets the not-found state", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(
          apiFailure("PLAYER_NOT_FOUND", 404)
        )

        await admin.applyChange(null)

        expect(admin.view.value).toBeNull()
        expect(admin.notFound.value).toBe(true)
      })

      it("ADMIN_ONLY ends the admin's rights on the screen", async () => {
        vi.mocked(adminApi.getAdminStatus).mockResolvedValue(statusOk(true))
        const admin = await withPlayer()
        await admin.refreshStatus()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(apiFailure("ADMIN_ONLY", 403))

        await admin.applyChange(null)

        expect(admin.isAdmin.value).toBe(false)
        expect(admin.view.value).toBeNull()
        expect(admin.lastError.value).toMatchObject({ body: { code: "ADMIN_ONLY" } })
      })
    })

    describe("the admin's own account", () => {
      it("reloads the admin's own player state through the existing state path", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(viewOk())

        await admin.applyChange(PLAYER_VIEW.account.id)

        expect(gameState.refresh).toHaveBeenCalledTimes(1)
        expect(gameState.refresh).toHaveBeenCalledWith({ background: true })
      })

      it("does not reload for another account", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(viewOk())

        await admin.applyChange("22222222-2222-4222-8222-222222222222")

        expect(gameState.refresh).not.toHaveBeenCalled()
      })

      it("does not reload after a refusal", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(apiFailure("BALANCE_TOO_LOW"))

        await admin.applyChange(PLAYER_VIEW.account.id)

        expect(gameState.refresh).not.toHaveBeenCalled()
      })
    })

    describe("a new account", () => {
      it("resetAdmin clears the draft, the lock and the notice", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(unreachable)
        await admin.applyChange(null)
        expect(admin.locked.value).toBe(true)

        resetAdmin()

        expect(admin.locked.value).toBe(false)
        expect(admin.notice.value).toBeNull()
        expect(admin.draft.note).toBe("")
        expect(admin.draft.currencies.gold.amount).toBe("")
        expect(admin.request.value).toBeNull()
      })

      it("drops an apply answer that arrives after the account changed", async () => {
        const admin = await withPlayer()
        draftGold(admin)
        let resolveApply: (value: ApiResult<AdminPlayerView>) => void = () => {}
        vi.mocked(adminApi.applyAdminChange).mockReturnValueOnce(
          new Promise((resolve) => {
            resolveApply = resolve
          })
        )
        const pending = admin.applyChange(PLAYER_VIEW.account.id)

        resetAdmin()
        resolveApply(viewOk())
        await pending

        expect(admin.view.value).toBeNull()
        expect(admin.notice.value).toBeNull()
        expect(gameState.refresh).not.toHaveBeenCalled()
      })
    })

    it("starts a fresh draft when a different player is found", async () => {
      const admin = await withPlayer()
      draftGold(admin)
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(
        viewOk({
          ...PLAYER_VIEW,
          account: { ...PLAYER_VIEW.account, id: "33333333-3333-4333-8333-333333333333" },
        })
      )

      await admin.find("someone-else@mail.com")

      expect(admin.draft.note).toBe("")
      expect(admin.draft.currencies.gold.amount).toBe("")
      expect(admin.draft.requestId).not.toBe(requestId(1))
    })
  })

  describe("item grants and removals in the draft", () => {
    const itemOf = (id: string): AdminItemDto => ({
      id: toItemId(id),
      baseId: "dex_sword",
      slot: "weapon",
      rarity: "epic",
      level: 3,
      baseStats: { atk: 20 },
      investedDiamonds: 0,
      weaponType: "sword",
      equippedHeroId: null,
      source: "gear_drop",
    })
    const viewWithItems = (ids: string[]): AdminPlayerView => ({
      ...PLAYER_VIEW,
      items: ids.map(itemOf),
    })
    const withItems = async (ids: string[] = ["item-a", "item-b"]) => {
      const admin = useAdmin()
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(viewOk(viewWithItems(ids)))
      await admin.find("p@mail.com")
      return admin
    }
    const line = (overrides: Partial<AdminItemGrant> = {}): AdminItemGrant => ({
      baseId: "dex_sword",
      rarity: "rare",
      level: 7,
      copies: 1,
      ...overrides,
    })

    it("adds a grant line and sends it as grantItems, with no currencies", async () => {
      const admin = await withItems()
      expect(admin.addGrant(line())).toBe(true)
      admin.setNote("Gift")

      expect(admin.draft.grants).toEqual([line()])
      expect(admin.request.value).toEqual({
        requestId: admin.draft.requestId,
        note: "Gift",
        grantItems: [line()],
      })
      expect(admin.canReview.value).toBe(true)
    })

    it("stores a copy of the line, so the form's own object can change", async () => {
      const admin = await withItems()
      const source = line()
      admin.addGrant(source)
      source.level = 15

      expect(admin.draft.grants[0].level).toBe(7)
    })

    it("removes a grant line by its index", async () => {
      const admin = await withItems()
      admin.addGrant(line({ level: 1 }))
      admin.addGrant(line({ level: 2 }))
      admin.addGrant(line({ level: 3 }))

      admin.removeGrant(1)

      expect(admin.draft.grants.map((grant) => grant.level)).toEqual([1, 3])
      admin.removeGrant(9)
      expect(admin.draft.grants).toHaveLength(2)
    })

    it("takes at most ADMIN_MAX_GRANT_LINES lines", async () => {
      const admin = await withItems()
      for (let count = 0; count < ADMIN_MAX_GRANT_LINES; count++) {
        expect(admin.addGrant(line({ level: count }))).toBe(true)
      }

      expect(admin.addGrant(line())).toBe(false)
      expect(admin.draft.grants).toHaveLength(ADMIN_MAX_GRANT_LINES)
    })

    it("toggles an item of the viewed player for removal and sends removeItemIds", async () => {
      const admin = await withItems()

      admin.toggleRemoval("item-a")
      admin.toggleRemoval("item-b")
      admin.toggleRemoval("item-a")
      admin.setNote("Cleanup")

      expect(admin.draft.removeItemIds).toEqual(["item-b"])
      expect(admin.request.value).toEqual({
        requestId: admin.draft.requestId,
        note: "Cleanup",
        removeItemIds: ["item-b"],
      })
    })

    it("ignores an item the viewed player does not have", async () => {
      const admin = await withItems()

      admin.toggleRemoval("somebody-elses-item")

      expect(admin.draft.removeItemIds).toEqual([])
    })

    it("marks at most ADMIN_MAX_REMOVALS items", async () => {
      const ids = Array.from({ length: ADMIN_MAX_REMOVALS + 1 }, (_value, index) => `item-${index}`)
      const admin = await withItems(ids)
      for (const id of ids) admin.toggleRemoval(id)

      expect(admin.draft.removeItemIds).toHaveLength(ADMIN_MAX_REMOVALS)
      expect(admin.draft.removeItemIds).not.toContain(ids[ADMIN_MAX_REMOVALS])
    })

    it("sends currencies, grants and removals together, exactly as drafted", async () => {
      const admin = await withItems()
      admin.setCurrencyAmount("gold", "500")
      admin.addGrant(line({ copies: 2 }))
      admin.toggleRemoval("item-a")
      admin.setNote("Mixed")
      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(viewOk())

      expect(await admin.applyChange(null)).toBe(true)

      expect(adminApi.applyAdminChange).toHaveBeenCalledWith(PLAYER_VIEW.account.id, {
        requestId: requestIdOf(1),
        note: "Mixed",
        currencies: [{ currency: "gold", direction: "grant", amount: 500 }],
        grantItems: [line({ copies: 2 })],
        removeItemIds: ["item-a"],
      })
    })

    it("clears the lines and the removals after a success, and keeps them after a refusal", async () => {
      const admin = await withItems()
      admin.addGrant(line())
      admin.toggleRemoval("item-a")
      admin.setNote("Mixed")
      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(apiFailure("ITEM_NOT_FOUND"))

      expect(await admin.applyChange(null)).toBe(false)
      expect(admin.draft.grants).toHaveLength(1)
      expect(admin.draft.removeItemIds).toEqual(["item-a"])

      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(viewOk())
      expect(await admin.applyChange(null)).toBe(true)
      expect(admin.draft.grants).toEqual([])
      expect(admin.draft.removeItemIds).toEqual([])
    })

    it("drops a marked item that is gone after the same player is found again", async () => {
      const admin = await withItems(["item-a", "item-b"])
      admin.toggleRemoval("item-a")
      admin.toggleRemoval("item-b")
      admin.addGrant(line())

      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(viewOk(viewWithItems(["item-b"])))
      await admin.find("p@mail.com")

      expect(admin.draft.removeItemIds).toEqual(["item-b"])
      expect(admin.draft.grants).toHaveLength(1)
    })

    it("starts a fresh draft without lines when a different player is found", async () => {
      const admin = await withItems()
      admin.addGrant(line())
      admin.toggleRemoval("item-a")
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(
        viewOk({
          ...viewWithItems(["item-a"]),
          account: { ...PLAYER_VIEW.account, id: "33333333-3333-4333-8333-333333333333" },
        })
      )

      await admin.find("someone-else@mail.com")

      expect(admin.draft.grants).toEqual([])
      expect(admin.draft.removeItemIds).toEqual([])
    })

    it("locks lines and removals after a lost answer", async () => {
      const admin = await withItems()
      admin.addGrant(line())
      admin.toggleRemoval("item-a")
      admin.setNote("Mixed")
      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce({
        ok: false,
        error: { kind: "timeout" },
      })
      await admin.applyChange(null)
      expect(admin.locked.value).toBe(true)

      expect(admin.addGrant(line({ level: 1 }))).toBe(false)
      admin.removeGrant(0)
      admin.toggleRemoval("item-b")

      expect(admin.draft.grants).toEqual([line()])
      expect(admin.draft.removeItemIds).toEqual(["item-a"])
    })

    it("changes nothing in the draft while a change is being sent (a retried id never carries another body)", async () => {
      const admin = await withItems()
      admin.setCurrencyAmount("gold", "500")
      admin.addGrant(line())
      admin.toggleRemoval("item-a")
      admin.setNote("Mixed")
      let resolveApply: (value: ApiResult<AdminPlayerView>) => void = () => {}
      vi.mocked(adminApi.applyAdminChange).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveApply = resolve
        })
      )
      const pending = admin.applyChange(null)
      expect(admin.busy.value).toBe(true)

      admin.setCurrencyAmount("gold", "999")
      admin.setCurrencyDirection("gold", "remove")
      admin.setNote("Other reason")
      expect(admin.addGrant(line({ level: 1 }))).toBe(false)
      admin.removeGrant(0)
      admin.toggleRemoval("item-b")

      expect(admin.draft.currencies.gold).toEqual({ direction: "grant", amount: "500" })
      expect(admin.draft.note).toBe("Mixed")
      expect(admin.draft.grants).toEqual([line()])
      expect(admin.draft.removeItemIds).toEqual(["item-a"])

      // The answer is lost: the retry carries the body that was sent first.
      resolveApply({ ok: false, error: { kind: "timeout" } })
      await pending
      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(viewOk())
      await admin.applyChange(null)
      const [firstCall, secondCall] = vi.mocked(adminApi.applyAdminChange).mock.calls
      expect(secondCall).toEqual(firstCall)
    })
  })
  describe("history", () => {
    const withPlayer = async () => {
      vi.mocked(adminApi.findPlayer).mockResolvedValue(viewOk())
      const admin = useAdmin()
      await admin.find("p@mail.com")
      await vi.waitFor(() => expect(admin.historyLoading.value).toBe(false))
      return admin
    }

    it("loads the first page of the viewed player after a find", async () => {
      vi.mocked(adminApi.getAdminHistory).mockResolvedValue(
        historyOk([changeDto(2), changeDto(1)], 77)
      )
      const admin = await withPlayer()

      expect(adminApi.getAdminHistory).toHaveBeenCalledTimes(1)
      expect(adminApi.getAdminHistory).toHaveBeenCalledWith(PLAYER_VIEW.account.id)
      expect(admin.history.value.map((change) => change.requestId)).toEqual([
        changeDto(2).requestId,
        changeDto(1).requestId,
      ])
      expect(admin.historyNextBefore.value).toBe(77)
      expect(admin.historyError.value).toBeNull()
    })

    it("loads the first page again after each successful change", async () => {
      const admin = await withPlayer()
      vi.mocked(adminApi.getAdminHistory).mockClear()
      vi.mocked(adminApi.getAdminHistory).mockResolvedValue(historyOk([changeDto(5)]))
      admin.setCurrencyAmount("gold", "500")
      admin.setNote("Refund")
      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(viewOk())

      expect(await admin.applyChange(null)).toBe(true)
      await vi.waitFor(() => expect(admin.history.value).toHaveLength(1))

      expect(adminApi.getAdminHistory).toHaveBeenCalledTimes(1)
      expect(adminApi.getAdminHistory).toHaveBeenCalledWith(PLAYER_VIEW.account.id)
    })

    it("does not reload it after a refused change", async () => {
      const admin = await withPlayer()
      vi.mocked(adminApi.getAdminHistory).mockClear()
      admin.setCurrencyAmount("gold", "500")
      admin.setNote("Refund")
      vi.mocked(adminApi.applyAdminChange).mockResolvedValueOnce(apiFailure("BALANCE_TOO_LOW"))

      await admin.applyChange(null)

      expect(adminApi.getAdminHistory).not.toHaveBeenCalled()
    })

    it("loadOlderHistory appends the next page and stops when nextBefore is null", async () => {
      vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(historyOk([changeDto(3)], 30))
      const admin = await withPlayer()
      vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(
        historyOk([changeDto(2), changeDto(1)], null)
      )

      await admin.loadOlderHistory()

      expect(adminApi.getAdminHistory).toHaveBeenLastCalledWith(PLAYER_VIEW.account.id, 30)
      expect(admin.history.value.map((change) => change.note)).toEqual([
        "Change 3",
        "Change 2",
        "Change 1",
      ])
      expect(admin.historyNextBefore.value).toBeNull()

      vi.mocked(adminApi.getAdminHistory).mockClear()
      await admin.loadOlderHistory()
      expect(adminApi.getAdminHistory).not.toHaveBeenCalled()
    })

    it("does not list a change twice when the pages overlap", async () => {
      vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(historyOk([changeDto(3)], 30))
      const admin = await withPlayer()
      vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(
        historyOk([changeDto(3), changeDto(2)], null)
      )

      await admin.loadOlderHistory()

      expect(admin.history.value.map((change) => change.note)).toEqual(["Change 3", "Change 2"])
    })

    it("keeps the loaded entries and shows an error when an older page fails", async () => {
      vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(historyOk([changeDto(3)], 30))
      const admin = await withPlayer()
      vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(unreachable)

      await admin.loadOlderHistory()

      expect(admin.history.value).toHaveLength(1)
      expect(admin.historyNextBefore.value).toBe(30)
      expect(admin.historyError.value).toEqual({ kind: "unreachable" })
    })

    it("shows an error and no entries when the first page fails", async () => {
      vi.mocked(adminApi.getAdminHistory).mockResolvedValue(unreachable)
      const admin = await withPlayer()

      expect(admin.history.value).toEqual([])
      expect(admin.historyError.value).toEqual({ kind: "unreachable" })
    })

    it("ADMIN_ONLY on the history ends the admin's rights on the screen", async () => {
      vi.mocked(adminApi.getAdminStatus).mockResolvedValue(statusOk(true))
      await useAdmin().refreshStatus()
      vi.mocked(adminApi.getAdminHistory).mockResolvedValue(apiFailure("ADMIN_ONLY", 403))
      const admin = await withPlayer()

      expect(admin.isAdmin.value).toBe(false)
      expect(admin.view.value).toBeNull()
      expect(admin.history.value).toEqual([])
    })

    it("clears the history when another player is found, not found or the draft is discarded", async () => {
      vi.mocked(adminApi.getAdminHistory).mockResolvedValue(historyOk([changeDto(1)], 9))
      const admin = await withPlayer()
      expect(admin.history.value).toHaveLength(1)

      vi.mocked(adminApi.getAdminHistory).mockResolvedValue(historyOk([]))
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(
        viewOk({
          ...PLAYER_VIEW,
          account: { ...PLAYER_VIEW.account, id: "33333333-3333-4333-8333-333333333333" },
        })
      )
      await admin.find("other")
      await vi.waitFor(() => expect(admin.history.value).toEqual([]))
      expect(admin.historyNextBefore.value).toBeNull()

      vi.mocked(adminApi.getAdminHistory).mockResolvedValue(historyOk([changeDto(1)], 9))
      await admin.loadHistory()
      expect(admin.history.value).toHaveLength(1)
      vi.mocked(adminApi.findPlayer).mockResolvedValueOnce(apiFailure("PLAYER_NOT_FOUND", 404))
      await admin.find("nobody")
      expect(admin.history.value).toEqual([])

      vi.mocked(adminApi.findPlayer).mockResolvedValue(viewOk())
      await admin.find("p@mail.com")
      vi.mocked(adminApi.getAdminHistory).mockResolvedValue(historyOk([changeDto(1)], 9))
      await admin.loadHistory()
      expect(admin.history.value).toHaveLength(1)
      expect(admin.historyNextBefore.value).toBe(9)
      admin.discardDraft()
      expect(admin.history.value).toEqual([])
      expect(admin.historyNextBefore.value).toBeNull()
    })

    it("drops an older first-page answer when a newer load has started", async () => {
      let resolveFirst: (value: ApiResult<AdminHistoryResponse>) => void = () => {}
      vi.mocked(adminApi.getAdminHistory).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve
        })
      )
      vi.mocked(adminApi.findPlayer).mockResolvedValue(viewOk())
      const admin = useAdmin()
      await admin.find("p@mail.com")

      vi.mocked(adminApi.getAdminHistory).mockResolvedValueOnce(historyOk([changeDto(2)]))
      await admin.loadHistory()
      resolveFirst(historyOk([changeDto(1)]))
      await vi.waitFor(() => expect(admin.historyLoading.value).toBe(false))

      expect(admin.history.value.map((change) => change.note)).toEqual(["Change 2"])
    })

    it("resetAdmin clears it and drops a page that arrives after the reset", async () => {
      let resolvePage: (value: ApiResult<AdminHistoryResponse>) => void = () => {}
      vi.mocked(adminApi.getAdminHistory).mockReturnValueOnce(
        new Promise((resolve) => {
          resolvePage = resolve
        })
      )
      vi.mocked(adminApi.findPlayer).mockResolvedValue(viewOk())
      const admin = useAdmin()
      await admin.find("p@mail.com")

      resetAdmin()
      resolvePage(historyOk([changeDto(1)], 5))
      await Promise.resolve()
      await Promise.resolve()

      expect(admin.history.value).toEqual([])
      expect(admin.historyNextBefore.value).toBeNull()
      expect(admin.historyError.value).toBeNull()
      expect(admin.historyLoading.value).toBe(false)
    })

    it("loads nothing without a viewed player", async () => {
      const admin = useAdmin()

      await admin.loadHistory()
      await admin.loadOlderHistory()

      expect(adminApi.getAdminHistory).not.toHaveBeenCalled()
    })
  })
})
