import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from "vitest"
import type { ApiResult } from "@/api/client"
import { messageFor } from "@/data/authMessages"
import type {
  AccountDto,
  AccountResponse,
  PlayerStateDto,
  TokenPairResponse,
  UpgradeResponse,
} from "@/types/api"
import { toStageId } from "@/types/ids"
import type * as AdminApiModule from "@/api/admin"
import type { useAdmin as UseAdmin } from "@/composables/useAdmin"
import type { AdminPlayerView } from "@/types/admin"
import type { TokenSetV1 } from "@/types/auth"
import { buildPlayerStateDto } from "../../helpers/playerStateFixture"

vi.mock("@/api/http", () => ({ configureApi: vi.fn() }))
vi.mock("@/api/player", () => ({ getPlayerState: vi.fn(), sendAction: vi.fn() }))
// Feature 024 T007: the admin panel's state is reset with the game state.
vi.mock("@/api/admin", () => ({
  getAdminStatus: vi.fn(),
  findPlayer: vi.fn(),
  getAdminHistory: vi.fn(async () => ({ ok: true, data: { changes: [], nextBefore: null } })),
}))
// T040: leaving an account mid-run abandons its run first (useRunSync's own spec covers how).
const abandonForAccountSwitchMock = vi.hoisted(() => vi.fn())
// T045: a session that ends during a run pauses it, and signing back in resumes or drops it.
const pauseRunForEndedSessionMock = vi.hoisted(() => vi.fn())
const endedSessionRunAccountIdMock = vi.hoisted(() => vi.fn())
const resumeRunAfterSignInMock = vi.hoisted(() => vi.fn())
vi.mock("@/composables/useRunSync", () => ({
  abandonForAccountSwitch: abandonForAccountSwitchMock,
  pauseRunForEndedSession: pauseRunForEndedSessionMock,
  endedSessionRunAccountId: endedSessionRunAccountIdMock,
  resumeRunAfterSignIn: resumeRunAfterSignInMock,
}))
vi.mock("@/api/auth", () => ({
  createGuest: vi.fn(),
  register: vi.fn(),
  login: vi.fn(),
  refresh: vi.fn(),
  upgrade: vi.fn(),
  fetchMe: vi.fn(),
  logout: vi.fn(),
  resendVerification: vi.fn(),
  requestPasswordReset: vi.fn(),
  deleteAccount: vi.fn(),
}))

const guestAccount: AccountDto = {
  id: "account-1",
  kind: "guest",
  email: null,
  emailVerified: false,
  createdAt: "2026-10-13T10:00:00.000Z",
  hasProgress: false,
}
const emailAccount: AccountDto = {
  ...guestAccount,
  kind: "email",
  email: "player@mail.com",
}

const tokenSet = (overrides: Partial<TokenSetV1> = {}): TokenSetV1 => ({
  version: 1,
  accessToken: "access-1",
  accessTokenExpiresAt: "2026-10-13T10:10:00.000Z",
  refreshToken: "refresh-1",
  accountId: "guest-1",
  ...overrides,
})

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const unreachable = { ok: false as const, error: { kind: "unreachable" as const } }
const okVoid = { ok: true as const, data: undefined }

const loadModules = async () => {
  vi.resetModules()
  const authApi = await import("@/api/auth")
  const http = await import("@/api/http")
  const persistence = await import("@/composables/usePersistence")
  const playerApi = await import("@/api/player")
  const gameStateModule = await import("@/composables/useGameState")
  const { Preferences } = await import("@capacitor/preferences")
  const { installAuth: installAuthRaw, useAuth } = await import("@/composables/useAuth")
  // Every install is disposed when its test ends, so a failing assertion cannot leak the
  // `online` listener into later tests. Disposing twice is harmless.
  const installAuth = (): (() => void) => {
    const dispose = installAuthRaw()
    onTestFinished(dispose)
    return dispose
  }
  pauseRunForEndedSessionMock.mockReset()
  pauseRunForEndedSessionMock.mockReturnValue(false)
  endedSessionRunAccountIdMock.mockReset()
  endedSessionRunAccountIdMock.mockReturnValue(null)
  resumeRunAfterSignInMock.mockReset()
  // Feature 007 FR-019: a device with no account creates a guest by itself. Most specs are about
  // something else, so by default that creation fails with a network error.
  vi.mocked(authApi.createGuest).mockResolvedValue(unreachable)
  vi.mocked(authApi.fetchMe).mockResolvedValue(unreachable)
  vi.mocked(playerApi.getPlayerState).mockResolvedValue(unreachable)
  vi.mocked(authApi.logout).mockResolvedValue(okVoid)
  vi.mocked(authApi.deleteAccount).mockResolvedValue(okVoid)
  return {
    authApi,
    configureApi: vi.mocked(http.configureApi),
    getPlayerState: vi.mocked(playerApi.getPlayerState),
    gameState: gameStateModule,
    persistence,
    Preferences,
    installAuth,
    useAuth,
    tokenStore: persistence.createPreferencesTokenStore(),
  }
}

type Modules = Awaited<ReturnType<typeof loadModules>>

type MeResult = ApiResult<AccountResponse>
const deferredMe = () => {
  let resolve: (value: MeResult) => void = () => {}
  const promise = new Promise<MeResult>((resolver) => {
    resolve = resolver
  })
  return { promise, resolve }
}

