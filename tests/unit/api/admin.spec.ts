import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { configureApi } from "@/api/http"
import * as adminApi from "@/api/admin"
import type { AdminChangeRequest } from "@/types/admin"
import {
  createFakeAdapter,
  createFakeTokenStore,
  buildTokenSet,
  authorizationOf,
  errorBody,
  reply,
} from "./apiTestKit"

// Feature 024 T007 (contracts/admin-api.md): one typed function per admin route.

const setup = (handler = () => reply(200, {})) => {
  const fake = createFakeAdapter(handler)
  configureApi({
    tokenStore: createFakeTokenStore(buildTokenSet()),
    onSessionEnded: vi.fn(),
    adapter: fake.adapter,
  })
  return fake.calls
}

describe("src/api/admin", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_API_BASE_URL", "http://api.test")
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("getAdminStatus sends an authenticated GET /admin/status", async () => {
    const calls = setup(() => reply(200, { isAdmin: true }))

    const result = await adminApi.getAdminStatus()

    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe("get")
    expect(calls[0].url).toBe("/admin/status")
    expect(authorizationOf(calls[0])).toBe("Bearer access-1")
    expect(calls[0].data).toBeUndefined()
    expect(result).toEqual({ ok: true, data: { isAdmin: true } })
  })

  it("findPlayer sends an authenticated POST /admin/players/find with the query in the body only", async () => {
    const calls = setup()

    await adminApi.findPlayer("Player@Example.com")

    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe("post")
    expect(calls[0].url).toBe("/admin/players/find")
    expect(calls[0].url).not.toContain("Player")
    expect(calls[0].params).toBeUndefined()
    expect(authorizationOf(calls[0])).toBe("Bearer access-1")
    expect(JSON.parse(String(calls[0].data))).toEqual({ query: "Player@Example.com" })
  })

  it("applyAdminChange posts the request to /admin/players/<id>/changes with auth", async () => {
    const calls = setup()
    const request: AdminChangeRequest = {
      requestId: "6f1c0b2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c",
      note: "Refund",
      currencies: [{ currency: "gold", direction: "grant", amount: 500 }],
    }

    await adminApi.applyAdminChange("9b2e5c1a-1d3f-4b7a-8c9e-2f4a6b8c0d1e", request)

    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe("post")
    expect(calls[0].url).toBe("/admin/players/9b2e5c1a-1d3f-4b7a-8c9e-2f4a6b8c0d1e/changes")
    expect(calls[0].params).toBeUndefined()
    expect(authorizationOf(calls[0])).toBe("Bearer access-1")
    expect(JSON.parse(String(calls[0].data))).toEqual(request)
  })

  it("getAdminHistory sends an authenticated GET without a query for the first page", async () => {
    const calls = setup(() => reply(200, { changes: [], nextBefore: null }))

    const result = await adminApi.getAdminHistory("9b2e5c1a-1d3f-4b7a-8c9e-2f4a6b8c0d1e")

    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe("get")
    expect(calls[0].url).toBe("/admin/players/9b2e5c1a-1d3f-4b7a-8c9e-2f4a6b8c0d1e/history")
    expect(calls[0].url).not.toContain("before")
    expect(authorizationOf(calls[0])).toBe("Bearer access-1")
    expect(calls[0].data).toBeUndefined()
    expect(result).toEqual({ ok: true, data: { changes: [], nextBefore: null } })
  })

  it("getAdminHistory puts before in the query only when given", async () => {
    const calls = setup(() => reply(200, { changes: [], nextBefore: null }))

    await adminApi.getAdminHistory("9b2e5c1a-1d3f-4b7a-8c9e-2f4a6b8c0d1e", 4021)

    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe("get")
    expect(calls[0].url).toBe("/admin/players/9b2e5c1a-1d3f-4b7a-8c9e-2f4a6b8c0d1e/history?before=4021")
  })

  it("returns a refusal as a failure with the server's code", async () => {
    setup(() => reply(404, errorBody("PLAYER_NOT_FOUND")))

    const result = await adminApi.findPlayer("nobody@example.com")

    expect(result).toMatchObject({
      ok: false,
      error: { kind: "api", status: 404, body: { code: "PLAYER_NOT_FOUND" } },
    })
  })
})
