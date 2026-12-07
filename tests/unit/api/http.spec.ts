import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { configureApi, refreshTokens } from "@/api/http"
import { apiRequest } from "@/api/client"
import {
  createFakeAdapter,
  createFakeTokenStore,
  buildTokenSet,
  authorizationOf,
  errorBody,
  pairBody,
  reply,
} from "./apiTestKit"
import type { AdapterHandler, FakeTokenStore } from "./apiTestKit"

const NOW = new Date("2026-10-13T12:00:00.000Z")

interface Setup {
  store: FakeTokenStore
  onSessionEnded: ReturnType<typeof vi.fn>
  calls: ReturnType<typeof createFakeAdapter>["calls"]
}

const setup = (handler: AdapterHandler, tokens = buildTokenSet()): Setup => {
  const store = createFakeTokenStore(tokens)
  const onSessionEnded = vi.fn()
  const fake = createFakeAdapter(handler)
  configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })
  return { store, onSessionEnded, calls: fake.calls }
}

const urlsOf = (calls: Setup["calls"]) => calls.map((call) => call.url)

describe("http layer", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe("Authorization header", () => {
    it("adds Bearer <accessToken> for auth: true", async () => {
      const { calls } = setup(() => reply(200, {}))
      await apiRequest("GET", "/auth/me", { auth: true })
      expect(authorizationOf(calls[0])).toBe("Bearer access-1")
    })

    it("sends no header without auth", async () => {
      const { calls } = setup(() => reply(200, {}))
      await apiRequest("GET", "/health")
      expect(authorizationOf(calls[0])).toBeUndefined()
    })
  })

  describe("error codes of the player and run endpoints (feature 007 T012)", () => {
    it.each([
      "RUN_ACTIVE",
      "RUN_NOT_RESUMABLE",
      "RUN_NOT_ACTIVE",
      "RUN_OTHER_DEVICE",
      "CLAIM_REFUSED",
      "NOT_ENOUGH_DIAMONDS",
      "NOT_ENOUGH_POINTS",
      "ITEM_NOT_FOUND",
      "ITEM_IN_RUN",
      "ITEM_WRONG_CLASS",
      "NODE_LOCKED",
      "NODE_MAXED",
      "NODE_FORK_LOCKED",
      "STAGE_LOCKED",
      "HARD_LOCKED", // feature 042
      "MAX_LEVEL",
      "INVALID_ACTION",
    ])("keeps the %s code of a 409 error body", async (code) => {
      setup(() => reply(409, errorBody(code)))

      const result = await apiRequest("POST", "/player/actions", { auth: true })

      expect(result).toMatchObject({
        ok: false,
        error: { kind: "api", status: 409, body: { code } },
      })
    })
  })

  // Feature 011 T005: a code missing from the client's known list would reach the player as INTERNAL.
  describe("error codes of the enhancement actions (feature 011)", () => {
    it.each([
      "NOT_ENOUGH_STONES",
      "NOT_ENOUGH_PURITY_STONES",
      "ITEM_NOT_ENHANCEABLE",
      "ITEM_ALREADY_ENHANCED",
      "ITEM_NOT_ENHANCED",
    ])("keeps the %s code of a 409 error body", async (code) => {
      setup(() => reply(409, errorBody(code)))

      const result = await apiRequest("POST", "/player/actions", { auth: true })

      expect(result).toMatchObject({
        ok: false,
        error: { kind: "api", status: 409, body: { code } },
      })
    })
  })

  // Feature 024 T002: a 403 ADMIN_ONLY body must be parsed as that code, not as the fallback.
  describe("error codes of the admin panel (feature 024)", () => {
    it("keeps the ADMIN_ONLY code of a 403 error body", async () => {
      setup(() => reply(403, errorBody("ADMIN_ONLY", "Admins only.")))

      const result = await apiRequest("GET", "/admin/status", { auth: true })

      expect(result).toMatchObject({
        ok: false,
        error: { kind: "api", status: 403, body: { code: "ADMIN_ONLY", message: "Admins only." } },
      })
    })

    it.each(["PLAYER_NOT_FOUND", "BALANCE_TOO_LOW", "BALANCE_TOO_HIGH"])(
      "keeps the %s code of a 4xx error body",
      async (code) => {
        setup(() => reply(code === "PLAYER_NOT_FOUND" ? 404 : 409, errorBody(code)))

        const result = await apiRequest("POST", "/admin/players/x/changes", { auth: true })

        expect(result).toMatchObject({ ok: false, error: { kind: "api", body: { code } } })
      }
    )

    it("exposes the details of a BALANCE_TOO_LOW error body", async () => {
      const details = { currency: "purity_stone", owned: 2, requested: 5 }
      setup(() => reply(409, errorBody("BALANCE_TOO_LOW", "Too low.", details)))

      const result = await apiRequest("POST", "/admin/players/x/changes", { auth: true })

      expect(result).toMatchObject({
        ok: false,
        error: { body: { code: "BALANCE_TOO_LOW", details } },
      })
    })
  })

  describe("typed error details (feature 007 T067)", () => {
    it("exposes the details of a RUN_ACTIVE error body", async () => {
      setup(() =>
        reply(
          409,
          errorBody("RUN_ACTIVE", "A run is active.", { runId: "run-1", sameDevice: true })
        )
      )

      const result = await apiRequest("POST", "/runs", { auth: true })

      expect(result).toMatchObject({
        ok: false,
        error: {
          kind: "api",
          status: 409,
          body: { code: "RUN_ACTIVE", details: { runId: "run-1", sameDevice: true } },
        },
      })
    })

    it("exposes the reason of a RUN_NOT_RESUMABLE error body", async () => {
      setup(() =>
        reply(409, errorBody("RUN_NOT_RESUMABLE", "Cannot resume.", { reason: "other_device" }))
      )

      const result = await apiRequest("POST", "/runs/run-1/resume", { auth: true })

      expect(result).toMatchObject({
        ok: false,
        error: { body: { code: "RUN_NOT_RESUMABLE", details: { reason: "other_device" } } },
      })
    })
  })

  describe("X-Device-Key header (feature 007 T018)", () => {
    const DEVICE_KEY = "2b0f3c2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c"
    const deviceKeyOf = (config: { headers: { get: (name: string) => unknown } }) =>
      config.headers.get("X-Device-Key")

    const setupWithProvider = (deviceKeyProvider: () => string | null) => {
      const fake = createFakeAdapter(() => reply(200, {}))
      configureApi({
        tokenStore: createFakeTokenStore(buildTokenSet()),
        onSessionEnded: vi.fn(),
        adapter: fake.adapter,
        deviceKeyProvider,
      })
      return fake.calls
    }

    it("sends the key from the provider on /player, /runs and /dev requests (T067)", async () => {
      const calls = setupWithProvider(() => DEVICE_KEY)

      await apiRequest("GET", "/player/state", { auth: true })
      await apiRequest("POST", "/player/actions", { auth: true })
      await apiRequest("POST", "/runs", { auth: true })
      await apiRequest("POST", "/runs/run-1/claims", { auth: true })
      await apiRequest("POST", "/dev/player/reset", { auth: true })

      expect(calls.map(deviceKeyOf)).toEqual(Array(5).fill(DEVICE_KEY))
    })

    it("sends no key on /auth/*, /health and other requests (T067)", async () => {
      const calls = setupWithProvider(() => DEVICE_KEY)

      await apiRequest("POST", "/auth/guest")
      await apiRequest("GET", "/auth/me", { auth: true })
      await apiRequest("GET", "/health")
      await apiRequest("GET", "/players")

      expect(calls.map(deviceKeyOf)).toEqual([undefined, undefined, undefined, undefined])
    })

    it("asks the provider on every request, so a changed key is picked up", async () => {
      let key = DEVICE_KEY
      const calls = setupWithProvider(() => key)

      await apiRequest("GET", "/player/state", { auth: true })
      key = "00000000-0000-4000-8000-000000000000"
      await apiRequest("GET", "/player/state", { auth: true })

      expect(deviceKeyOf(calls[0])).toBe(DEVICE_KEY)
      expect(deviceKeyOf(calls[1])).toBe("00000000-0000-4000-8000-000000000000")
    })

    it("sends no header when the provider has no key yet", async () => {
      const calls = setupWithProvider(() => null)

      await apiRequest("GET", "/player/state", { auth: true })

      expect(deviceKeyOf(calls[0])).toBeUndefined()
    })

    it("sends no header when no provider is configured", async () => {
      const { calls } = setup(() => reply(200, {}))

      await apiRequest("GET", "/player/state", { auth: true })

      expect(deviceKeyOf(calls[0])).toBeUndefined()
    })

    it("also sends it on the request that is retried after a token refresh", async () => {
      let meCalls = 0
      const fake = createFakeAdapter((config) => {
        if (config.url === "/auth/refresh") return reply(200, pairBody())
        meCalls += 1
        return meCalls === 1 ? reply(401, errorBody("TOKEN_EXPIRED")) : reply(200, { ok: 1 })
      })
      configureApi({
        tokenStore: createFakeTokenStore(buildTokenSet()),
        onSessionEnded: vi.fn(),
        adapter: fake.adapter,
        deviceKeyProvider: () => DEVICE_KEY,
      })

      await apiRequest("GET", "/player/state", { auth: true })

      const retried = fake.calls.filter((call) => call.url === "/player/state")
      expect(retried).toHaveLength(2)
      expect(deviceKeyOf(retried[1])).toBe(DEVICE_KEY)
    })
  })

  describe("early refresh", () => {
    it("refreshes before the request when the token expires in under 30 s", async () => {
      const nearlyExpired = buildTokenSet({
        accessTokenExpiresAt: new Date(NOW.getTime() + 29_000).toISOString(),
      })
      const { calls, store } = setup(
        (config) =>
          config.url === "/auth/refresh" ? reply(200, pairBody()) : reply(200, { ok: 1 }),
        nearlyExpired
      )

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(result.ok).toBe(true)
      expect(urlsOf(calls)).toEqual(["/auth/refresh", "/auth/me"])
      expect(JSON.parse(String(calls[0].data))).toEqual({ refreshToken: "refresh-1" })
      expect(authorizationOf(calls[1])).toBe("Bearer access-2")
      expect(store.current).toEqual({
        version: 1,
        accessToken: "access-2",
        accessTokenExpiresAt: new Date(NOW.getTime() + 600 * 1000).toISOString(),
        refreshToken: "refresh-2",
        accountId: "account-1",
      })
    })

    it("does not refresh when the token has 31 s left", async () => {
      const { calls } = setup(
        () => reply(200, {}),
        buildTokenSet({
          accessTokenExpiresAt: new Date(NOW.getTime() + 31_000).toISOString(),
        })
      )
      await apiRequest("GET", "/auth/me", { auth: true })
      expect(urlsOf(calls)).toEqual(["/auth/me"])
    })

    it("fails the call with the refresh failure when the refresh cannot reach the server", async () => {
      const nearlyExpired = buildTokenSet({ accessTokenExpiresAt: NOW.toISOString() })
      const { calls, store } = setup(() => reply(503, "down"), nearlyExpired)
      const result = await apiRequest("GET", "/auth/me", { auth: true })
      expect(result).toEqual({ ok: false, error: { kind: "unreachable" } })
      expect(urlsOf(calls)).toEqual(["/auth/refresh"])
      expect(store.current).not.toBeNull()
    })
  })

  describe("TOKEN_EXPIRED handling", () => {
    it("refreshes once and retries once with the new token", async () => {
      let meCalls = 0
      const { calls, store } = setup((config) => {
        if (config.url === "/auth/refresh") return reply(200, pairBody())
        meCalls += 1
        return meCalls === 1 ? reply(401, errorBody("TOKEN_EXPIRED")) : reply(200, { ok: 1 })
      })

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(result).toEqual({ ok: true, data: { ok: 1 } })
      expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh", "/auth/me"])
      expect(authorizationOf(calls[0])).toBe("Bearer access-1")
      expect(authorizationOf(calls[2])).toBe("Bearer access-2")
      expect(store.current?.refreshToken).toBe("refresh-2")
    })

    it("returns the failure when the retry also gets TOKEN_EXPIRED (no loop)", async () => {
      const { calls } = setup((config) =>
        config.url === "/auth/refresh"
          ? reply(200, pairBody())
          : reply(401, errorBody("TOKEN_EXPIRED"))
      )
      const result = await apiRequest("GET", "/auth/me", { auth: true })
      expect(result).toMatchObject({
        ok: false,
        error: { kind: "api", status: 401, body: { code: "TOKEN_EXPIRED" } },
      })
      expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh", "/auth/me"])
    })

    it("runs one refresh for two concurrent requests that both get TOKEN_EXPIRED", async () => {
      let refreshed = false
      const { calls } = setup(async (config) => {
        if (config.url === "/auth/refresh") {
          await Promise.resolve()
          refreshed = true
          return reply(200, pairBody())
        }
        return refreshed ? reply(200, { ok: 1 }) : reply(401, errorBody("TOKEN_EXPIRED"))
      })

      const [first, second] = await Promise.all([
        apiRequest("GET", "/auth/me", { auth: true }),
        apiRequest("GET", "/auth/me", { auth: true }),
      ])

      expect(first.ok).toBe(true)
      expect(second.ok).toBe(true)
      expect(urlsOf(calls).filter((url) => url === "/auth/refresh")).toHaveLength(1)
    })
  })

  describe("cross-tab refresh", () => {
    const stubLocks = (request: (...args: unknown[]) => Promise<unknown>) => {
      Object.defineProperty(navigator, "locks", { value: { request }, configurable: true })
    }

    afterEach(() => {
      Reflect.deleteProperty(navigator, "locks")
    })

    it("uses the stored set without a request when another tab rotated the token first", async () => {
      let meCalls = 0
      const { calls, store } = setup(() => {
        meCalls += 1
        return meCalls === 1 ? reply(401, errorBody("TOKEN_EXPIRED")) : reply(200, { ok: 1 })
      })
      const request = vi.fn(async (_name: unknown, _options: unknown, callback: unknown) => {
        // "Another tab" rotated the refresh token while this call waited for the lock.
        store.current = buildTokenSet({ accessToken: "access-tab", refreshToken: "refresh-tab" })
        return (callback as () => Promise<unknown>)()
      })
      stubLocks(request)

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(result.ok).toBe(true)
      expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/me"])
      expect(authorizationOf(calls[1])).toBe("Bearer access-tab")
      expect(request).toHaveBeenCalledTimes(1)
      expect(request.mock.calls[0][0]).toBe("gem-survivor-refresh")
      const options = request.mock.calls[0][1] as { signal: AbortSignal }
      expect(options.signal).toBeInstanceOf(AbortSignal)
    })

    it("makes the refresh request when nobody else rotated the token", async () => {
      let meCalls = 0
      const { calls } = setup((config) => {
        if (config.url === "/auth/refresh") return reply(200, pairBody())
        meCalls += 1
        return meCalls === 1 ? reply(401, errorBody("TOKEN_EXPIRED")) : reply(200, { ok: 1 })
      })
      stubLocks(async (_name, _options, callback) => (callback as () => Promise<unknown>)())

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(result.ok).toBe(true)
      expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh", "/auth/me"])
    })

    it("still works without navigator.locks (in-tab single-flight)", async () => {
      Object.defineProperty(navigator, "locks", { value: undefined, configurable: true })
      let meCalls = 0
      const { calls } = setup((config) => {
        if (config.url === "/auth/refresh") return reply(200, pairBody())
        meCalls += 1
        return meCalls === 1 ? reply(401, errorBody("TOKEN_EXPIRED")) : reply(200, { ok: 1 })
      })
      const result = await apiRequest("GET", "/auth/me", { auth: true })
      expect(result.ok).toBe(true)
      expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh", "/auth/me"])
    })
  })

  describe("ended sessions (FR-019)", () => {
    it.each(["SESSION_INVALID", "SESSION_EXPIRED"] as const)(
      "a refresh answering %s clears the store and ends the session once",
      async (code) => {
        const { store, onSessionEnded, calls } = setup((config) =>
          config.url === "/auth/refresh"
            ? reply(401, errorBody(code))
            : reply(401, errorBody("TOKEN_EXPIRED"))
        )

        const result = await apiRequest("GET", "/auth/me", { auth: true })

        expect(result).toMatchObject({ ok: false, error: { kind: "api", body: { code } } })
        expect(store.current).toBeNull()
        expect(onSessionEnded).toHaveBeenCalledTimes(1)
        expect(onSessionEnded).toHaveBeenCalledWith(code)
        expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh"])
      }
    )

    it.each(["SESSION_INVALID", "SESSION_EXPIRED"] as const)(
      "a request answering 401 %s refreshes once first, and the refresh answering it ends the session once",
      async (code) => {
        const { store, onSessionEnded, calls } = setup(() => reply(401, errorBody(code)))

        const result = await apiRequest("GET", "/auth/me", { auth: true })

        expect(result).toMatchObject({ ok: false, error: { kind: "api", body: { code } } })
        expect(store.current).toBeNull()
        expect(onSessionEnded).toHaveBeenCalledTimes(1)
        expect(onSessionEnded).toHaveBeenCalledWith(code)
        expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh"])
      }
    )

    it("an access token the server rejects with SESSION_INVALID is refreshed and retried, and the session stays", async () => {
      let meCalls = 0
      const { store, onSessionEnded, calls } = setup((config) => {
        if (config.url === "/auth/refresh") return reply(200, pairBody())
        meCalls += 1
        return meCalls === 1 ? reply(401, errorBody("SESSION_INVALID")) : reply(200, { ok: 1 })
      })

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(result).toEqual({ ok: true, data: { ok: 1 } })
      expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh", "/auth/me"])
      expect(authorizationOf(calls[2])).toBe("Bearer access-2")
      expect(store.current?.refreshToken).toBe("refresh-2")
      expect(onSessionEnded).not.toHaveBeenCalled()
    })

    it("ends the session once, with no loop, when the retried request is rejected again", async () => {
      const { store, onSessionEnded, calls } = setup((config) =>
        config.url === "/auth/refresh"
          ? reply(200, pairBody())
          : reply(401, errorBody("SESSION_INVALID"))
      )

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(result).toMatchObject({ ok: false, error: { body: { code: "SESSION_INVALID" } } })
      expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh", "/auth/me"])
      expect(store.current).toBeNull()
      expect(onSessionEnded).toHaveBeenCalledTimes(1)
    })

    it("a bad access token with a refresh that is rejected too ends the session once", async () => {
      const { store, onSessionEnded, calls } = setup((config) =>
        config.url === "/auth/refresh"
          ? reply(401, errorBody("SESSION_INVALID"))
          : reply(401, errorBody("SESSION_INVALID"))
      )

      await apiRequest("GET", "/auth/me", { auth: true })

      expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh"])
      expect(store.current).toBeNull()
      expect(onSessionEnded).toHaveBeenCalledTimes(1)
    })

    it("calls onSessionEnded once for two parallel requests that both get SESSION_INVALID", async () => {
      const { onSessionEnded, store } = setup(() => reply(401, errorBody("SESSION_INVALID")))
      await Promise.all([
        apiRequest("GET", "/auth/me", { auth: true }),
        apiRequest("GET", "/auth/me", { auth: true }),
      ])
      expect(store.current).toBeNull()
      expect(onSessionEnded).toHaveBeenCalledTimes(1)
    })

    /** One request that is answered 401 after `beforeAnswer` changed the store. */
    const lateAnswer = (options: {
      initial: Partial<ReturnType<typeof buildTokenSet>>
      beforeAnswer: (store: FakeTokenStore) => void
      code?: "TOKEN_EXPIRED" | "SESSION_INVALID"
    }) => {
      const store = createFakeTokenStore(buildTokenSet(options.initial))
      let meCalls = 0
      const onSessionEnded = vi.fn()
      const fake = createFakeAdapter((config) => {
        if (config.url === "/auth/refresh") return reply(200, pairBody())
        meCalls += 1
        if (meCalls > 1) return reply(200, { ok: 1 })
        options.beforeAnswer(store)
        return reply(401, errorBody(options.code ?? "SESSION_INVALID"))
      })
      configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })
      return { store, onSessionEnded, calls: fake.calls }
    }

    it("never replays an old account's late 401 with a newer account's tokens", async () => {
      const { calls, store, onSessionEnded } = lateAnswer({
        initial: { accountId: "account-old" },
        beforeAnswer: (target) => {
          // The player signed in to another account while this request was in flight.
          target.current = buildTokenSet({
            accessToken: "access-new",
            refreshToken: "refresh-new",
            accountId: "account-new",
          })
        },
      })

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(result).toMatchObject({ ok: false, error: { body: { code: "SESSION_INVALID" } } })
      expect(urlsOf(calls)).toEqual(["/auth/me"])
      expect(store.current?.refreshToken).toBe("refresh-new")
      expect(onSessionEnded).not.toHaveBeenCalled()
    })

    it("does not replay a late 401 in the gap where B's tokens are stored but the record still says A", async () => {
      // The token set carries its own account id, so a stale auth record can't fool the check.
      const { calls, store, onSessionEnded } = lateAnswer({
        initial: { accountId: "account-a" },
        code: "TOKEN_EXPIRED",
        beforeAnswer: (target) => {
          target.current = buildTokenSet({ refreshToken: "refresh-b", accountId: "account-b" })
        },
      })

      await apiRequest("GET", "/auth/me", { auth: true })

      expect(urlsOf(calls)).toEqual(["/auth/me"])
      expect(store.current?.accountId).toBe("account-b")
      expect(onSessionEnded).not.toHaveBeenCalled()
    })

    it("sends the account id of the very set it signs with, even if a sign-in lands right after", async () => {
      const store = createFakeTokenStore(buildTokenSet({ accountId: "account-a" }))
      const fake = createFakeAdapter((config) => {
        // Another tab signs in to B after this request was signed with A's set.
        store.current = buildTokenSet({ refreshToken: "refresh-b", accountId: "account-b" })
        return config.url === "/auth/refresh"
          ? reply(200, pairBody())
          : reply(401, errorBody("TOKEN_EXPIRED"))
      })
      configureApi({ tokenStore: store, onSessionEnded: vi.fn(), adapter: fake.adapter })

      await apiRequest("GET", "/auth/me", { auth: true })

      expect(authorizationOf(fake.calls[0])).toBe("Bearer access-1")
      expect(urlsOf(fake.calls)).toEqual(["/auth/me"])
    })

    it("early refresh does not adopt another account's set", async () => {
      const nearlyExpired = buildTokenSet({
        accessTokenExpiresAt: NOW.toISOString(),
        accountId: "account-a",
      })
      const store = createFakeTokenStore(nearlyExpired)
      const onSessionEnded = vi.fn()
      const fake = createFakeAdapter(() => reply(200, { ok: 1 }))
      configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })
      Object.defineProperty(navigator, "locks", {
        value: {
          request: async (_name: unknown, _options: unknown, callback: () => Promise<unknown>) => {
            store.current = buildTokenSet({ refreshToken: "refresh-b", accountId: "account-b" })
            return callback()
          },
        },
        configurable: true,
      })

      try {
        const result = await apiRequest("GET", "/auth/me", { auth: true })
        expect(result.ok).toBe(false)
      } finally {
        Reflect.deleteProperty(navigator, "locks")
      }

      expect(fake.calls).toHaveLength(0)
      expect(store.current?.accountId).toBe("account-b")
      expect(onSessionEnded).not.toHaveBeenCalled()
    })

    it("does not retry a legacy set (no account id) under a rotated set", async () => {
      const { calls, store, onSessionEnded } = lateAnswer({
        initial: { accountId: null },
        beforeAnswer: (target) => {
          target.current = buildTokenSet({ refreshToken: "refresh-tab", accountId: "account-1" })
        },
      })

      await apiRequest("GET", "/auth/me", { auth: true })

      expect(urlsOf(calls)).toEqual(["/auth/me"])
      expect(store.current?.refreshToken).toBe("refresh-tab")
      expect(onSessionEnded).not.toHaveBeenCalled()
    })

    it("does not retry a known set under a rotated set of unknown account", async () => {
      const { calls, onSessionEnded } = lateAnswer({
        initial: { accountId: "account-1" },
        beforeAnswer: (target) => {
          target.current = buildTokenSet({ refreshToken: "refresh-tab", accountId: null })
        },
      })

      await apiRequest("GET", "/auth/me", { auth: true })

      expect(urlsOf(calls)).toEqual(["/auth/me"])
      expect(onSessionEnded).not.toHaveBeenCalled()
    })

    it("refreshes a legacy set normally when nobody rotated it, and the new set gains the id", async () => {
      const { calls, store } = lateAnswer({
        initial: { accountId: null },
        code: "TOKEN_EXPIRED",
        beforeAnswer: () => undefined,
      })

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(result.ok).toBe(true)
      expect(urlsOf(calls)).toEqual(["/auth/me", "/auth/refresh", "/auth/me"])
      expect(store.current?.accountId).toBe("account-1")
    })

    it("still retries with a set another tab rotated for the same account", async () => {
      const { calls } = lateAnswer({
        initial: { accountId: "account-same" },
        code: "TOKEN_EXPIRED",
        beforeAnswer: (target) => {
          target.current = buildTokenSet({
            accessToken: "access-tab",
            refreshToken: "refresh-tab",
            accountId: "account-same",
          })
        },
      })

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(result.ok).toBe(true)
      expect(authorizationOf(calls[1])).toBe("Bearer access-tab")
    })

    describe("accounts of joined flights, rotations and retries", () => {
      const ACCOUNT_B = "account-b"
      const accountBPair = () =>
        pairBody({
          refreshToken: "refresh-b2",
          account: { ...pairBody().account, id: ACCOUNT_B },
        })
      const setB = (target: FakeTokenStore) => {
        target.current = buildTokenSet({ refreshToken: "refresh-b", accountId: ACCOUNT_B })
      }
      const stubLocks = (
        request: (
          name: unknown,
          options: unknown,
          callback: () => Promise<unknown>
        ) => Promise<unknown>
      ) => {
        Object.defineProperty(navigator, "locks", { value: { request }, configurable: true })
      }

      afterEach(() => {
        Reflect.deleteProperty(navigator, "locks")
      })

      it("pins the retry: an account switched in right after the refresh gets no second request", async () => {
        const store = createFakeTokenStore(buildTokenSet({ accountId: "account-a" }))
        const originalSave = store.save
        store.save = async (tokens) => {
          await originalSave(tokens)
          // Another tab signs in to B between the refresh and the retry's token reload.
          setB(store)
        }
        const onSessionEnded = vi.fn()
        const fake = createFakeAdapter((config) =>
          config.url === "/auth/refresh"
            ? reply(200, pairBody({ account: { ...pairBody().account, id: "account-a" } }))
            : reply(401, errorBody("TOKEN_EXPIRED"))
        )
        configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })

        const result = await apiRequest("GET", "/auth/me", { auth: true })

        expect(result).toMatchObject({ ok: false, error: { body: { code: "SESSION_INVALID" } } })
        expect(urlsOf(fake.calls)).toEqual(["/auth/me", "/auth/refresh"])
        expect(store.current?.accountId).toBe(ACCOUNT_B)
        expect(onSessionEnded).not.toHaveBeenCalled()
      })

      it("retries with the set another tab rotated for the same account", async () => {
        const store = createFakeTokenStore(buildTokenSet({ accountId: "account-a" }))
        const originalSave = store.save
        store.save = async (tokens) => {
          await originalSave(tokens)
          // Another tab rotates the same account between the refresh and the retry's reload.
          store.current = buildTokenSet({
            accessToken: "access-rotated",
            refreshToken: "refresh-rotated",
            accountId: "account-a",
          })
        }
        const onSessionEnded = vi.fn()
        let meCalls = 0
        const fake = createFakeAdapter((config) => {
          if (config.url === "/auth/refresh") {
            return reply(200, pairBody({ account: { ...pairBody().account, id: "account-a" } }))
          }
          meCalls += 1
          return meCalls === 1 ? reply(401, errorBody("TOKEN_EXPIRED")) : reply(200, { ok: 1 })
        })
        configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })

        const result = await apiRequest("GET", "/auth/me", { auth: true })

        expect(result.ok).toBe(true)
        expect(urlsOf(fake.calls)).toEqual(["/auth/me", "/auth/refresh", "/auth/me"])
        expect(authorizationOf(fake.calls[2])).toBe("Bearer access-rotated")
        expect(onSessionEnded).not.toHaveBeenCalled()
      })

      it.each([
        ["the refreshed account's id", "account-a"],
        ["no account id", null],
      ])(
        "a legacy set's retry fails closed when the store holds another token with %s",
        async (_label, otherTabAccountId) => {
          const store = createFakeTokenStore(buildTokenSet({ accountId: null }))
          const originalSave = store.save
          store.save = async (tokens) => {
            await originalSave(tokens)
            store.current = buildTokenSet({
              refreshToken: "refresh-other-tab",
              accountId: otherTabAccountId,
            })
          }
          const onSessionEnded = vi.fn()
          const fake = createFakeAdapter((config) =>
            config.url === "/auth/refresh"
              ? reply(200, pairBody({ account: { ...pairBody().account, id: "account-a" } }))
              : reply(401, errorBody("TOKEN_EXPIRED"))
          )
          configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })

          const result = await apiRequest("GET", "/auth/me", { auth: true })

          expect(result).toMatchObject({ ok: false, error: { body: { code: "SESSION_INVALID" } } })
          expect(urlsOf(fake.calls)).toEqual(["/auth/me", "/auth/refresh"])
          expect(onSessionEnded).not.toHaveBeenCalled()
        }
      )

      it("early path: does not adopt a joined flight that refreshed another account's set", async () => {
        const store = createFakeTokenStore(buildTokenSet({ accountId: "account-a" }))
        store.current = buildTokenSet({
          accountId: "account-a",
          accessTokenExpiresAt: NOW.toISOString(),
        })
        const onSessionEnded = vi.fn()
        const fake = createFakeAdapter((config) =>
          config.url === "/auth/refresh" ? reply(200, accountBPair()) : reply(200, { ok: 1 })
        )
        configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })
        let openGate: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
          openGate = resolve
        })
        stubLocks(async (_name, _options, callback) => {
          await gate
          setB(store)
          return callback()
        })
        // A flight with no set behind it; the request below signs as A and joins it.
        const flight = refreshTokens()
        const pending = apiRequest("GET", "/auth/me", { auth: true })
        await new Promise((resolve) => setTimeout(resolve, 0))
        openGate()
        const result = await pending
        await flight

        expect(result.ok).toBe(false)
        expect(urlsOf(fake.calls)).toEqual(["/auth/refresh"])
        expect(onSessionEnded).not.toHaveBeenCalled()
      })

      it("response path: does not retry with a joined flight that refreshed another account's set", async () => {
        const store = createFakeTokenStore(buildTokenSet({ accountId: "account-a" }))
        const onSessionEnded = vi.fn()
        let openGate: () => void = () => undefined
        const gate = new Promise<void>((resolve) => {
          openGate = resolve
        })
        let started = false
        const fake = createFakeAdapter((config) => {
          if (config.url === "/auth/refresh") return reply(200, accountBPair())
          if (started) return reply(200, { ok: 1 })
          started = true
          // A flight with no set behind it starts while B is stored; then A is back.
          setB(store)
          void refreshTokens()
          store.current = buildTokenSet({ accountId: "account-a" })
          setTimeout(openGate, 0)
          return reply(401, errorBody("TOKEN_EXPIRED"))
        })
        configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })
        stubLocks(async (_name, _options, callback) => {
          await gate
          setB(store)
          return callback()
        })

        const result = await apiRequest("GET", "/auth/me", { auth: true })
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(result.ok).toBe(false)
        expect(urlsOf(fake.calls)).toEqual(["/auth/me", "/auth/refresh"])
        expect(store.current?.accountId).toBe(ACCOUNT_B)
        expect(onSessionEnded).not.toHaveBeenCalled()
      })

      it("response path: a set of another account stored while waiting for the lock fails closed", async () => {
        const { calls, store, onSessionEnded } = setup(
          () => reply(401, errorBody("TOKEN_EXPIRED")),
          buildTokenSet({ accountId: "account-a" })
        )
        stubLocks(async (_name, _options, callback) => {
          setB(store)
          return callback()
        })

        const result = await apiRequest("GET", "/auth/me", { auth: true })

        expect(result).toMatchObject({ ok: false, error: { body: { code: "SESSION_INVALID" } } })
        expect(urlsOf(calls)).toEqual(["/auth/me"])
        expect(store.current?.accountId).toBe(ACCOUNT_B)
        expect(onSessionEnded).not.toHaveBeenCalled()
      })

      it("response path: checks the stored set before asking for the refresh lock", async () => {
        const { calls, onSessionEnded } = lateAnswer({
          initial: { accountId: "account-a" },
          code: "TOKEN_EXPIRED",
          beforeAnswer: setB,
        })
        const request = vi.fn(
          async (_name: unknown, _options: unknown, callback: () => Promise<unknown>) => callback()
        )
        stubLocks(request)

        const result = await apiRequest("GET", "/auth/me", { auth: true })

        // The original 401 is returned: no refresh was attempted for B's set.
        expect(result).toMatchObject({ ok: false, error: { body: { code: "TOKEN_EXPIRED" } } })
        expect(request).not.toHaveBeenCalled()
        expect(urlsOf(calls)).toEqual(["/auth/me"])
        expect(onSessionEnded).not.toHaveBeenCalled()
      })

      it("does not retry a legacy set under another legacy set", async () => {
        const { calls, store, onSessionEnded } = lateAnswer({
          initial: { accountId: null },
          code: "TOKEN_EXPIRED",
          beforeAnswer: (target) => {
            target.current = buildTokenSet({ refreshToken: "refresh-tab", accountId: null })
          },
        })

        await apiRequest("GET", "/auth/me", { auth: true })

        expect(urlsOf(calls)).toEqual(["/auth/me"])
        expect(store.current?.refreshToken).toBe("refresh-tab")
        expect(onSessionEnded).not.toHaveBeenCalled()
      })

      it("after an early refresh of a legacy set, a TOKEN_EXPIRED retries under the new account id", async () => {
        const store = createFakeTokenStore(
          buildTokenSet({ accountId: null, accessTokenExpiresAt: NOW.toISOString() })
        )
        let meCalls = 0
        const fake = createFakeAdapter((config) => {
          if (config.url === "/auth/refresh") return reply(200, pairBody())
          meCalls += 1
          if (meCalls > 1) return reply(200, { ok: 1 })
          // Another tab rotates the set of the very account the early refresh just labelled.
          store.current = buildTokenSet({
            accessToken: "access-tab",
            refreshToken: "refresh-tab",
            accountId: "account-1",
          })
          return reply(401, errorBody("TOKEN_EXPIRED"))
        })
        configureApi({ tokenStore: store, onSessionEnded: vi.fn(), adapter: fake.adapter })

        const result = await apiRequest("GET", "/auth/me", { auth: true })

        expect(result.ok).toBe(true)
        expect(urlsOf(fake.calls)).toEqual(["/auth/refresh", "/auth/me", "/auth/me"])
        expect(authorizationOf(fake.calls[2])).toBe("Bearer access-tab")
      })
    })

    it("calls onSessionEnded once when a staggered request answers after the session ended", async () => {
      let releaseSecond: () => void = () => undefined
      const secondMayAnswer = new Promise<void>((resolve) => {
        releaseSecond = resolve
      })
      let meCalls = 0
      const { store, onSessionEnded, calls } = setup(async (config) => {
        if (config.url === "/auth/refresh") return reply(401, errorBody("SESSION_INVALID"))
        meCalls += 1
        if (meCalls === 2) await secondMayAnswer
        return reply(401, errorBody("SESSION_INVALID"))
      })

      const first = apiRequest("GET", "/auth/me", { auth: true })
      const second = apiRequest("GET", "/auth/me", { auth: true })
      await first
      expect(store.current).toBeNull()
      releaseSecond()
      await second

      expect(urlsOf(calls).filter((url) => url === "/auth/refresh")).toHaveLength(1)
      expect(onSessionEnded).toHaveBeenCalledTimes(1)
    })
  })
})