const setOnline = (online: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(online)

describe("useAuth core", () => {
  let modules: Modules

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const seed = async (options: { account?: AccountDto | null; tokens?: TokenSetV1 | null }) => {
    if (options.account !== undefined) {
      await modules.persistence.updateAuthRecord({ account: options.account })
    }
    if (options.tokens) await modules.tokenStore.save(options.tokens)
  }

  describe("install", () => {
    it("is not ready before loading and ready with status none on empty storage", async () => {
      const auth = modules.useAuth()
      expect(auth.ready.value).toBe(false)
      const dispose = modules.installAuth()
      await flush()
      expect(auth.ready.value).toBe(true)
      expect(auth.status.value).toBe("none")
      dispose()
    })

    it("calls configureApi once with a TokenStore and an onSessionEnded callback", async () => {
      const dispose = modules.installAuth()
      await flush()
      expect(modules.configureApi).toHaveBeenCalledTimes(1)
      const config = modules.configureApi.mock.calls[0][0]
      expect(typeof config.tokenStore.load).toBe("function")
      expect(typeof config.onSessionEnded).toBe("function")
      dispose()
    })

    // T071: X-Device-Key goes out on /player, /runs and /dev requests, so the provider must hand
    // out the install's stored key as soon as auth is ready.
    it("gives configureApi a deviceKeyProvider that returns the stored device key", async () => {
      const stored = await modules.persistence.loadOrCreateDeviceRecord()
      const dispose = modules.installAuth()
      await flush()
      const config = modules.configureApi.mock.calls[0][0]
      expect(config.deviceKeyProvider?.()).toBe(stored.deviceKey)
      dispose()
    })

    it("has the device key before auth is ready, creating it on the first launch", async () => {
      const auth = modules.useAuth()
      const dispose = modules.installAuth()
      const config = modules.configureApi.mock.calls[0][0]
      // Nothing is loaded yet: the provider has no key and sends no header.
      expect(config.deviceKeyProvider?.()).toBeNull()
      await vi.waitFor(() => expect(auth.ready.value).toBe(true))
      const key = config.deviceKeyProvider?.()
      expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
      expect(key).toBe((await modules.persistence.loadOrCreateDeviceRecord()).deviceKey)
      dispose()
    })

    it("returns the same key after a reload", async () => {
      const firstDispose = modules.installAuth()
      await flush()
      const firstKey = modules.configureApi.mock.calls[0][0].deviceKeyProvider?.()
      firstDispose()

      modules = await loadModules()
      const secondDispose = modules.installAuth()
      await flush()
      const secondKey = modules.configureApi.mock.calls[0][0].deviceKeyProvider?.()

      expect(firstKey).toBeTruthy()
      expect(secondKey).toBe(firstKey)
      secondDispose()
    })

    it("reports available false and makes no calls when no base URL is configured", async () => {
      vi.stubEnv("VITE_API_BASE_URL", "")
      modules = await loadModules()
      await seed({ account: guestAccount, tokens: tokenSet() })
      await modules.tokenStore.addPendingRevocation("r1")
      const dispose = modules.installAuth()
      await flush()
      expect(modules.useAuth().available.value).toBe(false)
      expect(modules.authApi.fetchMe).not.toHaveBeenCalled()
      expect(modules.authApi.logout).not.toHaveBeenCalled()
      dispose()
    })
  })

  describe("unreadable storage", () => {
    it("still becomes ready when storage throws", async () => {
      // The Preferences mock is shared across the file, so restore its implementation afterwards.
      const getMock = vi.mocked(modules.Preferences.get)
      const original = getMock.getMockImplementation()
      getMock.mockRejectedValue(new Error("native"))
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("blocked")
      })
      try {
        const dispose = modules.installAuth()
        await flush()
        expect(modules.useAuth().ready.value).toBe(true)
        expect(modules.useAuth().status.value).toBe("none")
        dispose()
      } finally {
        if (original) getMock.mockImplementation(original)
      }
    })
  })

  // Batch 6 review: with unreadable storage the device key can't be stored, so the provider falls
  // back to a key that lasts for the page load, and a remount in the same load keeps it.
  describe("device key with unreadable storage", () => {
    it("still gives a UUID key, becomes ready, and keeps the key when auth is installed again", async () => {
      const getMock = vi.mocked(modules.Preferences.get)
      const setMock = vi.mocked(modules.Preferences.set)
      const originalGet = getMock.getMockImplementation()
      const originalSet = setMock.getMockImplementation()
      getMock.mockRejectedValue(new Error("native"))
      setMock.mockRejectedValue(new Error("native"))
      // Preferences falls back to localStorage, so it must fail too or the fallback key is never reached.
      const getItemSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("blocked")
      })
      const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("blocked")
      })
      try {
        const auth = modules.useAuth()
        const firstDispose = modules.installAuth()
        await flush()
        expect(auth.ready.value).toBe(true)
        const firstKey = modules.configureApi.mock.calls[0][0].deviceKeyProvider?.()
        expect(firstKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
        firstDispose()

        const secondDispose = modules.installAuth()
        await flush()
        const secondKey = modules.configureApi.mock.calls[1][0].deviceKeyProvider?.()

        expect(secondKey).toBe(firstKey)
        secondDispose()

        getItemSpy.mockRestore()
        setItemSpy.mockRestore()
        // Nothing was stored: the key only lives in memory for this page load.
        expect(window.localStorage.length).toBe(0)
      } finally {
        getItemSpy.mockRestore()
        setItemSpy.mockRestore()
        if (originalGet) getMock.mockImplementation(originalGet)
        if (originalSet) setMock.mockImplementation(originalSet)
      }
    })
  })

  describe("consistency at load (R11)", () => {
    it("clears a stored account that has no tokens", async () => {
      await seed({ account: guestAccount })
      const dispose = modules.installAuth()
      await flush()
      const auth = modules.useAuth()
      expect(auth.status.value).toBe("none")
      expect(auth.account.value).toBeNull()
      expect((await modules.persistence.loadAuthRecord()).account).toBeNull()
      dispose()
    })

    it("fills in the account through fetchMe when there are tokens but no account (online)", async () => {
      await seed({ tokens: tokenSet() })
      vi.mocked(modules.authApi.fetchMe).mockResolvedValue({
        ok: true,
        data: { account: emailAccount },
      })
      const dispose = modules.installAuth()
      await flush()
      expect(modules.authApi.fetchMe).toHaveBeenCalledTimes(1)
      const auth = modules.useAuth()
      expect(auth.status.value).toBe("email")
      expect(auth.account.value).toEqual(emailAccount)
      expect((await modules.persistence.loadAuthRecord()).account).toEqual(emailAccount)
      dispose()
    })

    it("is unknown with tokens but no account when offline", async () => {
      setOnline(false)
      await seed({ tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      expect(modules.useAuth().status.value).toBe("unknown")
      expect(modules.authApi.fetchMe).not.toHaveBeenCalled()
      dispose()
    })

    it("shows guest from the cache and runs fetchMe once in the background when online", async () => {
      await seed({ account: guestAccount, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      expect(modules.useAuth().status.value).toBe("guest")
      expect(modules.authApi.fetchMe).toHaveBeenCalledTimes(1)
      dispose()
    })

    it("does not call fetchMe when offline", async () => {
      setOnline(false)
      await seed({ account: guestAccount, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      expect(modules.useAuth().status.value).toBe("guest")
      expect(modules.authApi.fetchMe).not.toHaveBeenCalled()
      dispose()
    })

    it("clears the cached account on session end without touching the token store", async () => {
      await seed({ account: guestAccount, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      await modules.tokenStore.clear() // the API layer clears its set before calling back
      const store = modules.configureApi.mock.calls[0][0].tokenStore
      const clearSpy = vi.spyOn(store, "clear")
      modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
      await flush()
      expect(clearSpy).not.toHaveBeenCalled()
      expect((await modules.persistence.loadAuthRecord()).account).toBeNull()
      dispose()
    })

    it("keeps a session stored while the record update is pending", async () => {
      await seed({ account: guestAccount, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      await modules.tokenStore.clear()
      modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
      const newer = tokenSet({ refreshToken: "refresh-newer" })
      await modules.tokenStore.save(newer) // a sign-in stores its set during the update
      await flush()
      expect(await modules.tokenStore.load()).toEqual(newer)
      dispose()
    })
  })

  describe("fetchMe results", () => {
    it("updates the cached account on success", async () => {
      await seed({ account: guestAccount, tokens: tokenSet() })
      vi.mocked(modules.authApi.fetchMe).mockResolvedValue({
        ok: true,
        data: { account: emailAccount },
      })
      const dispose = modules.installAuth()
      await flush()
      expect(modules.useAuth().account.value).toEqual(emailAccount)
      dispose()
    })

    it.each(["offline", "timeout", "unreachable"] as const)(
      "keeps everything on %s",
      async (kind) => {
        await seed({ account: guestAccount, tokens: tokenSet() })
        vi.mocked(modules.authApi.fetchMe).mockResolvedValue({ ok: false, error: { kind } })
        const dispose = modules.installAuth()
        await flush()
        expect(modules.useAuth().account.value).toEqual(guestAccount)
        expect(await modules.tokenStore.load()).toEqual(tokenSet())
        dispose()
      }
    )

    it("does not wait for a hanging server (FR-027)", async () => {
      await seed({ account: guestAccount, tokens: tokenSet() })
      vi.mocked(modules.authApi.fetchMe).mockReturnValue(new Promise(() => {}))
      const dispose = modules.installAuth()
      await flush()
      const auth = modules.useAuth()
      expect(auth.ready.value).toBe(true)
      expect(auth.status.value).toBe("guest")
      expect(auth.busy.value).toBeNull()
      dispose()
    })

    it("ignores a result that arrives after dispose", async () => {
      await seed({ account: guestAccount, tokens: tokenSet() })
      const meResult = deferredMe()
      vi.mocked(modules.authApi.fetchMe).mockReturnValue(meResult.promise)
      const dispose = modules.installAuth()
      await flush()
      dispose()
      meResult.resolve({ ok: true, data: { account: emailAccount } })
      await flush()
      expect((await modules.persistence.loadAuthRecord()).account).toEqual(guestAccount)
    })

    describe("late results (session generation)", () => {
      const startPending = async (options: { account: AccountDto | null }) => {
        await seed({ account: options.account, tokens: tokenSet() })
        const dispose = modules.installAuth()
        await flush()
        const meResult = deferredMe()
        vi.mocked(modules.authApi.fetchMe).mockReturnValue(meResult.promise)
        const auth = modules.useAuth()
        const pending = auth.refreshAccount()
        await flush()
        expect(auth.busy.value).toBeNull()
        return { auth, meResult, pending, dispose }
      }

      it("applies the result when the token set was rotated for the same session", async () => {
        const { auth, meResult, pending, dispose } = await startPending({ account: guestAccount })

        await modules.tokenStore.save(tokenSet({ refreshToken: "refresh-rotated" }))
        const verified = { ...guestAccount, emailVerified: true }
        meResult.resolve({ ok: true, data: { account: verified } })

        expect(await pending).toBe(true)
        expect(auth.account.value).toEqual(verified)
        dispose()
      })

      it("ignores the result when a new session was stored meanwhile (only the generation can drop it)", async () => {
        const { auth, meResult, pending, dispose } = await startPending({ account: guestAccount })

        // The old session ends and a new session for the SAME account id is stored meanwhile.
        await modules.tokenStore.clear()
        modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
        await flush()
        vi.mocked(modules.authApi.createGuest).mockResolvedValue({
          ok: true,
          data: {
            accessToken: "a2",
            accessTokenExpiresIn: 600,
            refreshToken: "r2",
            account: guestAccount,
          },
        })
        await auth.continueAsGuest()
        meResult.resolve({ ok: true, data: { account: { ...guestAccount, emailVerified: true } } })

        expect(await pending).toBe(false)
        expect(auth.account.value?.emailVerified).toBe(false)
        dispose()
      })

      it("ignores the result when continueAsGuest keeps another tab's session meanwhile", async () => {
        await modules.tokenStore.save(tokenSet())
        const dispose = modules.installAuth()
        await flush()
        const auth = modules.useAuth()
        // This tab has no session yet (another tab stores one while the request is in flight).
        await modules.tokenStore.clear()
        modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
        await flush()
        await modules.tokenStore.save(tokenSet({ refreshToken: "refresh-other" }))
        const meResult = deferredMe()
        vi.mocked(modules.authApi.fetchMe).mockReturnValue(meResult.promise)
        const pending = auth.refreshAccount()
        await flush()
        vi.mocked(modules.authApi.createGuest).mockResolvedValue({
          ok: true,
          data: {
            accessToken: "a2",
            accessTokenExpiresIn: 600,
            refreshToken: "r2",
            account: guestAccount,
          },
        })

        await auth.continueAsGuest()
        meResult.resolve({ ok: true, data: { account: guestAccount } })

        expect(await pending).toBe(false)
        expect(auth.account.value).toBeNull()
        expect(auth.status.value).toBe("unknown")
        dispose()
      })

      it("ignores the result when storeSession replaced a session another tab had cleared", async () => {
        await modules.tokenStore.save(tokenSet())
        const dispose = modules.installAuth()
        await flush()
        const auth = modules.useAuth()
        await modules.tokenStore.clear()
        modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
        await flush()
        // Another tab stored a set this tab has not noticed; the request starts under it.
        await modules.tokenStore.save(tokenSet({ refreshToken: "refresh-other" }))
        const meResult = deferredMe()
        vi.mocked(modules.authApi.fetchMe).mockReturnValue(meResult.promise)
        const pending = auth.refreshAccount()
        await flush()
        // That tab then signs out silently, so this tab creates and stores its own guest.
        await modules.tokenStore.clear()
        vi.mocked(modules.authApi.createGuest).mockResolvedValue({
          ok: true,
          data: {
            accessToken: "a2",
            accessTokenExpiresIn: 600,
            refreshToken: "r2",
            account: guestAccount,
          },
        })

        await auth.continueAsGuest()
        meResult.resolve({ ok: true, data: { account: { ...guestAccount, emailVerified: true } } })

        expect(await pending).toBe(false)
        expect(auth.account.value?.emailVerified).toBe(false)
        dispose()
      })

      it("ignores the result when the session ended while another tab's newer set is stored", async () => {
        const { auth, meResult, pending, dispose } = await startPending({ account: guestAccount })

        await modules.tokenStore.save(tokenSet({ refreshToken: "refresh-other" }))
        modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
        await flush()
        meResult.resolve({ ok: true, data: { account: { ...guestAccount, emailVerified: true } } })

        expect(await pending).toBe(false)
        expect(auth.account.value?.emailVerified).toBe(false)
        dispose()
      })

      it("ignores the result after the session ended and keeps the status none", async () => {
        const { auth, meResult, pending, dispose } = await startPending({ account: guestAccount })

        await modules.tokenStore.clear()
        modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
        await flush()
        meResult.resolve({ ok: true, data: { account: guestAccount } })

        expect(await pending).toBe(false)
        expect(auth.status.value).toBe("none")
        expect(auth.account.value).toBeNull()
        dispose()
      })

      it("replaces the cached account with the server's when the generation is unchanged", async () => {
        const { auth, meResult, pending, dispose } = await startPending({ account: guestAccount })
        const serverAccount = { ...emailAccount, id: "account-9" }

        meResult.resolve({ ok: true, data: { account: serverAccount } })

        expect(await pending).toBe(true)
        expect(auth.account.value).toEqual(serverAccount)
        expect(auth.status.value).toBe("email")
        dispose()
      })

      it("applies the result for tokens without a cached account, even after a refresh", async () => {
        await seed({ tokens: tokenSet() })
        const meResult = deferredMe()
        vi.mocked(modules.authApi.fetchMe).mockReturnValue(meResult.promise)
        const dispose = modules.installAuth()
        await flush()
        const auth = modules.useAuth()
        expect(auth.status.value).toBe("unknown")

        await modules.tokenStore.save(tokenSet({ refreshToken: "refresh-rotated" }))
        meResult.resolve({ ok: true, data: { account: emailAccount } })
        await flush()

        expect(auth.status.value).toBe("email")
        expect(auth.account.value).toEqual(emailAccount)
        dispose()
      })
    })
  })

  describe("ended sessions", () => {
    const endSession = async (code: "SESSION_INVALID" | "SESSION_EXPIRED") => {
      await seed({ account: guestAccount, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      await modules.tokenStore.clear() // the API layer clears its set before calling back
      modules.configureApi.mock.calls[0][0].onSessionEnded(code)
      await flush()
      return dispose
    }

    it("a background SESSION_INVALID signs the player out of the cache and the store", async () => {
      const dispose = await endSession("SESSION_INVALID")
      const auth = modules.useAuth()
      expect(auth.status.value).toBe("none")
      expect(auth.account.value).toBeNull()
      expect(await modules.tokenStore.load()).toBeNull()
      dispose()
    })

    it("SESSION_EXPIRED of a guest sets endedReason to guest, not expired", async () => {
      const dispose = await endSession("SESSION_EXPIRED")
      expect(modules.useAuth().endedReason.value).toBe("guest")
      expect((await modules.persistence.loadAuthRecord()).endedReason).toBe("guest")
      dispose()
    })

    it("SESSION_EXPIRED of an email session sets endedReason to expired", async () => {
      await seed({ account: emailAccount, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      await modules.tokenStore.clear()
      modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_EXPIRED")
      await flush()
      expect(modules.useAuth().endedReason.value).toBe("expired")
      expect((await modules.persistence.loadAuthRecord()).endedReason).toBe("expired")
      dispose()
    })

    it("leaves a newer session alone when one was stored before the callback ran", async () => {
      await seed({ account: guestAccount, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      const newer = tokenSet({ refreshToken: "refresh-newer" })
      await modules.tokenStore.save(newer)
      modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_EXPIRED")
      await flush()
      expect(await modules.tokenStore.load()).toEqual(newer)
      expect(modules.useAuth().status.value).toBe("guest")
      expect(modules.useAuth().endedReason.value).toBeNull()
      dispose()
    })

    it("keeps an existing expired reason when a later session ends with SESSION_INVALID", async () => {
      await modules.persistence.updateAuthRecord({ endedReason: "expired" })
      await seed({ account: emailAccount, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      await modules.tokenStore.clear()
      modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
      await flush()
      expect(modules.useAuth().endedReason.value).toBe("expired")
      expect((await modules.persistence.loadAuthRecord()).endedReason).toBe("expired")
      dispose()
    })

    it("SESSION_INVALID sets endedReason to guest for a guest", async () => {
      const dispose = await endSession("SESSION_INVALID")
      expect(modules.useAuth().endedReason.value).toBe("guest")
      dispose()
    })

    it("treats a session whose account is not cached (unknown kind) like an email session", async () => {
      await seed({ account: null, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      expect(modules.useAuth().status.value).toBe("unknown")
      await modules.tokenStore.clear()
      modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
      await flush()
      expect(modules.useAuth().endedReason.value).toBe("invalid")
      expect(modules.authApi.createGuest).not.toHaveBeenCalled()
      dispose()
    })

    it("SESSION_INVALID of an email session sets endedReason to invalid and stores it", async () => {
      await seed({ account: emailAccount, tokens: tokenSet() })
      const dispose = modules.installAuth()
      await flush()
      await modules.tokenStore.clear()
      modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
      await flush()
      expect(modules.useAuth().endedReason.value).toBe("invalid")
      expect((await modules.persistence.loadAuthRecord()).endedReason).toBe("invalid")
      dispose()
    })
  })

  describe("pending sign-outs (FR-020)", () => {
    it("sends the pending logout once when online and empties the list", async () => {
      await modules.tokenStore.addPendingRevocation("r1")
      const dispose = modules.installAuth()
      await flush()
      expect(modules.authApi.logout).toHaveBeenCalledTimes(1)
      expect(modules.authApi.logout).toHaveBeenCalledWith("r1")
      expect(await modules.tokenStore.takePendingRevocations()).toEqual([])
      dispose()
    })

    it("puts a token back after a network failure and retries on the online event", async () => {
      vi.mocked(modules.authApi.logout).mockResolvedValueOnce(unreachable)
      await modules.tokenStore.addPendingRevocation("r1")
      const dispose = modules.installAuth()
      await flush()
      expect(modules.authApi.logout).toHaveBeenCalledTimes(1)

      window.dispatchEvent(new Event("online"))
      await flush()

      expect(modules.authApi.logout).toHaveBeenCalledTimes(2)
      expect(await modules.tokenStore.takePendingRevocations()).toEqual([])
      dispose()
    })

    it("drops a token on a non-network failure (401) instead of putting it back", async () => {
      vi.mocked(modules.authApi.logout).mockResolvedValue({
        ok: false,
        error: { kind: "api", status: 401, body: { code: "SESSION_INVALID", message: "x" } },
      })
      await modules.tokenStore.addPendingRevocation("r1")
      const dispose = modules.installAuth()
      await flush()
      expect(modules.authApi.logout).toHaveBeenCalledTimes(1)
      expect(await modules.tokenStore.takePendingRevocations()).toEqual([])
      dispose()
    })

    it("does nothing while offline", async () => {
      setOnline(false)
      await modules.tokenStore.addPendingRevocation("r1")
      const dispose = modules.installAuth()
      await flush()
      expect(modules.authApi.logout).not.toHaveBeenCalled()
      dispose()
    })

    it("removes the online listener on dispose", async () => {
      const dispose = modules.installAuth()
      await flush()
      dispose()
      await modules.tokenStore.addPendingRevocation("r2")
      window.dispatchEvent(new Event("online"))
      await flush()
      expect(modules.authApi.logout).not.toHaveBeenCalled()
    })
  })

  describe("simple state", () => {
    it("openAccountView({ upgrade: true }) asks for the add-email form until the view closes", async () => {
      const dispose = modules.installAuth()
      await flush()
      const auth = modules.useAuth()
      auth.openAccountView()
      expect(auth.upgradeFormRequested.value).toBe(false)
      auth.openAccountView({ upgrade: true })
      expect(auth.upgradeFormRequested.value).toBe(true)
      auth.closeAccountView()
      expect(auth.upgradeFormRequested.value).toBe(false)
      dispose()
    })

    it("openAccountView and closeAccountView toggle accountViewOpen without persisting", async () => {
      const dispose = modules.installAuth()
      await flush()
      const auth = modules.useAuth()
      const recordBefore = await modules.persistence.loadAuthRecord()
      // Install wrote the device record on this first launch (T071); only later writes count here.
      const setSpy = vi.spyOn(modules.Preferences, "set")
      setSpy.mockClear()
      auth.openAccountView()
      expect(auth.accountViewOpen.value).toBe(true)
      auth.closeAccountView()
      expect(auth.accountViewOpen.value).toBe(false)
      await flush()
      expect(setSpy).not.toHaveBeenCalled()
      expect(await modules.persistence.loadAuthRecord()).toEqual(recordBefore)
      dispose()
    })
  })
})

describe("useAuth continueAsGuest", () => {
  let modules: Modules

  const guestPair = (overrides: Partial<TokenPairResponse> = {}): TokenPairResponse => ({
    accessToken: "guest-access",
    accessTokenExpiresIn: 600,
    refreshToken: "guest-refresh",
    account: guestAccount,
    ...overrides,
  })

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  // The automatic guest has its own describe below; these specs are about the user's action, so
  // the device is offline while installing and nothing is created by itself.
  const installReady = async () => {
    setOnline(false)
    const dispose = modules.installAuth()
    await flush()
    setOnline(true)
    return dispose
  }

  it("stores the token set and the account and becomes a guest", async () => {
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({ ok: true, data: guestPair() })
    const dispose = await installReady()
    const auth = modules.useAuth()

    expect(await auth.continueAsGuest()).toBe(true)

    expect(auth.status.value).toBe("guest")
    expect(auth.account.value).toEqual(guestAccount)
    expect(auth.endedReason.value).toBeNull()
    expect(auth.busy.value).toBeNull()
    expect(auth.lastError.value).toBeNull()
    const stored = await modules.tokenStore.load()
    expect(stored?.accessToken).toBe("guest-access")
    expect(stored?.refreshToken).toBe("guest-refresh")
    expect(Date.parse(stored?.accessTokenExpiresAt ?? "")).toBeGreaterThan(Date.now())
    const record = await modules.persistence.loadAuthRecord()
    expect(record.account).toEqual(guestAccount)
    dispose()
  })

  it("saves the token set before the auth record", async () => {
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({ ok: true, data: guestPair() })
    const dispose = await installReady()
    const setSpy = vi.spyOn(modules.Preferences, "set")

    await modules.useAuth().continueAsGuest()

    const writtenKeys = setSpy.mock.calls.map(([options]) => options.key)
    const tokensIndex = writtenKeys.findIndex((key) => key === "gem-survivor.tokens.v1")
    const recordIndex = writtenKeys.findIndex((key) => key === "gem-survivor.auth.v1")
    expect(tokensIndex).toBeGreaterThanOrEqual(0)
    expect(recordIndex).toBeGreaterThan(tokensIndex)
    dispose()
  })

  it("is single-flight: a second call without awaiting returns false and sends no request", async () => {
    let resolveGuest: (value: ApiResult<TokenPairResponse>) => void = () => {}
    vi.mocked(modules.authApi.createGuest).mockReturnValue(
      new Promise((resolver) => {
        resolveGuest = resolver
      })
    )
    const dispose = await installReady()
    const auth = modules.useAuth()

    const first = auth.continueAsGuest()
    const second = auth.continueAsGuest()
    expect(auth.busy.value).toBe("guest")
    expect(await second).toBe(false)
    resolveGuest({ ok: true, data: guestPair() })

    expect(await first).toBe(true)
    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(1)
    dispose()
  })

  it("maps an offline failure to lastError and stores nothing", async () => {
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({
      ok: false,
      error: { kind: "offline" },
    })
    const dispose = await installReady()
    const auth = modules.useAuth()

    expect(await auth.continueAsGuest()).toBe(false)

    expect(auth.lastError.value).toBe("offline")
    expect(messageFor(auth.lastError.value ?? "INTERNAL")).toBe(
      "You're offline. Connect to the internet and try again."
    )
    expect(auth.busy.value).toBeNull()
    expect(await modules.tokenStore.load()).toBeNull()
    dispose()
  })

  it("maps an API error code to lastError", async () => {
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 429, body: { code: "RATE_LIMITED", message: "slow down" } },
    })
    const dispose = await installReady()
    const auth = modules.useAuth()

    expect(await auth.continueAsGuest()).toBe(false)
    expect(auth.lastError.value).toBe("RATE_LIMITED")
    dispose()
  })

  it("clears the previous error when a new action starts", async () => {
    vi.mocked(modules.authApi.createGuest)
      .mockResolvedValueOnce({ ok: false, error: { kind: "offline" } })
      .mockResolvedValueOnce({ ok: true, data: guestPair() })
    const dispose = await installReady()
    const auth = modules.useAuth()

    await auth.continueAsGuest()
    expect(auth.lastError.value).toBe("offline")
    await auth.continueAsGuest()
    expect(auth.lastError.value).toBeNull()
    dispose()
  })

  it("reports disabled without a request when no base URL is configured", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "")
    modules = await loadModules()
    const dispose = await installReady()
    const auth = modules.useAuth()

    expect(await auth.continueAsGuest()).toBe(false)

    expect(auth.lastError.value).toBe("disabled")
    expect(modules.authApi.createGuest).not.toHaveBeenCalled()
    dispose()
  })

  it("keeps the stored set and deletes the new guest when another tab stored a session first", async () => {
    const otherTabSet = tokenSet({ accessToken: "other-access", refreshToken: "other-refresh" })
    vi.mocked(modules.authApi.createGuest).mockImplementation(async () => {
      await modules.tokenStore.save(otherTabSet)
      return { ok: true, data: guestPair() }
    })
    const dispose = await installReady()
    const auth = modules.useAuth()

    const succeeded = await auth.continueAsGuest()

    expect(succeeded).toBe(true)
    expect(await modules.tokenStore.load()).toEqual(otherTabSet)
    expect(modules.authApi.deleteAccount).toHaveBeenCalledTimes(1)
    expect(vi.mocked(modules.authApi.deleteAccount).mock.calls[0][1]).toEqual({
      accessToken: "guest-access",
    })
    // The other tab has not written its account record yet, so the stored session is unknown.
    expect(auth.status.value).toBe("unknown")
    dispose()
  })
})

describe("useAuth crash between the token and record writes", () => {
  let modules: Modules

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it.each([
    ["guest", guestAccount],
    ["email", emailAccount],
    ["unknown", null],
  ] as const)(
    "continueAsGuest refuses with a %s session and makes no request",
    async (_name, account) => {
      await modules.tokenStore.save(tokenSet())
      await modules.persistence.updateAuthRecord({ account })
      const dispose = modules.installAuth()
      await flush()
      const setSpy = vi.spyOn(modules.Preferences, "set")
      setSpy.mockClear()
      const tokensBefore = await modules.tokenStore.load()

      expect(await modules.useAuth().continueAsGuest()).toBe(false)

      expect(modules.authApi.createGuest).not.toHaveBeenCalled()
      expect(setSpy).not.toHaveBeenCalled()
      expect(await modules.tokenStore.load()).toEqual(tokensBefore)
      dispose()
    }
  )
})

describe("useAuth upgrade", () => {
  let modules: Modules

  const upgradeResponse = (overrides: Partial<UpgradeResponse> = {}): UpgradeResponse => ({
    accessToken: "upgraded-access",
    accessTokenExpiresIn: 600,
    account: { ...emailAccount, email: "player@mail.com" },
    ...overrides,
  })

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const installAsGuest = async () => {
    await modules.tokenStore.save(tokenSet({ accountId: guestAccount.id }))
    await modules.persistence.updateAuthRecord({ account: guestAccount })
    modules.installAuth()
    await flush()
    return modules.useAuth()
  }

  it("stores the new access token with the refresh token currently in the store", async () => {
    let resolveUpgrade: (value: ApiResult<UpgradeResponse>) => void = () => {}
    vi.mocked(modules.authApi.upgrade).mockReturnValue(
      new Promise((resolver) => {
        resolveUpgrade = resolver
      })
    )
    const auth = await installAsGuest()

    const pending = auth.upgrade("player@mail.com", "password1")
    await flush()
    // The interceptor rotated the refresh token while the call was in flight.
    await modules.tokenStore.save(
      tokenSet({
        accessToken: "access-rotated",
        refreshToken: "refresh-rotated",
        accountId: "account-1",
      })
    )
    resolveUpgrade({ ok: true, data: upgradeResponse() })

    expect(await pending).toBe(true)
    const stored = await modules.tokenStore.load()
    expect(stored?.accessToken).toBe("upgraded-access")
    expect(stored?.refreshToken).toBe("refresh-rotated")
    expect(Date.parse(stored?.accessTokenExpiresAt ?? "")).toBeGreaterThan(Date.now())
    expect(modules.authApi.upgrade).toHaveBeenCalledWith({
      email: "player@mail.com",
      password: "password1",
    })
  })

  it("replaces the cached account (same id, status email) and persists it", async () => {
    vi.mocked(modules.authApi.upgrade).mockResolvedValue({ ok: true, data: upgradeResponse() })
    const auth = await installAsGuest()

    expect(await auth.upgrade("player@mail.com", "password1")).toBe(true)

    expect(auth.status.value).toBe("email")
    expect(auth.account.value?.id).toBe(guestAccount.id)
    expect(auth.account.value?.email).toBe("player@mail.com")
    expect(auth.busy.value).toBeNull()
    expect(auth.lastError.value).toBeNull()
    expect((await modules.persistence.loadAuthRecord()).account?.kind).toBe("email")
  })

  it("sends nothing without a session", async () => {
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.upgrade("player@mail.com", "password1")).toBe(false)

    expect(modules.authApi.upgrade).not.toHaveBeenCalled()
  })

  it("recovers from NOT_GUEST by refreshing the account and reports success", async () => {
    vi.mocked(modules.authApi.upgrade).mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "NOT_GUEST", message: "x" } },
    })
    vi.mocked(modules.authApi.fetchMe).mockResolvedValue({
      ok: true,
      data: { account: emailAccount },
    })
    const auth = await installAsGuest()
    vi.mocked(modules.authApi.fetchMe).mockClear()

    expect(await auth.upgrade("player@mail.com", "password1")).toBe(true)

    expect(modules.authApi.fetchMe).toHaveBeenCalledTimes(1)
    expect(auth.status.value).toBe("email")
    expect(auth.lastError.value).toBeNull()
  })

  it("fails NOT_GUEST when the refreshed account is not an email account", async () => {
    vi.mocked(modules.authApi.upgrade).mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "NOT_GUEST", message: "x" } },
    })
    vi.mocked(modules.authApi.fetchMe).mockResolvedValue({
      ok: true,
      data: { account: guestAccount },
    })
    const auth = await installAsGuest()

    expect(await auth.upgrade("player@mail.com", "password1")).toBe(false)

    expect(auth.lastError.value).toBe("NOT_GUEST")
  })

  it("maps EMAIL_TAKEN to the taken text and leaves the session and account unchanged", async () => {
    vi.mocked(modules.authApi.upgrade).mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "EMAIL_TAKEN", message: "x" } },
    })
    const auth = await installAsGuest()
    const tokensBefore = await modules.tokenStore.load()

    expect(await auth.upgrade("player@mail.com", "password1")).toBe(false)

    expect(auth.lastError.value).toBe("EMAIL_TAKEN")
    expect(messageFor(auth.lastError.value ?? "INTERNAL")).toBe(
      "That email already has an account."
    )
    expect(auth.status.value).toBe("guest")
    expect(auth.account.value).toEqual(guestAccount)
    expect(await modules.tokenStore.load()).toEqual(tokensBefore)
  })

  it("drops the result when another tab signed in to another account during the call", async () => {
    let resolveUpgrade: (value: ApiResult<UpgradeResponse>) => void = () => {}
    vi.mocked(modules.authApi.upgrade).mockReturnValue(
      new Promise((resolver) => {
        resolveUpgrade = resolver
      })
    )
    const auth = await installAsGuest()

    const pending = auth.upgrade("player@mail.com", "password1")
    await flush()
    const otherTabSet = tokenSet({ refreshToken: "refresh-y", accountId: "account-y" })
    await modules.tokenStore.save(otherTabSet)
    resolveUpgrade({ ok: true, data: upgradeResponse() })

    expect(await pending).toBe(false)
    expect(await modules.tokenStore.load()).toEqual(otherTabSet)
  })

  it("drops the result when the stored set has no account id and is not the one the call started with", async () => {
    let resolveUpgrade: (value: ApiResult<UpgradeResponse>) => void = () => {}
    vi.mocked(modules.authApi.upgrade).mockReturnValue(
      new Promise((resolver) => {
        resolveUpgrade = resolver
      })
    )
    const auth = await installAsGuest()

    const pending = auth.upgrade("player@mail.com", "password1")
    await flush()
    const legacySet = tokenSet({ refreshToken: "refresh-legacy", accountId: null })
    await modules.tokenStore.save(legacySet)
    resolveUpgrade({ ok: true, data: upgradeResponse() })

    expect(await pending).toBe(false)
    expect(await modules.tokenStore.load()).toEqual(legacySet)
  })

  it("upgrades a guest whose stored set has no account id when nothing changed", async () => {
    vi.mocked(modules.authApi.upgrade).mockResolvedValue({ ok: true, data: upgradeResponse() })
    await modules.tokenStore.save(tokenSet({ accountId: null }))
    await modules.persistence.updateAuthRecord({ account: guestAccount })
    modules.installAuth()
    await flush()
    const auth = modules.useAuth()

    expect(await auth.upgrade("player@mail.com", "password1")).toBe(true)

    const stored = await modules.tokenStore.load()
    expect(stored?.accessToken).toBe("upgraded-access")
    expect(stored?.refreshToken).toBe("refresh-1")
  })

  it("drops the result when the session ended during the call", async () => {
    let resolveUpgrade: (value: ApiResult<UpgradeResponse>) => void = () => {}
    vi.mocked(modules.authApi.upgrade).mockReturnValue(
      new Promise((resolver) => {
        resolveUpgrade = resolver
      })
    )
    const auth = await installAsGuest()

    const pending = auth.upgrade("player@mail.com", "password1")
    await flush()
    await modules.tokenStore.clear()
    const onSessionEnded = modules.configureApi.mock.calls[0][0].onSessionEnded
    onSessionEnded("SESSION_INVALID")
    await flush()
    resolveUpgrade({ ok: true, data: upgradeResponse() })

    expect(await pending).toBe(false)
    expect(await modules.tokenStore.load()).toBeNull()
    expect(auth.status.value).toBe("none")
  })
})

