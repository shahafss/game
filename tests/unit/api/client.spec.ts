import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { AxiosError } from "axios"
import { configureApi } from "@/api/http"
import { apiRequest } from "@/api/client"
import { messageFor } from "@/data/authMessages"
import {
  createFakeAdapter,
  createFakeTokenStore,
  createHangingAdapter,
  buildTokenSet,
  authorizationOf,
  errorBody,
  networkError,
  pairBody,
  reply,
} from "./apiTestKit"
import type { AdapterHandler } from "./apiTestKit"

const setup = (handler: AdapterHandler, tokens = buildTokenSet()) => {
  const store = createFakeTokenStore(tokens)
  const onSessionEnded = vi.fn()
  const fake = createFakeAdapter(handler)
  configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })
  return { store, onSessionEnded, ...fake }
}

const setOnline = (online: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(online)

describe("apiRequest", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test/")
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  describe("failure mapping", () => {
    it("returns disabled without any call when the base URL is empty", async () => {
      vi.stubEnv("VITE_API_BASE_URL", "")
      const { calls } = setup(() => reply(200, {}))
      expect(await apiRequest("GET", "/auth/me")).toEqual({
        ok: false,
        error: { kind: "disabled" },
      })
      expect(calls).toHaveLength(0)
    })

    it("returns offline without a call when navigator.onLine is false", async () => {
      setOnline(false)
      const { calls } = setup(() => reply(200, {}))
      expect(await apiRequest("GET", "/health")).toEqual({ ok: false, error: { kind: "offline" } })
      expect(calls).toHaveLength(0)
    })

    it("maps a network error while online to unreachable", async () => {
      setOnline(true)
      setup(() => networkError())
      expect(await apiRequest("GET", "/health")).toEqual({
        ok: false,
        error: { kind: "unreachable" },
      })
    })

    it("maps a network error that happens while offline to offline", async () => {
      const onLine = setOnline(true)
      setup(() => {
        onLine.mockReturnValue(false)
        return networkError()
      })
      expect(await apiRequest("GET", "/health")).toEqual({ ok: false, error: { kind: "offline" } })
    })

    it("maps ECONNABORTED to timeout", async () => {
      setup(() => new AxiosError("timeout of 10000ms exceeded", "ECONNABORTED"))
      expect(await apiRequest("GET", "/health")).toEqual({ ok: false, error: { kind: "timeout" } })
    })

    it.each([502, 503, 504])("maps %i to unreachable", async (status) => {
      setup(() => reply(status, "<html>proxy</html>"))
      expect(await apiRequest("GET", "/health")).toEqual({
        ok: false,
        error: { kind: "unreachable" },
      })
    })

    it("maps a non-JSON 500 to an INTERNAL api failure with the generic text", async () => {
      setup(() => reply(500, "<html>boom</html>"))
      const result = await apiRequest("GET", "/health")
      expect(result).toEqual({
        ok: false,
        error: {
          kind: "api",
          status: 500,
          body: { code: "INTERNAL", message: "Unexpected response" },
        },
      })
      if (result.ok || result.error.kind !== "api") throw new Error("expected an api failure")
      expect(messageFor(result.error.body.code)).toBe("Something went wrong. Try again.")
    })

    it("maps any other error status without an ApiErrorBody to INTERNAL", async () => {
      setup(() => reply(418, { unexpected: true }))
      const result = await apiRequest("GET", "/health")
      expect(result).toEqual({
        ok: false,
        error: {
          kind: "api",
          status: 418,
          body: { code: "INTERNAL", message: "Unexpected response" },
        },
      })
    })

    it("passes a 409 ApiErrorBody through", async () => {
      const body = errorBody("EMAIL_TAKEN")
      setup(() => reply(409, body))
      expect(await apiRequest("POST", "/auth/register", { body: {} })).toEqual({
        ok: false,
        error: { kind: "api", status: 409, body },
      })
    })

    it("never throws, even for an unexpected error type", async () => {
      setup(() => new TypeError("adapter bug"))
      const result = await apiRequest("GET", "/health")
      expect(result.ok).toBe(false)
    })
  })

  describe("success", () => {
    it("returns undefined data for 204", async () => {
      setup(() => reply(204))
      expect(await apiRequest("POST", "/auth/logout", { body: { refreshToken: "x" } })).toEqual({
        ok: true,
        data: undefined,
      })
    })

    it("returns the JSON body for 200", async () => {
      setup(() => reply(200, { status: "ok" }))
      expect(await apiRequest("GET", "/health")).toEqual({ ok: true, data: { status: "ok" } })
    })

    it("sends a JSON body with a JSON Content-Type and the configured base URL", async () => {
      const { calls } = setup(() => reply(200, {}))
      await apiRequest("POST", "/auth/login", { body: { email: "a@b.co", password: "12345678" } })
      expect(calls[0].baseURL).toBe("http://api.test")
      expect(String(calls[0].headers.get("Content-Type"))).toContain("application/json")
      expect(JSON.parse(String(calls[0].data))).toEqual({ email: "a@b.co", password: "12345678" })
    })
  })

  describe("explicit token mode", () => {
    it("sends Bearer X, never refreshes or retries, and never ends the session", async () => {
      const { calls, onSessionEnded, store } = setup(() => reply(401, errorBody("TOKEN_EXPIRED")))
      const result = await apiRequest("GET", "/auth/me", { auth: { accessToken: "X" } })
      expect(authorizationOf(calls[0])).toBe("Bearer X")
      expect(calls).toHaveLength(1)
      expect(result.ok).toBe(false)
      expect(onSessionEnded).not.toHaveBeenCalled()
      expect(store.log).toEqual([])
    })

    it("does not end the session on SESSION_INVALID", async () => {
      const { onSessionEnded, store } = setup(() => reply(401, errorBody("SESSION_INVALID")))
      await apiRequest("POST", "/auth/account/delete", { auth: { accessToken: "X" }, body: {} })
      expect(onSessionEnded).not.toHaveBeenCalled()
      expect(store.current).not.toBeNull()
    })
  })

  describe("auth: true with an empty TokenStore", () => {
    it("makes no request, fails with 401 SESSION_INVALID and ends the session once", async () => {
      const store = createFakeTokenStore(null)
      const onSessionEnded = vi.fn()
      const fake = createFakeAdapter(() => reply(200, {}))
      configureApi({ tokenStore: store, onSessionEnded, adapter: fake.adapter })

      const result = await apiRequest("GET", "/auth/me", { auth: true })

      expect(fake.calls).toHaveLength(0)
      expect(result).toMatchObject({
        ok: false,
        error: { kind: "api", status: 401, body: { code: "SESSION_INVALID" } },
      })
      expect(onSessionEnded).toHaveBeenCalledTimes(1)
      expect(onSessionEnded).toHaveBeenCalledWith("SESSION_INVALID")
    })
  })

  describe("deadline (SC-006)", () => {
    it("resolves a hanging plain call as timeout at 12 000 ms", async () => {
      vi.useFakeTimers()
      configureApi({
        tokenStore: createFakeTokenStore(buildTokenSet()),
        onSessionEnded: vi.fn(),
        adapter: createHangingAdapter().adapter,
      })
      let settled = false
      const pending = apiRequest("GET", "/health").then((result) => {
        settled = true
        return result
      })

      await vi.advanceTimersByTimeAsync(11_999)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await pending).toEqual({ ok: false, error: { kind: "timeout" } })
    })

    it("resolves an auth call whose early refresh hangs as timeout at 12 000 ms", async () => {
      vi.useFakeTimers()
      const nearlyExpired = buildTokenSet({
        accessTokenExpiresAt: new Date(Date.now() + 5_000).toISOString(),
      })
      const hanging = createHangingAdapter()
      configureApi({
        tokenStore: createFakeTokenStore(nearlyExpired),
        onSessionEnded: vi.fn(),
        adapter: hanging.adapter,
      })
      let settled = false
      const pending = apiRequest("GET", "/auth/me", { auth: true }).then((result) => {
        settled = true
        return result
      })

      await vi.advanceTimersByTimeAsync(11_999)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await pending).toEqual({ ok: false, error: { kind: "timeout" } })
      // Only the refresh was ever attempted; the original request never went out.
      expect(hanging.calls.map((call) => call.url)).toEqual(["/auth/refresh"])
    })

    it("does not leave a hung refresh in the way of the next call", async () => {
      vi.useFakeTimers()
      const nearlyExpired = buildTokenSet({
        accessTokenExpiresAt: new Date(Date.now() + 5_000).toISOString(),
      })
      const store = createFakeTokenStore(nearlyExpired)
      let hang = true
      const fake = createFakeAdapter((config) => {
        if (hang) return new Promise<never>(() => {})
        return config.url === "/auth/refresh" ? reply(200, pairBody()) : reply(200, { ok: 1 })
      })
      configureApi({ tokenStore: store, onSessionEnded: vi.fn(), adapter: fake.adapter })

      const first = apiRequest("GET", "/auth/me", { auth: true })
      await vi.advanceTimersByTimeAsync(12_000)
      expect(await first).toEqual({ ok: false, error: { kind: "timeout" } })

      hang = false
      const second = await apiRequest("GET", "/auth/me", { auth: true })
      expect(second.ok).toBe(true)
    })
  })
})
