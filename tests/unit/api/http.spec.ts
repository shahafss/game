import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { configureApi } from "@/api/http"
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
      "NODE_LOCKED",
      "STAGE_LOCKED",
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
      "a plain auth request answering 401 %s clears the store and ends the session once",
      async (code) => {
        const { store, onSessionEnded, calls } = setup(() => reply(401, errorBody(code)))

        const result = await apiRequest("GET", "/auth/me", { auth: true })

        expect(result).toMatchObject({ ok: false, error: { kind: "api", body: { code } } })
        expect(store.current).toBeNull()
        expect(onSessionEnded).toHaveBeenCalledTimes(1)
        expect(onSessionEnded).toHaveBeenCalledWith(code)
        expect(urlsOf(calls)).toEqual(["/auth/me"])
      }
    )

    it("calls onSessionEnded once for two parallel requests that both get SESSION_INVALID", async () => {
      const { onSessionEnded, store } = setup(() => reply(401, errorBody("SESSION_INVALID")))
      await Promise.all([
        apiRequest("GET", "/auth/me", { auth: true }),
        apiRequest("GET", "/auth/me", { auth: true }),
      ])
      expect(store.current).toBeNull()
      expect(onSessionEnded).toHaveBeenCalledTimes(1)
    })

    it("leaves a newer session alone when an old request fails late", async () => {
      const { store, onSessionEnded } = setup(async () => {
        // The player signed in again while this request was in flight.
        store.current = buildTokenSet({ accessToken: "access-new", refreshToken: "refresh-new" })
        return reply(401, errorBody("SESSION_INVALID"))
      })
      await apiRequest("GET", "/auth/me", { auth: true })
      expect(store.current?.refreshToken).toBe("refresh-new")
      expect(onSessionEnded).not.toHaveBeenCalled()
    })
  })
})