describe("useAuth signIn", () => {
  let modules: Modules

  const newPair = (overrides: Partial<TokenPairResponse> = {}): TokenPairResponse => ({
    accessToken: "signed-in-access",
    accessTokenExpiresIn: 600,
    refreshToken: "signed-in-refresh",
    account: { ...emailAccount, id: "account-2" },
    ...overrides,
  })
  const refreshedPair = (account: AccountDto): TokenPairResponse => ({
    accessToken: "fresh-access",
    accessTokenExpiresIn: 600,
    refreshToken: "fresh-refresh",
    account,
  })
  const apiFailure = (status: number, code: "SESSION_INVALID" | "INTERNAL" = "INTERNAL") => ({
    ok: false as const,
    error: { kind: "api" as const, status, body: { code, message: "x" } },
  })

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
    vi.mocked(modules.authApi.login).mockResolvedValue({ ok: true, data: newPair() })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  // `account: null` with tokens gives the "unknown" status.
  const installWith = async (account: AccountDto | null) => {
    await modules.tokenStore.save(tokenSet({ refreshToken: "previous-refresh" }))
    await modules.persistence.updateAuthRecord({ account })
    modules.installAuth()
    await flush()
    return modules.useAuth()
  }

  it("stores the new set and clears endedReason", async () => {
    await modules.persistence.updateAuthRecord({ endedReason: "expired" })
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.signIn("player@mail.com", "password1")).toBe(true)

    expect(modules.authApi.login).toHaveBeenCalledWith({
      email: "player@mail.com",
      password: "password1",
    })
    expect((await modules.tokenStore.load())?.refreshToken).toBe("signed-in-refresh")
    expect(auth.status.value).toBe("email")
    expect(auth.account.value?.id).toBe("account-2")
    expect(auth.endedReason.value).toBeNull()
    expect(auth.lastError.value).toBeNull()
    expect(auth.busy.value).toBeNull()
    expect(modules.authApi.refresh).not.toHaveBeenCalled()
    expect(modules.authApi.logout).not.toHaveBeenCalled()
  })

  describe("cleanup of the previous session", () => {
    it("deletes a previous guest with the refreshed access token and never logs out", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue({
        ok: true,
        data: refreshedPair(guestAccount),
      })
      const auth = await installWith(guestAccount)

      expect(await auth.signIn("player@mail.com", "password1")).toBe(true)
      await flush()

      expect(modules.authApi.refresh).toHaveBeenCalledWith("previous-refresh")
      expect(modules.authApi.deleteAccount).toHaveBeenCalledWith(
        {},
        { accessToken: "fresh-access" }
      )
      expect(modules.authApi.logout).not.toHaveBeenCalled()
      expect((await modules.tokenStore.load())?.refreshToken).toBe("signed-in-refresh")
    })

    it("deletes an unknown previous session when its refresh returns a guest", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue({
        ok: true,
        data: refreshedPair(guestAccount),
      })
      const auth = await installWith(null)

      await auth.signIn("player@mail.com", "password1")
      await flush()

      expect(modules.authApi.deleteAccount).toHaveBeenCalledWith(
        {},
        { accessToken: "fresh-access" }
      )
      expect(modules.authApi.logout).not.toHaveBeenCalled()
    })

    it("only logs out an unknown previous session when its refresh returns an email account", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue({
        ok: true,
        data: refreshedPair(emailAccount),
      })
      const auth = await installWith(null)

      await auth.signIn("player@mail.com", "password1")
      await flush()

      expect(modules.authApi.logout).toHaveBeenCalledWith("fresh-refresh")
      expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
    })

    it("logs out a previous email session without refreshing", async () => {
      const auth = await installWith(emailAccount)

      await auth.signIn("other@mail.com", "password1")
      await flush()

      expect(modules.authApi.logout).toHaveBeenCalledWith("previous-refresh")
      expect(modules.authApi.refresh).not.toHaveBeenCalled()
      expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
    })

    it("falls back to logout when the refresh fails with an api error", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue(apiFailure(500))
      const auth = await installWith(guestAccount)

      expect(await auth.signIn("player@mail.com", "password1")).toBe(true)
      await flush()

      expect(modules.authApi.logout).toHaveBeenCalledWith("previous-refresh")
      expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
    })

    it("falls back to logout with the refreshed token when the delete fails with an api error", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue({
        ok: true,
        data: refreshedPair(guestAccount),
      })
      vi.mocked(modules.authApi.deleteAccount).mockResolvedValue(apiFailure(500))
      const auth = await installWith(guestAccount)

      expect(await auth.signIn("player@mail.com", "password1")).toBe(true)
      await flush()

      expect(modules.authApi.logout).toHaveBeenCalledWith("fresh-refresh")
    })

    it("queues the previous refresh token when the refresh cannot reach the server", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue(unreachable)
      const auth = await installWith(guestAccount)

      expect(await auth.signIn("player@mail.com", "password1")).toBe(true)
      await flush()

      expect(modules.authApi.logout).not.toHaveBeenCalled()
      expect(await modules.tokenStore.takePendingRevocations()).toEqual(["previous-refresh"])
    })

    it("queues the refreshed token when the delete and the logout fall through offline", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue({
        ok: true,
        data: refreshedPair(guestAccount),
      })
      vi.mocked(modules.authApi.deleteAccount).mockResolvedValue({
        ok: false,
        error: { kind: "timeout" },
      })
      const auth = await installWith(guestAccount)

      await auth.signIn("player@mail.com", "password1")
      await flush()

      expect(await modules.tokenStore.takePendingRevocations()).toEqual(["fresh-refresh"])
    })

    it("queues an email session's token when the logout cannot reach the server", async () => {
      vi.mocked(modules.authApi.logout).mockResolvedValue({
        ok: false,
        error: { kind: "offline" },
      })
      const auth = await installWith(emailAccount)

      await auth.signIn("other@mail.com", "password1")
      await flush()

      expect(await modules.tokenStore.takePendingRevocations()).toEqual(["previous-refresh"])
    })

    it("does nothing more when the refresh returns 401", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue(apiFailure(401, "SESSION_INVALID"))
      const auth = await installWith(guestAccount)

      expect(await auth.signIn("player@mail.com", "password1")).toBe(true)
      await flush()

      expect(modules.authApi.logout).not.toHaveBeenCalled()
      expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
      expect(await modules.tokenStore.takePendingRevocations()).toEqual([])
    })

    it("keeps the new session and account, whatever the cleanup does", async () => {
      vi.mocked(modules.authApi.refresh).mockRejectedValue(new Error("boom"))
      const auth = await installWith(guestAccount)

      expect(await auth.signIn("player@mail.com", "password1")).toBe(true)
      await flush()

      expect((await modules.tokenStore.load())?.refreshToken).toBe("signed-in-refresh")
      expect(auth.status.value).toBe("email")
      expect(auth.account.value?.id).toBe("account-2")
    })

    it("makes no cleanup calls when there was no previous session", async () => {
      const auth = modules.useAuth()
      modules.installAuth()
      await flush()

      await auth.signIn("player@mail.com", "password1")
      await flush()

      expect(modules.authApi.refresh).not.toHaveBeenCalled()
      expect(modules.authApi.logout).not.toHaveBeenCalled()
      expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
    })
  })

  it("returns false without a request and reports disabled when no base URL is configured", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "")
    modules = await loadModules()
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.signIn("player@mail.com", "password1")).toBe(false)

    expect(modules.authApi.login).not.toHaveBeenCalled()
    expect(auth.lastError.value).toBe("disabled")
  })

  it("maps INVALID_CREDENTIALS to the exact text and keeps the previous session", async () => {
    vi.mocked(modules.authApi.login).mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 401, body: { code: "INVALID_CREDENTIALS", message: "x" } },
    })
    const auth = await installWith(guestAccount)

    expect(await auth.signIn("player@mail.com", "wrong-password")).toBe(false)

    expect(auth.lastError.value).toBe("INVALID_CREDENTIALS")
    expect(messageFor(auth.lastError.value ?? "INTERNAL")).toBe("Email or password is incorrect.")
    expect(auth.status.value).toBe("guest")
    expect((await modules.tokenStore.load())?.refreshToken).toBe("previous-refresh")
    expect(modules.authApi.refresh).not.toHaveBeenCalled()
  })

  it("maps RATE_LIMITED to the too-many-attempts text", async () => {
    vi.mocked(modules.authApi.login).mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 429, body: { code: "RATE_LIMITED", message: "x" } },
    })
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.signIn("player@mail.com", "password1")).toBe(false)

    expect(auth.lastError.value).toBe("RATE_LIMITED")
    expect(messageFor("RATE_LIMITED")).toBe("Too many attempts. Wait a few minutes and try again.")
  })

  it("is single-flight like the other user actions", async () => {
    let resolveLogin: (value: ApiResult<TokenPairResponse>) => void = () => {}
    vi.mocked(modules.authApi.login).mockReturnValue(
      new Promise((resolver) => {
        resolveLogin = resolver
      })
    )
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    const first = auth.signIn("player@mail.com", "password1")
    expect(auth.busy.value).toBe("signIn")
    expect(await auth.signIn("player@mail.com", "password1")).toBe(false)
    resolveLogin({ ok: true, data: newPair() })

    expect(await first).toBe(true)
    expect(modules.authApi.login).toHaveBeenCalledTimes(1)
  })
})

