import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import type { ApiResult } from "@/api/client"
import type * as ConnectionModule from "@/composables/useConnection"

// Feature 007 T019 (research R9): the connection status behind the "connection required" screen
// and the in-run pause. It follows the browser's online/offline events and the outcome of the
// API calls the game makes.

const apiRequestMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", () => ({ apiRequest: apiRequestMock }))

type UseConnectionModule = typeof ConnectionModule

const setNavigatorOnline = (online: boolean): void => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online)
}

const ok = (): ApiResult<unknown> => ({ ok: true, data: {} })
const failure = (
  error: Extract<ApiResult<unknown>, { ok: false }>["error"]
): ApiResult<unknown> => ({
  ok: false,
  error,
})
const apiError = (status: number): ApiResult<unknown> =>
  failure({ kind: "api", status, body: { code: "INTERNAL", message: "x" } })

describe("useConnection", () => {
  let connection: UseConnectionModule
  const disposers: Array<() => void> = []

  const load = async (online = true): Promise<UseConnectionModule> => {
    setNavigatorOnline(online)
    vi.resetModules()
    connection = await import("@/composables/useConnection")
    return connection
  }

  const install = (): (() => void) => {
    const dispose = connection.installConnection()
    disposers.push(dispose)
    return dispose
  }

  beforeEach(() => {
    apiRequestMock.mockReset()
  })

  afterEach(() => {
    while (disposers.length > 0) disposers.pop()?.()
    vi.restoreAllMocks()
  })

  describe("status from the browser", () => {
    it("is online when the browser says so", async () => {
      await load(true)
      install()
      expect(connection.useConnection().status.value).toBe("online")
    })

    it("is offline when the browser says so at install", async () => {
      await load(false)
      install()
      expect(connection.useConnection().status.value).toBe("offline")
    })

    it("follows the offline and online events", async () => {
      await load(true)
      install()
      const { status } = connection.useConnection()

      setNavigatorOnline(false)
      window.dispatchEvent(new Event("offline"))
      expect(status.value).toBe("offline")

      setNavigatorOnline(true)
      window.dispatchEvent(new Event("online"))
      expect(status.value).toBe("online")
    })
  })

  describe("reportResult", () => {
    it.each([
      ["a network error", failure({ kind: "unreachable" })],
      ["a timeout", failure({ kind: "timeout" })],
      ["a 502", apiError(502)],
      ["a 503", apiError(503)],
      ["a 504", apiError(504)],
    ])("turns %s into server-unreachable", async (_label, outcome) => {
      await load(true)
      install()
      const { status, reportResult } = connection.useConnection()

      reportResult(outcome)

      expect(status.value).toBe("server-unreachable")
    })

    it("returns to online after any success", async () => {
      await load(true)
      install()
      const { status, reportResult } = connection.useConnection()
      reportResult(failure({ kind: "unreachable" }))

      reportResult(ok())

      expect(status.value).toBe("online")
    })

    it("treats a refusal from the server (a 4xx) as proof that the server answers", async () => {
      await load(true)
      install()
      const { status, reportResult } = connection.useConnection()
      reportResult(failure({ kind: "unreachable" }))

      reportResult(apiError(409))

      expect(status.value).toBe("online")
    })

    it("does not change the status when no server is configured", async () => {
      await load(true)
      install()
      const { status, reportResult } = connection.useConnection()
      reportResult(failure({ kind: "unreachable" }))

      reportResult(failure({ kind: "disabled" }))

      expect(status.value).toBe("server-unreachable")
    })

    it("stays offline while the browser is offline, whatever the calls report", async () => {
      await load(false)
      install()
      const { status, reportResult } = connection.useConnection()

      reportResult(ok())
      expect(status.value).toBe("offline")

      reportResult(failure({ kind: "unreachable" }))
      expect(status.value).toBe("offline")
    })

    it("shows server-unreachable again after the browser comes back online only once a call fails", async () => {
      await load(true)
      install()
      const { status, reportResult } = connection.useConnection()
      reportResult(failure({ kind: "unreachable" }))

      setNavigatorOnline(false)
      window.dispatchEvent(new Event("offline"))
      setNavigatorOnline(true)
      window.dispatchEvent(new Event("online"))

      expect(status.value).toBe("online")
      reportResult(failure({ kind: "unreachable" }))
      expect(status.value).toBe("server-unreachable")
    })
  })

  describe("retry", () => {
    it("probes GET /health and goes online when the server answers", async () => {
      await load(true)
      install()
      const { status, reportResult, retry } = connection.useConnection()
      reportResult(failure({ kind: "unreachable" }))
      apiRequestMock.mockResolvedValue(ok())

      const result = await retry()

      expect(apiRequestMock).toHaveBeenCalledTimes(1)
      expect(apiRequestMock).toHaveBeenCalledWith("GET", "/health")
      expect(result).toBe("online")
      expect(status.value).toBe("online")
    })

    it("stays server-unreachable when the probe fails", async () => {
      await load(true)
      install()
      const { status, retry } = connection.useConnection()
      apiRequestMock.mockResolvedValue(failure({ kind: "unreachable" }))

      const result = await retry()

      expect(result).toBe("server-unreachable")
      expect(status.value).toBe("server-unreachable")
    })

    it("returns offline when the browser is offline", async () => {
      await load(false)
      install()
      const { retry } = connection.useConnection()
      apiRequestMock.mockResolvedValue(failure({ kind: "offline" }))

      expect(await retry()).toBe("offline")
    })
  })

  describe("install and dispose", () => {
    it("removes its listeners on dispose, so later events change nothing", async () => {
      await load(true)
      const dispose = install()
      const { status } = connection.useConnection()

      dispose()
      setNavigatorOnline(false)
      window.dispatchEvent(new Event("offline"))

      expect(status.value).toBe("online")
    })

    it("adds exactly one online and one offline listener per install and removes the same ones", async () => {
      await load(true)
      const added = vi.spyOn(window, "addEventListener")
      const removed = vi.spyOn(window, "removeEventListener")

      const dispose = install()
      const listeners = added.mock.calls.filter(([type]) => type === "online" || type === "offline")
      expect(listeners.map(([type]) => type).sort()).toEqual(["offline", "online"])

      dispose()
      for (const [type, listener] of listeners) {
        expect(removed).toHaveBeenCalledWith(type, listener)
      }
    })

    it("can be disposed twice", async () => {
      await load(true)
      const dispose = install()
      dispose()
      expect(() => dispose()).not.toThrow()
    })

    it("reads the browser state again on a new install", async () => {
      await load(true)
      const first = install()
      first()
      setNavigatorOnline(false)

      install()

      expect(connection.useConnection().status.value).toBe("offline")
    })
  })
})