describe("useAuth leaves an account mid-run (T039/T040)", () => {
  let modules: Modules

  const otherPair: TokenPairResponse = {
    accessToken: "signed-in-access",
    accessTokenExpiresIn: 600,
    refreshToken: "signed-in-refresh",
    account: { ...emailAccount, id: "account-2" },
  }

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
    abandonForAccountSwitchMock.mockReset()
    abandonForAccountSwitchMock.mockResolvedValue(undefined)
    vi.mocked(modules.authApi.login).mockResolvedValue({ ok: true, data: otherPair })
    vi.mocked(modules.authApi.refresh).mockResolvedValue(unreachable)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const installWith = async (account: AccountDto | null) => {
    await modules.tokenStore.save(tokenSet({ refreshToken: "previous-refresh" }))
    await modules.persistence.updateAuthRecord({ account })
    modules.installAuth()
    await flush()
    return modules.useAuth()
  }

  it("signing in to another account abandons the run with the old session still stored", async () => {
    const auth = await installWith(guestAccount)
    let storedRefreshTokenAtCall: string | undefined
    abandonForAccountSwitchMock.mockImplementation(async () => {
      storedRefreshTokenAtCall = (await modules.tokenStore.load())?.refreshToken
    })

    expect(await auth.signIn("player@mail.com", "password1")).toBe(true)

    expect(abandonForAccountSwitchMock).toHaveBeenCalledTimes(1)
    expect(storedRefreshTokenAtCall).toBe("previous-refresh")
    expect((await modules.tokenStore.load())?.refreshToken).toBe("signed-in-refresh")
  })

  it("abandons the run before the game state is cleared for the new account", async () => {
    const auth = await installWith(guestAccount)
    const events: string[] = []
    abandonForAccountSwitchMock.mockImplementation(async () => {
      events.push("abandon")
    })
    modules.gameState.onStateCleared(() => events.push("cleared"))

    await auth.signIn("player@mail.com", "password1")

    expect(events.indexOf("abandon")).toBeGreaterThanOrEqual(0)
    expect(events.indexOf("abandon")).toBeLessThan(events.indexOf("cleared"))
  })

  it("still signs in when the best-effort abandon throws", async () => {
    const auth = await installWith(guestAccount)
    abandonForAccountSwitchMock.mockRejectedValue(new Error("boom"))

    expect(await auth.signIn("player@mail.com", "password1")).toBe(true)

    expect(auth.account.value?.id).toBe("account-2")
  })

  it("does not abandon anything when the sign-in fails", async () => {
    const auth = await installWith(guestAccount)
    vi.mocked(modules.authApi.login).mockResolvedValue(unreachable)

    expect(await auth.signIn("player@mail.com", "password1")).toBe(false)

    expect(abandonForAccountSwitchMock).not.toHaveBeenCalled()
  })

  it("does not abandon anything when there was no previous session", async () => {
    modules.installAuth()
    await flush()

    expect(await modules.useAuth().signIn("player@mail.com", "password1")).toBe(true)

    expect(abandonForAccountSwitchMock).not.toHaveBeenCalled()
  })

  it("signing out of an email account abandons the run with the session still stored", async () => {
    const auth = await installWith(emailAccount)
    let storedRefreshTokenAtCall: string | undefined
    abandonForAccountSwitchMock.mockImplementation(async () => {
      storedRefreshTokenAtCall = (await modules.tokenStore.load())?.refreshToken
    })

    expect(await auth.signOut()).toBe(true)

    expect(abandonForAccountSwitchMock).toHaveBeenCalledTimes(1)
    expect(storedRefreshTokenAtCall).toBe("previous-refresh")
  })

  it("a guest that stays signed in, or an upgrade of the same account, abandons nothing", async () => {
    const auth = await installWith(guestAccount)
    vi.mocked(modules.authApi.upgrade).mockResolvedValue({
      ok: true,
      data: {
        accessToken: "upgraded-access",
        accessTokenExpiresIn: 600,
        account: { ...emailAccount },
      } as UpgradeResponse,
    })

    await auth.upgrade("player@mail.com", "password1")

    expect(abandonForAccountSwitchMock).not.toHaveBeenCalled()
  })
})

describe("useAuth register", () => {
  let modules: Modules

  const newPair = (overrides: Partial<TokenPairResponse> = {}): TokenPairResponse => ({
    accessToken: "registered-access",
    accessTokenExpiresIn: 600,
    refreshToken: "registered-refresh",
    account: { ...emailAccount, id: "account-3", emailVerified: false },
    ...overrides,
  })

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
    vi.mocked(modules.authApi.register).mockResolvedValue({ ok: true, data: newPair() })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("stores the token set and the account and clears endedReason", async () => {
    await modules.persistence.updateAuthRecord({ endedReason: "expired" })
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.register("player@mail.com", "password1")).toBe(true)

    expect(modules.authApi.register).toHaveBeenCalledWith({
      email: "player@mail.com",
      password: "password1",
    })
    expect((await modules.tokenStore.load())?.refreshToken).toBe("registered-refresh")
    expect(auth.status.value).toBe("email")
    expect(auth.account.value?.id).toBe("account-3")
    expect(auth.endedReason.value).toBeNull()
    expect(auth.lastError.value).toBeNull()
    expect(auth.busy.value).toBeNull()
    expect((await modules.persistence.loadAuthRecord()).account?.id).toBe("account-3")
  })

  it("maps EMAIL_TAKEN to the taken text and stores nothing", async () => {
    vi.mocked(modules.authApi.register).mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 409, body: { code: "EMAIL_TAKEN", message: "x" } },
    })
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.register("player@mail.com", "password1")).toBe(false)

    expect(auth.lastError.value).toBe("EMAIL_TAKEN")
    expect(messageFor("EMAIL_TAKEN")).toBe("That email already has an account.")
    expect(auth.status.value).toBe("none")
    expect(await modules.tokenStore.load()).toBeNull()
  })

  it("returns false without a request and reports disabled when no base URL is configured", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "")
    modules = await loadModules()
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.register("player@mail.com", "password1")).toBe(false)

    expect(modules.authApi.register).not.toHaveBeenCalled()
    expect(auth.lastError.value).toBe("disabled")
  })

  it("sends nothing while a session exists", async () => {
    await modules.tokenStore.save(tokenSet())
    await modules.persistence.updateAuthRecord({ account: guestAccount })
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.register("player@mail.com", "password1")).toBe(false)

    expect(modules.authApi.register).not.toHaveBeenCalled()
    expect(auth.status.value).toBe("guest")
  })

  it("still stores the registered session when reading the other session fails", async () => {
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()
    // The load right after the server created the account fails (once).
    const store = modules.configureApi.mock.calls[0][0].tokenStore
    vi.mocked(modules.authApi.register).mockImplementation(async () => {
      vi.spyOn(store, "load").mockRejectedValueOnce(new Error("blocked"))
      return { ok: true, data: newPair() }
    })

    expect(await auth.register("player@mail.com", "password1")).toBe(true)
    await flush()

    expect((await modules.tokenStore.load())?.refreshToken).toBe("registered-refresh")
    expect(auth.status.value).toBe("email")
    expect(auth.account.value?.id).toBe("account-3")
    expect(modules.authApi.refresh).not.toHaveBeenCalled()
    expect(modules.authApi.logout).not.toHaveBeenCalled()
    expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
  })

  describe("another tab stores a session during the request (T070)", () => {
    const otherTabSet = tokenSet({ refreshToken: "other-tab-refresh" })

    // The other tab's set and record appear while the register request is in flight.
    const registerWithOtherTab = async (otherAccount: AccountDto | null) => {
      const auth = modules.useAuth()
      modules.installAuth()
      await flush()
      vi.mocked(modules.authApi.register).mockImplementation(async () => {
        await modules.tokenStore.save(otherTabSet)
        await modules.persistence.updateAuthRecord({ account: otherAccount })
        return { ok: true, data: newPair() }
      })
      const succeeded = await auth.register("player@mail.com", "password1")
      await flush()
      return { auth, succeeded }
    }

    it("keeps the registered account and deletes the other tab's guest", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue({
        ok: true,
        data: {
          accessToken: "fresh-access",
          accessTokenExpiresIn: 600,
          refreshToken: "fresh-refresh",
          account: guestAccount,
        },
      })
      vi.mocked(modules.authApi.deleteAccount).mockResolvedValue(okVoid)

      const { auth, succeeded } = await registerWithOtherTab(guestAccount)

      expect(succeeded).toBe(true)
      expect((await modules.tokenStore.load())?.refreshToken).toBe("registered-refresh")
      expect(auth.account.value?.id).toBe("account-3")
      expect(auth.status.value).toBe("email")
      expect(modules.authApi.refresh).toHaveBeenCalledWith("other-tab-refresh")
      expect(modules.authApi.deleteAccount).toHaveBeenCalledWith(
        {},
        { accessToken: "fresh-access" }
      )
      expect(modules.authApi.logout).not.toHaveBeenCalled()
    })

    it("logs out the other tab's email session without refreshing", async () => {
      const { auth, succeeded } = await registerWithOtherTab({
        ...emailAccount,
        id: "other-account",
      })

      expect(succeeded).toBe(true)
      expect(auth.account.value?.id).toBe("account-3")
      expect(modules.authApi.logout).toHaveBeenCalledWith("other-tab-refresh")
      expect(modules.authApi.refresh).not.toHaveBeenCalled()
      expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
    })

    it("queues the other tab's token when the cleanup cannot reach the server", async () => {
      vi.mocked(modules.authApi.refresh).mockResolvedValue(unreachable)

      const { succeeded } = await registerWithOtherTab(guestAccount)

      expect(succeeded).toBe(true)
      expect(await modules.tokenStore.takePendingRevocations()).toEqual(["other-tab-refresh"])
    })

    it("makes no cleanup calls when no other session appeared", async () => {
      const auth = modules.useAuth()
      modules.installAuth()
      await flush()

      expect(await auth.register("player@mail.com", "password1")).toBe(true)
      await flush()

      expect(modules.authApi.refresh).not.toHaveBeenCalled()
      expect(modules.authApi.logout).not.toHaveBeenCalled()
      expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
    })
  })

  it("is single-flight like the other user actions", async () => {
    let resolveRegister: (value: ApiResult<TokenPairResponse>) => void = () => {}
    vi.mocked(modules.authApi.register).mockReturnValue(
      new Promise((resolver) => {
        resolveRegister = resolver
      })
    )
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    const first = auth.register("player@mail.com", "password1")
    expect(auth.busy.value).toBe("register")
    expect(await auth.register("player@mail.com", "password1")).toBe(false)
    resolveRegister({ ok: true, data: newPair() })

    expect(await first).toBe(true)
    expect(modules.authApi.register).toHaveBeenCalledTimes(1)
  })
})

describe("useAuth requestPasswordReset", () => {
  let modules: Modules

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
    vi.mocked(modules.authApi.requestPasswordReset).mockResolvedValue(okVoid)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("calls the API with the raw email and returns true on success", async () => {
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.requestPasswordReset(" Player@Mail.com ")).toBe(true)

    expect(modules.authApi.requestPasswordReset).toHaveBeenCalledWith(" Player@Mail.com ")
    expect(auth.lastError.value).toBeNull()
    expect(auth.busy.value).toBeNull()
  })

  it("changes no session state", async () => {
    await modules.tokenStore.save(tokenSet())
    await modules.persistence.updateAuthRecord({ account: emailAccount })
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    await auth.requestPasswordReset("player@mail.com")

    expect(auth.status.value).toBe("email")
    expect(await modules.tokenStore.load()).toEqual(tokenSet())
  })

  it("maps a failure to lastError and returns false", async () => {
    vi.mocked(modules.authApi.requestPasswordReset).mockResolvedValue({
      ok: false,
      error: { kind: "offline" },
    })
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.requestPasswordReset("player@mail.com")).toBe(false)

    expect(auth.lastError.value).toBe("offline")
    expect(auth.busy.value).toBeNull()
  })

  it("makes no request when accounts are not available", async () => {
    vi.unstubAllEnvs()
    vi.stubEnv("VITE_API_BASE_URL", "")
    modules = await loadModules()
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.requestPasswordReset("player@mail.com")).toBe(false)

    expect(auth.lastError.value).toBe("disabled")
    expect(modules.authApi.requestPasswordReset).not.toHaveBeenCalled()
  })

  it("is single-flight like the other user actions", async () => {
    let resolveRequest: (value: ApiResult<void>) => void = () => {}
    vi.mocked(modules.authApi.requestPasswordReset).mockReturnValue(
      new Promise((resolver) => {
        resolveRequest = resolver
      })
    )
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    const first = auth.requestPasswordReset("player@mail.com")
    expect(auth.busy.value).toBe("reset")
    expect(await auth.requestPasswordReset("player@mail.com")).toBe(false)
    resolveRequest(okVoid)

    expect(await first).toBe(true)
    expect(modules.authApi.requestPasswordReset).toHaveBeenCalledTimes(1)
  })
})

describe("useAuth resendVerification", () => {
  let modules: Modules

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
    vi.mocked(modules.authApi.resendVerification).mockResolvedValue(okVoid)
    await modules.tokenStore.save(tokenSet())
    await modules.persistence.updateAuthRecord({ account: emailAccount })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("returns true on 204 and changes no session state", async () => {
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.resendVerification()).toBe(true)

    expect(modules.authApi.resendVerification).toHaveBeenCalledTimes(1)
    expect(auth.lastError.value).toBeNull()
    expect(auth.busy.value).toBeNull()
    expect(auth.status.value).toBe("email")
    expect(await modules.tokenStore.load()).toEqual(tokenSet())
  })

  it("returns false on RATE_LIMITED and maps it to the too-many-attempts text", async () => {
    vi.mocked(modules.authApi.resendVerification).mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 429, body: { code: "RATE_LIMITED", message: "x" } },
    })
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.resendVerification()).toBe(false)

    expect(auth.lastError.value).toBe("RATE_LIMITED")
    expect(messageFor("RATE_LIMITED")).toBe("Too many attempts. Wait a few minutes and try again.")
    expect(auth.busy.value).toBeNull()
  })

  it("is single-flight: a second call while busy returns false with one request", async () => {
    let resolveResend: (value: ApiResult<void>) => void = () => {}
    vi.mocked(modules.authApi.resendVerification).mockReturnValue(
      new Promise((resolver) => {
        resolveResend = resolver
      })
    )
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    const first = auth.resendVerification()
    const second = auth.resendVerification()
    expect(auth.busy.value).toBe("resend")
    expect(await second).toBe(false)
    resolveResend(okVoid)

    expect(await first).toBe(true)
    expect(modules.authApi.resendVerification).toHaveBeenCalledTimes(1)
  })

  it("makes no request when accounts are not available", async () => {
    vi.unstubAllEnvs()
    vi.stubEnv("VITE_API_BASE_URL", "")
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    expect(await auth.resendVerification()).toBe(false)

    expect(auth.lastError.value).toBe("disabled")
    expect(modules.authApi.resendVerification).not.toHaveBeenCalled()
  })
})

describe("useAuth signOut", () => {
  let modules: Modules

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const installWith = async (account: AccountDto | null) => {
    await modules.tokenStore.save(tokenSet({ refreshToken: "stored-refresh" }))
    await modules.persistence.updateAuthRecord({ account })
    modules.installAuth()
    await flush()
    return modules.useAuth()
  }

  it("logs out with the stored refresh token and clears the tokens and the account", async () => {
    const auth = await installWith(emailAccount)

    expect(await auth.signOut()).toBe(true)
    await flush()

    expect(modules.authApi.logout).toHaveBeenCalledTimes(1)
    expect(modules.authApi.logout).toHaveBeenCalledWith("stored-refresh")
    expect(await modules.tokenStore.load()).toBeNull()
    expect((await modules.persistence.loadAuthRecord()).account).toBeNull()
    expect(auth.account.value).toBeNull()
    expect(auth.status.value).toBe("none")
    expect(auth.busy.value).toBeNull()
  })

  it("adds nothing to the pending list on success", async () => {
    const auth = await installWith(emailAccount)

    await auth.signOut()
    await flush()

    expect(await modules.tokenStore.takePendingRevocations()).toEqual([])
  })

  it("returns and frees the screen while the logout request is still pending", async () => {
    let resolveLogout: (value: ApiResult<void>) => void = () => {}
    vi.mocked(modules.authApi.logout).mockReturnValue(
      new Promise((resolver) => {
        resolveLogout = resolver
      })
    )
    const auth = await installWith(emailAccount)

    expect(await auth.signOut()).toBe(true)

    expect(auth.status.value).toBe("none")
    expect(await modules.tokenStore.load()).toBeNull()
    expect(auth.busy.value).toBeNull()
    resolveLogout(okVoid)
  })

  it.each(["offline", "timeout", "unreachable"] as const)(
    "queues the refresh token for a later logout when the request fails with %s",
    async (kind) => {
      vi.mocked(modules.authApi.logout).mockResolvedValue({ ok: false, error: { kind } })
      const auth = await installWith(emailAccount)

      expect(await auth.signOut()).toBe(true)
      await flush()

      expect(auth.status.value).toBe("none")
      expect(await modules.tokenStore.load()).toBeNull()
      expect(await modules.tokenStore.takePendingRevocations()).toEqual(["stored-refresh"])
    }
  )

  it("does not queue the token when the server answers 401 (the session is already gone)", async () => {
    vi.mocked(modules.authApi.logout).mockResolvedValue({
      ok: false,
      error: { kind: "api", status: 401, body: { code: "SESSION_INVALID", message: "x" } },
    })
    const auth = await installWith(emailAccount)

    await auth.signOut()
    await flush()

    expect(auth.status.value).toBe("none")
    expect(await modules.tokenStore.takePendingRevocations()).toEqual([])
  })

  it("writes the cleared account record before it clears the token set (R11)", async () => {
    const auth = await installWith(emailAccount)
    const setMock = vi.mocked(modules.Preferences.set)
    const removeMock = vi.mocked(modules.Preferences.remove)
    const events: string[] = []
    const realSet = setMock.getMockImplementation()
    const realRemove = removeMock.getMockImplementation()
    onTestFinished(() => {
      if (realSet) setMock.mockImplementation(realSet)
      if (realRemove) removeMock.mockImplementation(realRemove)
    })
    setMock.mockImplementation(async (options) => {
      events.push(`set:${options.key}`)
      await realSet?.(options)
    })
    removeMock.mockImplementation(async (options) => {
      events.push(`remove:${options.key}`)
      await realRemove?.(options)
    })

    await auth.signOut()

    const recordWrite = events.indexOf("set:gem-survivor.auth.v1")
    const tokenClear = events.indexOf("remove:gem-survivor.tokens.v1")
    expect(recordWrite).toBeGreaterThanOrEqual(0)
    expect(tokenClear).toBeGreaterThan(recordWrite)
  })

  it("ignores a guest: no request, nothing cleared", async () => {
    const auth = await installWith(guestAccount)

    expect(await auth.signOut()).toBe(false)

    expect(auth.status.value).toBe("guest")
    expect(await modules.tokenStore.load()).not.toBeNull()
    expect(modules.authApi.logout).not.toHaveBeenCalled()
  })

  it("ignores a session of unknown kind: no request, nothing cleared", async () => {
    const auth = await installWith(null)
    expect(auth.status.value).toBe("unknown")

    expect(await auth.signOut()).toBe(false)

    expect(auth.status.value).toBe("unknown")
    expect(await modules.tokenStore.load()).not.toBeNull()
    expect(modules.authApi.logout).not.toHaveBeenCalled()
  })

  it("ignores a call with no session", async () => {
    modules.installAuth()
    await flush()
    const auth = modules.useAuth()

    expect(await auth.signOut()).toBe(false)

    expect(modules.authApi.logout).not.toHaveBeenCalled()
  })

  it("is single-flight like the other user actions", async () => {
    const auth = await installWith(emailAccount)
    const getMock = vi.mocked(modules.Preferences.get)
    const realGet = getMock.getMockImplementation()
    let releaseRead: () => void = () => {}
    const readHeld = new Promise<void>((resolver) => {
      releaseRead = resolver
    })
    getMock.mockImplementationOnce(async (options) => {
      await readHeld
      return (await realGet?.(options)) ?? { value: null }
    })

    const first = auth.signOut()
    expect(auth.busy.value).toBe("signOut")
    expect(await auth.signOut()).toBe(false)
    releaseRead()

    expect(await first).toBe(true)
    await flush()
    expect(modules.authApi.logout).toHaveBeenCalledTimes(1)
  })
})

describe("useAuth deleteAccount", () => {
  let modules: Modules

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const installWith = async (account: AccountDto | null) => {
    await modules.tokenStore.save(tokenSet({ refreshToken: "stored-refresh" }))
    await modules.persistence.updateAuthRecord({ account })
    modules.installAuth()
    await flush()
    return modules.useAuth()
  }

  const invalidCredentials = {
    ok: false as const,
    error: {
      kind: "api" as const,
      status: 401,
      body: { code: "INVALID_CREDENTIALS" as const, message: "x" },
    },
  }

  it("sends the password and, on 204, clears the tokens and the account", async () => {
    const auth = await installWith(emailAccount)
    // Offline, so the new guest (covered in its own describe) does not change what is checked here.
    setOnline(false)

    expect(await auth.deleteAccount("password1")).toBe(true)

    expect(modules.authApi.deleteAccount).toHaveBeenCalledTimes(1)
    expect(modules.authApi.deleteAccount).toHaveBeenCalledWith({ password: "password1" })
    expect(await modules.tokenStore.load()).toBeNull()
    expect((await modules.persistence.loadAuthRecord()).account).toBeNull()
    expect(auth.account.value).toBeNull()
    expect(auth.status.value).toBe("none")
    expect(auth.busy.value).toBeNull()
    expect(auth.lastError.value).toBeNull()
  })

  it("sends an empty body for a guest", async () => {
    const auth = await installWith(guestAccount)

    expect(await auth.deleteAccount()).toBe(true)

    expect(modules.authApi.deleteAccount).toHaveBeenCalledWith({})
    expect(auth.status.value).toBe("none")
  })

  it("keeps the session and sets lastError on INVALID_CREDENTIALS", async () => {
    vi.mocked(modules.authApi.deleteAccount).mockResolvedValue(invalidCredentials)
    const auth = await installWith(emailAccount)
    const tokensBefore = await modules.tokenStore.load()

    expect(await auth.deleteAccount("wrong-password")).toBe(false)

    expect(auth.lastError.value).toBe("INVALID_CREDENTIALS")
    expect(auth.status.value).toBe("email")
    expect(auth.account.value).toEqual(emailAccount)
    expect(await modules.tokenStore.load()).toEqual(tokensBefore)
  })

  it.each(["offline", "timeout", "unreachable"] as const)(
    "keeps the session when the request fails with %s",
    async (kind) => {
      vi.mocked(modules.authApi.deleteAccount).mockResolvedValue({ ok: false, error: { kind } })
      const auth = await installWith(emailAccount)

      expect(await auth.deleteAccount("password1")).toBe(false)

      expect(auth.lastError.value).toBe(kind)
      expect(auth.status.value).toBe("email")
      expect(await modules.tokenStore.load()).not.toBeNull()
    }
  )

  it("ends the session through onSessionEnded when it already ended elsewhere (FR-019)", async () => {
    const auth = await installWith(emailAccount)
    vi.mocked(modules.authApi.deleteAccount).mockImplementation(async () => {
      // What the API layer does on a 401 SESSION_INVALID: clear its set, then call back.
      await modules.tokenStore.clear()
      modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
      return {
        ok: false,
        error: {
          kind: "api",
          status: 401,
          body: { code: "SESSION_INVALID", message: "x" },
        },
      }
    })

    expect(await auth.deleteAccount("password1")).toBe(false)
    await flush()

    expect(auth.status.value).toBe("none")
    expect(auth.account.value).toBeNull()
    expect(await modules.tokenStore.load()).toBeNull()
  })

  it("writes the cleared account record before it clears the token set (R11)", async () => {
    const auth = await installWith(emailAccount)
    const setMock = vi.mocked(modules.Preferences.set)
    const removeMock = vi.mocked(modules.Preferences.remove)
    const events: string[] = []
    const realSet = setMock.getMockImplementation()
    const realRemove = removeMock.getMockImplementation()
    onTestFinished(() => {
      if (realSet) setMock.mockImplementation(realSet)
      if (realRemove) removeMock.mockImplementation(realRemove)
    })
    setMock.mockImplementation(async (options) => {
      events.push(`set:${options.key}`)
      await realSet?.(options)
    })
    removeMock.mockImplementation(async (options) => {
      events.push(`remove:${options.key}`)
      await realRemove?.(options)
    })

    await auth.deleteAccount("password1")

    const recordWrite = events.indexOf("set:gem-survivor.auth.v1")
    const tokenClear = events.indexOf("remove:gem-survivor.tokens.v1")
    expect(recordWrite).toBeGreaterThanOrEqual(0)
    expect(tokenClear).toBeGreaterThan(recordWrite)
  })

  it("does nothing without a session", async () => {
    modules.installAuth()
    await flush()
    const auth = modules.useAuth()

    expect(await auth.deleteAccount()).toBe(false)

    expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
  })

  it("sets disabled and makes no request when accounts are unavailable", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "")
    modules = await loadModules()
    const auth = await installWith(emailAccount)

    expect(await auth.deleteAccount("password1")).toBe(false)

    expect(auth.lastError.value).toBe("disabled")
    expect(modules.authApi.deleteAccount).not.toHaveBeenCalled()
  })

  it("is single-flight like the other user actions", async () => {
    let resolveDelete: (value: ApiResult<void>) => void = () => {}
    vi.mocked(modules.authApi.deleteAccount).mockReturnValue(
      new Promise((resolver) => {
        resolveDelete = resolver
      })
    )
    const auth = await installWith(emailAccount)

    const first = auth.deleteAccount("password1")
    await flush()
    expect(auth.busy.value).toBe("delete")
    expect(await auth.deleteAccount("password1")).toBe(false)
    resolveDelete(okVoid)

    expect(await first).toBe(true)
    expect(modules.authApi.deleteAccount).toHaveBeenCalledTimes(1)
  })
})

describe("useAuth verification re-checks (FR-015a)", () => {
  let modules: Modules
  const unverifiedAccount: AccountDto = { ...emailAccount, emailVerified: false }
  const verifiedAccount: AccountDto = { ...emailAccount, emailVerified: true }

  const setVisibility = (state: "visible" | "hidden") => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: state })
  }
  const becomeVisible = () => {
    setVisibility("visible")
    document.dispatchEvent(new Event("visibilitychange"))
  }
  const focusWindow = () => window.dispatchEvent(new Event("focus"))

  // Installs with the given cached account, waits for the launch refresh, then clears its call.
  const installWith = async (account: AccountDto | null, withTokens = true) => {
    await modules.persistence.updateAuthRecord({ account })
    if (withTokens) await modules.tokenStore.save(tokenSet())
    const dispose = modules.installAuth()
    await flush()
    vi.mocked(modules.authApi.fetchMe).mockClear()
    vi.setSystemTime(Date.now() + 10_000)
    return dispose
  }

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    vi.useFakeTimers({ toFake: ["Date"] })
    setVisibility("visible")
    modules = await loadModules()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    Reflect.deleteProperty(document, "visibilityState")
  })

  it("re-checks once on visibilitychange to visible for an unverified email account", async () => {
    await installWith(unverifiedAccount)

    becomeVisible()
    await flush()

    expect(modules.authApi.fetchMe).toHaveBeenCalledTimes(1)
  })

  it("re-checks once on window focus for an unverified email account", async () => {
    await installWith(unverifiedAccount)

    focusWindow()
    await flush()

    expect(modules.authApi.fetchMe).toHaveBeenCalledTimes(1)
  })

  it("shows the account as verified after the re-check returns it", async () => {
    vi.mocked(modules.authApi.fetchMe).mockResolvedValue({
      ok: true,
      data: { account: verifiedAccount },
    })
    const auth = modules.useAuth()
    await installWith(unverifiedAccount)

    focusWindow()
    await flush()

    expect(auth.account.value?.emailVerified).toBe(true)
    expect(auth.lastError.value).toBeNull()
    expect(auth.busy.value).toBeNull()
  })

  it("never re-checks for a verified email account", async () => {
    await installWith(verifiedAccount)

    becomeVisible()
    focusWindow()
    await flush()

    expect(modules.authApi.fetchMe).not.toHaveBeenCalled()
  })

  it("never re-checks for a guest", async () => {
    await installWith(guestAccount)

    becomeVisible()
    focusWindow()
    await flush()

    expect(modules.authApi.fetchMe).not.toHaveBeenCalled()
  })

  it("never re-checks without an account", async () => {
    await installWith(null, false)

    becomeVisible()
    focusWindow()
    await flush()

    expect(modules.authApi.fetchMe).not.toHaveBeenCalled()
  })

  it("does not re-check while the document is hidden", async () => {
    await installWith(unverifiedAccount)

    setVisibility("hidden")
    document.dispatchEvent(new Event("visibilitychange"))
    focusWindow()
    await flush()

    expect(modules.authApi.fetchMe).not.toHaveBeenCalled()
  })

  it("makes one call for two events within 3 seconds and another after 3 seconds", async () => {
    await installWith(unverifiedAccount)

    becomeVisible()
    vi.setSystemTime(Date.now() + 2_900)
    focusWindow()
    await flush()
    expect(modules.authApi.fetchMe).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 200)
    focusWindow()
    await flush()
    expect(modules.authApi.fetchMe).toHaveBeenCalledTimes(2)
  })

  it("ignores failures silently", async () => {
    const auth = modules.useAuth()
    await installWith(unverifiedAccount)

    focusWindow()
    await flush()

    expect(modules.authApi.fetchMe).toHaveBeenCalledTimes(1)
    expect(auth.lastError.value).toBeNull()
    expect(auth.busy.value).toBeNull()
    expect(auth.status.value).toBe("email")
  })

  it("does not re-check before initialization has finished", async () => {
    const firstDispose = await installWith(unverifiedAccount)
    firstDispose()
    // A new install resets `ready` while the cached unverified account stays in memory.
    modules.installAuth()
    vi.mocked(modules.authApi.fetchMe).mockClear()
    vi.setSystemTime(Date.now() + 10_000)

    becomeVisible()
    focusWindow()
    await flush()

    // Only the launch refresh runs; without the `ready` guard the events would add a second call.
    expect(modules.authApi.fetchMe).toHaveBeenCalledTimes(1)
  })

  it("does not re-check when no server is configured", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "")
    modules = await loadModules()
    await installWith(unverifiedAccount)

    becomeVisible()
    focusWindow()
    await flush()

    expect(modules.useAuth().available.value).toBe(false)
    expect(modules.authApi.fetchMe).not.toHaveBeenCalled()
  })

  it("triggers nothing after the uninstall function runs", async () => {
    const dispose = await installWith(unverifiedAccount)

    dispose()
    becomeVisible()
    focusWindow()
    await flush()

    expect(modules.authApi.fetchMe).not.toHaveBeenCalled()
  })
})

// Feature 007 T027 (FR-021, FR-023). The player's progress belongs to the account, so any change of
// the session clears the game state at once and the new account's state is fetched. The three old
// "leaves the game save identical" cases (signIn, signOut, deleteAccount) are deleted with the
// local save they guarded: "SaveFileV1 retired (constitution II transition, fresh start)".
describe("useAuth game state on account change", () => {
  let modules: Modules

  const stateOf = (gold: number): { ok: true; data: PlayerStateDto } => ({
    ok: true,
    data: {
      gold,
      materials: {},
      diamonds: 0,
      bestStageTimeMs: 0,
      selectedHeroId: "warrior",
      selectedStageId: toStageId("stage_1"),
      selectedDifficulty: "normal",
      unlockedStages: [toStageId("stage_1")],
      heroProgression: {},
      skillTree: {},
      inventory: [],
      heroEquipment: {},
      activeRunRef: null,
      hasProgress: gold > 0,
      version: 1,
    },
  })
  const pairFor = (account: AccountDto): TokenPairResponse => ({
    accessToken: "access-new",
    accessTokenExpiresIn: 600,
    refreshToken: "refresh-new",
    account,
  })
  const secondAccount: AccountDto = { ...emailAccount, id: "account-2" }

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const installSignedIn = async (account: AccountDto) => {
    await modules.tokenStore.save(tokenSet())
    await modules.persistence.updateAuthRecord({ account })
    modules.installAuth()
    await flush()
    return modules.useAuth()
  }

  /** The game state of the signed-in account, as if it was loaded already. */
  const seedLoadedState = (gold: number) => {
    modules.gameState.applyServerState(stateOf(gold).data)
  }

  it("clears the state and then fetches the new account's state when a session is stored", async () => {
    const seen: Array<{ gold: number; ready: boolean }> = []
    modules.getPlayerState.mockImplementation(async () => {
      const game = modules.gameState.useGameState()
      seen.push({ gold: game.state.gold, ready: game.isReady.value })
      return stateOf(77)
    })
    vi.mocked(modules.authApi.login).mockResolvedValue({ ok: true, data: pairFor(secondAccount) })
    const auth = await installSignedIn(guestAccount)
    seedLoadedState(500)

    await auth.signIn("player@mail.com", "password1")
    await flush()

    // The old account's state was already gone when the request left.
    expect(seen).toEqual([{ gold: 0, ready: false }])
    const game = modules.gameState.useGameState()
    expect(game.state.gold).toBe(77)
    expect(game.isReady.value).toBe(true)
  })

  it("fetches the state of a new guest", async () => {
    modules.getPlayerState.mockResolvedValue(stateOf(0))
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({
      ok: true,
      data: pairFor(guestAccount),
    })
    const auth = modules.useAuth()
    modules.installAuth()
    await flush()

    await auth.continueAsGuest()
    await flush()

    expect(modules.getPlayerState).toHaveBeenCalledTimes(1)
    expect(modules.gameState.useGameState().isReady.value).toBe(true)
  })

  it("clears the state when the player signs out, and fetches nothing", async () => {
    const auth = await installSignedIn(emailAccount)
    seedLoadedState(500)

    await auth.signOut()
    await flush()

    const game = modules.gameState.useGameState()
    expect(game.state.gold).toBe(0)
    expect(game.isReady.value).toBe(false)
    expect(modules.getPlayerState).not.toHaveBeenCalled()
  })

  it("clears the state when the account is deleted, and fetches nothing", async () => {
    const auth = await installSignedIn(emailAccount)
    seedLoadedState(500)

    await auth.deleteAccount("password1")
    await flush()

    expect(modules.gameState.useGameState().state.gold).toBe(0)
    expect(modules.getPlayerState).not.toHaveBeenCalled()
  })

  it("clears the state when the session ends on its own (401 SESSION_INVALID)", async () => {
    await installSignedIn(emailAccount)
    seedLoadedState(500)
    const { onSessionEnded } = modules.configureApi.mock.calls[0][0]
    await modules.tokenStore.clear()

    onSessionEnded("SESSION_INVALID")
    await flush()

    expect(modules.gameState.useGameState().state.gold).toBe(0)
    expect(modules.gameState.useGameState().isReady.value).toBe(false)
  })

  it("does not clear the state when a guest becomes an email account (same account)", async () => {
    vi.mocked(modules.authApi.upgrade).mockResolvedValue({
      ok: true,
      data: { accessToken: "upgraded", accessTokenExpiresIn: 600, account: emailAccount },
    })
    const auth = await installSignedIn(guestAccount)
    seedLoadedState(500)

    await auth.upgrade("player@mail.com", "password1")
    await flush()

    expect(modules.gameState.useGameState().state.gold).toBe(500)
    expect(modules.getPlayerState).not.toHaveBeenCalled()
  })

  it("drops a late answer that belongs to the account before the change", async () => {
    let answerFirst: (value: ReturnType<typeof stateOf>) => void = () => undefined
    modules.getPlayerState
      .mockReturnValueOnce(
        new Promise<ReturnType<typeof stateOf>>((resolve) => {
          answerFirst = resolve
        })
      )
      .mockResolvedValueOnce(stateOf(22))
    vi.mocked(modules.authApi.login).mockResolvedValue({ ok: true, data: pairFor(secondAccount) })
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({
      ok: true,
      data: pairFor({ ...guestAccount, id: "account-3" }),
    })
    const auth = await installSignedIn(guestAccount)

    // Signing in starts a fetch for account 2 that is slow. Signing out and starting a guest
    // changes the account again; the guest's fetch answers first.
    await auth.signIn("player@mail.com", "password1")
    await auth.signOut()
    await auth.continueAsGuest()
    await flush()
    answerFirst(stateOf(999))
    await flush()

    const game = modules.gameState.useGameState()
    expect(game.state.gold).toBe(22)
  })
})

// ─── Feature 007 T045 (Story 4, FR-019, FR-019a, FR-021, research R11) ───────

describe("useAuth automatic guest (FR-019)", () => {
  let modules: Modules

  const guestPair = (overrides: Partial<TokenPairResponse> = {}): TokenPairResponse => ({
    accessToken: "guest-access",
    accessTokenExpiresIn: 600,
    refreshToken: "guest-refresh",
    account: guestAccount,
    ...overrides,
  })
  const rateLimited = {
    ok: false as const,
    error: {
      kind: "api" as const,
      status: 429,
      body: { code: "RATE_LIMITED" as const, message: "raw" },
    },
  }
  const serverError = {
    ok: false as const,
    error: {
      kind: "api" as const,
      status: 500,
      body: { code: "INTERNAL" as const, message: "raw" },
    },
  }

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({ ok: true, data: guestPair() })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const installSignedIn = async (account: AccountDto) => {
    await modules.tokenStore.save(tokenSet({ refreshToken: "stored-refresh" }))
    await modules.persistence.updateAuthRecord({ account })
    modules.installAuth()
    await flush()
    return modules.useAuth()
  }

  it("creates a guest by itself on install when there is no session and the device is online", async () => {
    modules.installAuth()
    await flush()
    const auth = modules.useAuth()

    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(1)
    expect(auth.status.value).toBe("guest")
    expect(auth.account.value).toEqual(guestAccount)
    expect((await modules.tokenStore.load())?.refreshToken).toBe("guest-refresh")
    expect(auth.lastError.value).toBeNull()
  })

  it("creates nothing while the device is offline, and creates the guest when it comes online", async () => {
    setOnline(false)
    modules.installAuth()
    await flush()

    expect(modules.authApi.createGuest).not.toHaveBeenCalled()
    expect(modules.useAuth().status.value).toBe("none")

    setOnline(true)
    window.dispatchEvent(new Event("online"))
    await flush()

    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(1)
    expect(modules.useAuth().status.value).toBe("guest")
  })

  it("is single flight: the install and an online event together create one guest", async () => {
    let finishCreate: (value: ApiResult<TokenPairResponse>) => void = () => undefined
    vi.mocked(modules.authApi.createGuest).mockReturnValue(
      new Promise((resolve) => {
        finishCreate = resolve
      })
    )
    modules.installAuth()
    await flush()
    window.dispatchEvent(new Event("online"))
    await flush()

    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(1)
    finishCreate({ ok: true, data: guestPair() })
    await flush()
    expect(modules.useAuth().status.value).toBe("guest")
  })

  it("keeps a session another tab stored meanwhile and deletes the new guest (storage re-check)", async () => {
    const otherTabSet = tokenSet({ refreshToken: "other-tab-refresh" })
    vi.mocked(modules.authApi.createGuest).mockImplementation(async () => {
      await modules.tokenStore.save(otherTabSet)
      return { ok: true, data: guestPair() }
    })
    modules.installAuth()
    await flush()

    expect(modules.authApi.deleteAccount).toHaveBeenCalledTimes(1)
    expect(vi.mocked(modules.authApi.deleteAccount).mock.calls[0][1]).toEqual({
      accessToken: "guest-access",
    })
    expect(await modules.tokenStore.load()).toEqual(otherTabSet)
  })

  it("creates nothing when no server is configured", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "")
    modules = await loadModules()
    modules.installAuth()
    await flush()

    expect(modules.authApi.createGuest).not.toHaveBeenCalled()
  })

  it("creates a guest after signing out of an email account", async () => {
    const auth = await installSignedIn(emailAccount)
    expect(modules.authApi.createGuest).not.toHaveBeenCalled()

    expect(await auth.signOut()).toBe(true)
    await flush()

    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(1)
    expect(auth.status.value).toBe("guest")
  })

  it.each([
    ["a guest", guestAccount],
    ["an email account", emailAccount],
  ])("creates a new guest after deleting %s", async (_label, account) => {
    const auth = await installSignedIn(account)
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({
      ok: true,
      data: guestPair({ account: { ...guestAccount, id: "account-new" } }),
    })

    expect(await auth.deleteAccount(account.kind === "email" ? "password1" : undefined)).toBe(true)
    await flush()

    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(1)
    expect(auth.account.value?.id).toBe("account-new")
    expect(auth.status.value).toBe("guest")
  })

  it.each(["SESSION_INVALID", "SESSION_EXPIRED"] as const)(
    "does not create a guest when a guest session ends (%s): the player chooses",
    async (code) => {
      await installSignedIn(guestAccount)
      await modules.tokenStore.clear() // the API layer clears its set before calling back
      modules.configureApi.mock.calls[0][0].onSessionEnded(code)
      await flush()

      expect(modules.useAuth().endedReason.value).toBe("guest")
      expect(modules.authApi.createGuest).not.toHaveBeenCalled()
      window.dispatchEvent(new Event("online"))
      await flush()
      expect(modules.authApi.createGuest).not.toHaveBeenCalled()
    }
  )

  it("Continue as a new guest after a guest session ended creates the guest and clears the reason", async () => {
    await modules.persistence.updateAuthRecord({ endedReason: "guest" })
    modules.installAuth()
    await flush()

    expect(await modules.useAuth().continueAsGuest()).toBe(true)

    expect(modules.useAuth().status.value).toBe("guest")
    expect(modules.useAuth().endedReason.value).toBeNull()
  })

  describe("a session adopted from another tab while a run waits for its session", () => {
    const otherTabAccount: AccountDto = { ...guestAccount, id: "account-other-tab" }

    const adoptOtherTab = async (account: AccountDto) => {
      endedSessionRunAccountIdMock.mockReturnValue(guestAccount.id)
      vi.mocked(modules.authApi.createGuest).mockImplementation(async () => {
        await modules.persistence.updateAuthRecord({ account })
        await modules.tokenStore.save(tokenSet({ refreshToken: "other-tab-refresh" }))
        return { ok: true, data: guestPair() }
      })
      modules.installAuth()
      await flush()
      await modules.useAuth().continueAsGuest()
      await flush()
    }

    it("abandons the paused run when the adopted session is another account", async () => {
      await adoptOtherTab(otherTabAccount)

      expect(abandonForAccountSwitchMock).toHaveBeenCalledTimes(1)
      expect(resumeRunAfterSignInMock).not.toHaveBeenCalled()
      expect(modules.useAuth().status.value).toBe("guest")
    })

    it("resumes the paused run when the adopted session is the same account", async () => {
      await adoptOtherTab(guestAccount)

      expect(resumeRunAfterSignInMock).toHaveBeenCalledTimes(1)
      expect(abandonForAccountSwitchMock).not.toHaveBeenCalled()
    })

    it("resumes the run after the state epoch moved, so the run keeps pinging", async () => {
      const epochAtResume: number[] = []
      resumeRunAfterSignInMock.mockImplementation(() => {
        epochAtResume.push(modules.gameState.getStateEpoch())
      })
      const epochBefore = modules.gameState.getStateEpoch()

      await adoptOtherTab(guestAccount)

      expect(epochAtResume).toHaveLength(1)
      expect(epochAtResume[0]).toBeGreaterThan(epochBefore)
      expect(modules.gameState.getStateEpoch()).toBe(epochAtResume[0])
    })
  })

  it("does not create a guest after an email session expired: it waits for the player's choice", async () => {
    await installSignedIn(emailAccount)
    await modules.tokenStore.clear() // the API layer clears its set before calling back
    modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_EXPIRED")
    await flush()
    const auth = modules.useAuth()

    expect(auth.endedReason.value).toBe("expired")
    expect(auth.status.value).toBe("none")
    expect(modules.authApi.createGuest).not.toHaveBeenCalled()

    window.dispatchEvent(new Event("online"))
    await flush()
    expect(modules.authApi.createGuest).not.toHaveBeenCalled()
  })

  it("does not create a guest after an email session ended with SESSION_INVALID outside a run", async () => {
    await installSignedIn(emailAccount)
    await modules.tokenStore.clear() // the API layer clears its set before calling back
    modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
    await flush()
    const auth = modules.useAuth()

    expect(auth.endedReason.value).toBe("invalid")
    expect(auth.status.value).toBe("none")
    expect(modules.authApi.createGuest).not.toHaveBeenCalled()

    window.dispatchEvent(new Event("online"))
    await flush()
    expect(modules.authApi.createGuest).not.toHaveBeenCalled()
  })

  it("does not create a guest on install while an invalid reason is stored", async () => {
    await modules.persistence.updateAuthRecord({ endedReason: "invalid" })
    modules.installAuth()
    await flush()

    expect(modules.authApi.createGuest).not.toHaveBeenCalled()
  })

  it("does not create a guest on install while an expired reason is stored", async () => {
    await modules.persistence.updateAuthRecord({ endedReason: "expired" })
    modules.installAuth()
    await flush()

    expect(modules.authApi.createGuest).not.toHaveBeenCalled()
    expect(modules.useAuth().status.value).toBe("none")
  })

  it("Continue as a new guest after an expired session creates the guest", async () => {
    await modules.persistence.updateAuthRecord({ endedReason: "expired" })
    modules.installAuth()
    await flush()

    expect(await modules.useAuth().continueAsGuest()).toBe(true)

    expect(modules.useAuth().status.value).toBe("guest")
    expect(modules.useAuth().endedReason.value).toBeNull()
  })

  it("a 429 on automatic creation leaves RATE_LIMITED for the connection screen, and does not loop", async () => {
    vi.mocked(modules.authApi.createGuest).mockResolvedValue(rateLimited)
    modules.installAuth()
    await flush()
    window.dispatchEvent(new Event("focus"))
    await flush()
    const auth = modules.useAuth()

    expect(auth.status.value).toBe("none")
    expect(auth.lastError.value).toBe("RATE_LIMITED")
    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(1)
  })

  it("after a 429, going offline and back online does not try again; Retry still works (T078)", async () => {
    vi.mocked(modules.authApi.createGuest).mockResolvedValue(rateLimited)
    modules.installAuth()
    await flush()
    const auth = modules.useAuth()
    expect(auth.lastError.value).toBe("RATE_LIMITED")

    setOnline(false)
    window.dispatchEvent(new Event("offline"))
    setOnline(true)
    window.dispatchEvent(new Event("online"))
    await flush()

    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(1)
    expect(auth.lastError.value).toBe("RATE_LIMITED")

    vi.mocked(modules.authApi.createGuest).mockResolvedValue({ ok: true, data: guestPair() })
    expect(await auth.continueAsGuest()).toBe(true)
    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(2)
  })

  it("reports the guest creation result to the connection status (T078)", async () => {
    const { useConnection } = await import("@/composables/useConnection")
    const connection = useConnection()
    connection.reportResult({ ok: true, data: {} })
    vi.mocked(modules.authApi.createGuest).mockResolvedValue(unreachable)
    modules.installAuth()
    await flush()

    expect(connection.status.value).toBe("server-unreachable")

    // The state load after the new session answers too, so it must not report a failure.
    modules.getPlayerState.mockResolvedValue({ ok: true, data: buildPlayerStateDto() })
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({ ok: true, data: guestPair() })
    await modules.useAuth().continueAsGuest()
    await flush()

    expect(connection.status.value).toBe("online")
  })

  it("any other failure (500) leaves the error and no session, with no automatic second try", async () => {
    vi.mocked(modules.authApi.createGuest).mockResolvedValue(serverError)
    modules.installAuth()
    await flush()
    const auth = modules.useAuth()

    expect(auth.status.value).toBe("none")
    expect(auth.lastError.value).toBe("INTERNAL")
    expect(modules.authApi.createGuest).toHaveBeenCalledTimes(1)

    // The screen's Retry calls continueAsGuest again.
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({ ok: true, data: guestPair() })
    expect(await auth.continueAsGuest()).toBe(true)
    expect(auth.status.value).toBe("guest")
  })

  it("does not create a guest while a run is paused for an ended session", async () => {
    await installSignedIn(guestAccount)
    pauseRunForEndedSessionMock.mockReturnValue(true)
    endedSessionRunAccountIdMock.mockReturnValue(guestAccount.id)
    await modules.tokenStore.clear()
    modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_INVALID")
    await flush()

    expect(modules.authApi.createGuest).not.toHaveBeenCalled()
    expect(modules.useAuth().status.value).toBe("none")
  })
})

describe("useAuth session ended during a run (T039 path, contracts/client-state.md)", () => {
  let modules: Modules

  const signedInAs = (account: AccountDto): TokenPairResponse => ({
    accessToken: "signed-in-access",
    accessTokenExpiresIn: 600,
    refreshToken: "signed-in-refresh",
    account,
  })

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
    abandonForAccountSwitchMock.mockReset()
    abandonForAccountSwitchMock.mockResolvedValue(undefined)
    vi.mocked(modules.authApi.refresh).mockResolvedValue(unreachable)
    await modules.tokenStore.save(tokenSet())
    await modules.persistence.updateAuthRecord({ account: emailAccount })
    modules.installAuth()
    await flush()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const endSessionDuringRun = async (code: "SESSION_EXPIRED" | "SESSION_INVALID") => {
    pauseRunForEndedSessionMock.mockImplementation(() => {
      endedSessionRunAccountIdMock.mockReturnValue(emailAccount.id)
      return true
    })
    await modules.tokenStore.clear() // the API layer clears its set before calling back
    modules.configureApi.mock.calls[0][0].onSessionEnded(code)
    await flush()
  }

  it("pauses the run when the session ends, and shows the account as signed out", async () => {
    await endSessionDuringRun("SESSION_EXPIRED")

    expect(pauseRunForEndedSessionMock).toHaveBeenCalledTimes(1)
    expect(modules.useAuth().status.value).toBe("none")
    expect(modules.useAuth().endedReason.value).toBe("expired")
    expect(modules.authApi.createGuest).not.toHaveBeenCalled()
  })

  it("does not pause the run when a newer session was stored meanwhile", async () => {
    await modules.tokenStore.save(tokenSet({ refreshToken: "refresh-newer" }))
    modules.configureApi.mock.calls[0][0].onSessionEnded("SESSION_EXPIRED")
    await flush()

    expect(pauseRunForEndedSessionMock).not.toHaveBeenCalled()
  })

  it("signing back in to the same account resumes the run and abandons nothing", async () => {
    vi.mocked(modules.authApi.login).mockResolvedValue({ ok: true, data: signedInAs(emailAccount) })
    await endSessionDuringRun("SESSION_EXPIRED")

    expect(await modules.useAuth().signIn("player@mail.com", "password1")).toBe(true)

    expect(resumeRunAfterSignInMock).toHaveBeenCalledTimes(1)
    expect(abandonForAccountSwitchMock).not.toHaveBeenCalled()
    expect(modules.useAuth().account.value?.id).toBe(emailAccount.id)
  })

  it("signing in to another account takes the account-switch path and does not resume", async () => {
    const other: AccountDto = { ...emailAccount, id: "account-2", email: "other@mail.com" }
    vi.mocked(modules.authApi.login).mockResolvedValue({ ok: true, data: signedInAs(other) })
    await endSessionDuringRun("SESSION_EXPIRED")

    expect(await modules.useAuth().signIn("other@mail.com", "password1")).toBe(true)

    expect(abandonForAccountSwitchMock).toHaveBeenCalledTimes(1)
    expect(resumeRunAfterSignInMock).not.toHaveBeenCalled()
    expect(modules.useAuth().account.value?.id).toBe("account-2")
  })

  it("Continue as a new guest takes the account-switch path and does not resume", async () => {
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({
      ok: true,
      data: signedInAs({ ...guestAccount, id: "account-guest-2" }),
    })
    await endSessionDuringRun("SESSION_EXPIRED")

    expect(await modules.useAuth().continueAsGuest()).toBe(true)

    expect(abandonForAccountSwitchMock).toHaveBeenCalledTimes(1)
    expect(resumeRunAfterSignInMock).not.toHaveBeenCalled()
  })

  it("a guest session that ends during a run is a guest reason, and a new guest abandons the run", async () => {
    await modules.persistence.updateAuthRecord({ account: guestAccount })
    modules.installAuth()
    await flush()
    pauseRunForEndedSessionMock.mockImplementation(() => {
      endedSessionRunAccountIdMock.mockReturnValue(guestAccount.id)
      return true
    })
    vi.mocked(modules.authApi.createGuest).mockResolvedValue({
      ok: true,
      data: signedInAs({ ...guestAccount, id: "account-guest-2" }),
    })
    await modules.tokenStore.clear()
    modules.configureApi.mock.calls[modules.configureApi.mock.calls.length - 1][0].onSessionEnded(
      "SESSION_INVALID"
    )
    await flush()

    expect(modules.useAuth().endedReason.value).toBe("guest")
    expect(await modules.useAuth().continueAsGuest()).toBe(true)

    expect(abandonForAccountSwitchMock).toHaveBeenCalledTimes(1)
    expect(resumeRunAfterSignInMock).not.toHaveBeenCalled()
  })

  it("abandons the run before the new account's state is requested", async () => {
    vi.mocked(modules.authApi.login).mockResolvedValue({
      ok: true,
      data: signedInAs({ ...emailAccount, id: "account-2" }),
    })
    const events: string[] = []
    abandonForAccountSwitchMock.mockImplementation(async () => {
      events.push("abandon")
    })
    modules.getPlayerState.mockImplementation(async () => {
      events.push("state")
      return unreachable
    })
    await endSessionDuringRun("SESSION_EXPIRED")

    await modules.useAuth().signIn("other@mail.com", "password1")
    await flush()

    expect(events.indexOf("abandon")).toBeGreaterThanOrEqual(0)
    expect(events.indexOf("abandon")).toBeLessThan(events.indexOf("state"))
  })
})

describe("useAuth FR-019a progress decision and the guest reminder flag", () => {
  let modules: Modules

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const installWith = async (account: AccountDto | null) => {
    if (account !== null) await modules.tokenStore.save(tokenSet())
    await modules.persistence.updateAuthRecord({ account })
    modules.installAuth()
    await flush()
    return modules.useAuth()
  }

  it("uses the account's value when the state is not loaded", async () => {
    const auth = await installWith({ ...guestAccount, hasProgress: false })
    expect(auth.hasProgress.value).toBe(false)
  })

  it("treats an unknown value (no account, state not loaded) as true", async () => {
    const auth = await installWith(null)
    expect(auth.hasProgress.value).toBe(true)
  })

  it("prefers the newest value from the game state over the account's", async () => {
    const auth = await installWith({ ...guestAccount, hasProgress: false })
    // A guest that just finished a run: the state says true, the cached account still false.
    modules.gameState.applyServerState(buildPlayerStateDto({ hasProgress: true }))
    expect(auth.hasProgress.value).toBe(true)
  })

  it("follows the state down as well: a known false state wins over a stale true account", async () => {
    const auth = await installWith({ ...guestAccount, hasProgress: true })
    modules.gameState.applyServerState(buildPlayerStateDto({ hasProgress: false }))
    expect(auth.hasProgress.value).toBe(false)
  })

  it("guestReminderSeen defaults to false and dismissGuestReminder persists it", async () => {
    const auth = await installWith(guestAccount)
    expect(auth.guestReminderSeen.value).toBe(false)

    expect(await auth.dismissGuestReminder()).toBe(true)

    expect(auth.guestReminderSeen.value).toBe(true)
    expect((await modules.persistence.loadAuthRecord()).guestReminderSeen).toBe(true)
  })

  it("restores guestReminderSeen from the record at install", async () => {
    await modules.persistence.updateAuthRecord({ guestReminderSeen: true })
    const auth = await installWith(guestAccount)
    expect(auth.guestReminderSeen.value).toBe(true)
  })

  it("no longer has the welcome screen's flag or action (FR-019)", async () => {
    const auth = await installWith(guestAccount)
    expect("welcomeSeen" in auth).toBe(false)
    expect("dismissWelcome" in auth).toBe(false)
  })
})

// Feature 024 T007 (contracts/admin-ui.md "Behaviour"): the admin panel's state belongs to the
// signed-in account, so it is reset where the game state is cleared.
describe("useAuth resets the admin panel when the account changes (feature 024)", () => {
  let modules: Modules
  let adminApi: typeof AdminApiModule
  let useAdmin: typeof UseAdmin

  const accountBPair: TokenPairResponse = {
    accessToken: "b-access",
    accessTokenExpiresIn: 600,
    refreshToken: "b-refresh",
    account: { ...emailAccount, id: "account-b" },
  }
  const playerView = {
    account: { id: "player-1", kind: "email", email: "p@mail.com" },
    gold: 1,
    diamonds: 1,
    materials: {},
    items: [],
    version: 1,
  } as unknown as AdminPlayerView

  beforeEach(async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    modules = await loadModules()
    adminApi = await import("@/api/admin")
    useAdmin = (await import("@/composables/useAdmin")).useAdmin
    abandonForAccountSwitchMock.mockReset()
    abandonForAccountSwitchMock.mockResolvedValue(undefined)
    vi.mocked(modules.authApi.refresh).mockResolvedValue(unreachable)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const installWith = async (account: AccountDto) => {
    await modules.tokenStore.save(tokenSet({ refreshToken: "previous-refresh" }))
    await modules.persistence.updateAuthRecord({ account })
    modules.installAuth()
    await flush()
    return modules.useAuth()
  }

  it("signing in to another account clears the entry, the view and the panel, then asks again", async () => {
    // Account A is an admin who found a player; account B is not an admin.
    vi.mocked(adminApi.getAdminStatus).mockResolvedValueOnce({ ok: true, data: { isAdmin: true } })
    vi.mocked(adminApi.findPlayer).mockResolvedValue({ ok: true, data: playerView })
    vi.mocked(modules.authApi.login).mockResolvedValue({ ok: true, data: accountBPair })
    const auth = await installWith(emailAccount)
    const admin = useAdmin()
    await admin.refreshStatus()
    admin.openAdminView()
    await admin.find("p@mail.com")
    expect(admin.isAdmin.value).toBe(true)
    expect(admin.view.value).not.toBeNull()
    vi.mocked(adminApi.getAdminStatus).mockResolvedValue({ ok: true, data: { isAdmin: false } })
    vi.mocked(adminApi.getAdminStatus).mockClear()

    expect(await auth.signIn("b@mail.com", "password1")).toBe(true)

    expect(admin.isAdmin.value).toBe(false)
    expect(admin.view.value).toBeNull()
    expect(admin.adminViewOpen.value).toBe(false)
    await vi.waitFor(() => expect(adminApi.getAdminStatus).toHaveBeenCalledTimes(1))
    expect(admin.isAdmin.value).toBe(false)
  })

  it("signing out clears the admin state and sends no status call", async () => {
    vi.mocked(adminApi.getAdminStatus).mockResolvedValue({ ok: true, data: { isAdmin: true } })
    vi.mocked(adminApi.findPlayer).mockResolvedValue({ ok: true, data: playerView })
    const auth = await installWith(emailAccount)
    const admin = useAdmin()
    await admin.refreshStatus()
    await admin.find("p@mail.com")
    vi.mocked(adminApi.getAdminStatus).mockClear()

    expect(await auth.signOut()).toBe(true)

    expect(admin.isAdmin.value).toBe(false)
    expect(admin.view.value).toBeNull()
    expect(adminApi.getAdminStatus).not.toHaveBeenCalled()
  })
})
