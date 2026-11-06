import { randomUUID } from "node:crypto"
import { Logger, RequestMethod } from "@nestjs/common"
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AdminController } from "../src/admin/admin.controller"
import { ACCOUNT_RATE_LIMITS } from "../src/common/account-throttler.guard"
import type { AccountLimitName } from "../src/common/account-throttler.guard"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"

// Feature 024 T005 (research R2, R3, R10; contracts/admin-api.md "Guards", "GET /admin/status").

/**
 * One entry per admin route under /admin/players. Each later route task adds its route here, so
 * the SC-003 sweep below covers it: a non-admin gets the same 403 whatever the target and the
 * body, a signed-out caller gets 401, and the per-account limit applies to non-admins too.
 */
interface AdminRoute {
  name: string
  method: "get" | "post"
  path: (targetAccountId: string) => string
  limit: AccountLimitName
  validBody?: (targetAccountId: string) => object
  malformedBody?: object
  /** A path with a malformed query string (a route with no body has no malformed body). */
  malformedPath?: (targetAccountId: string) => string
}

const ADMIN_ROUTES: AdminRoute[] = [
  {
    name: "POST /admin/players/find",
    method: "post",
    path: () => "/admin/players/find",
    limit: "adminFind",
    validBody: (targetAccountId) => ({ query: targetAccountId }),
    malformedBody: { query: 42 },
  },
  {
    name: "POST /admin/players/:accountId/changes",
    method: "post",
    path: (targetAccountId) => `/admin/players/${targetAccountId}/changes`,
    limit: "adminChange",
    validBody: () => ({
      requestId: randomUUID(),
      note: "Test",
      currencies: [{ currency: "gold", direction: "grant", amount: 1 }],
    }),
    malformedBody: { note: 5 },
  },
  {
    name: "GET /admin/players/:accountId/history",
    method: "get",
    path: (targetAccountId) => `/admin/players/${targetAccountId}/history`,
    limit: "adminHistory",
    malformedPath: (targetAccountId) => `/admin/players/${targetAccountId}/history?before=abc`,
  },
]

describe("GET /admin/status", () => {
  const ADMIN_ID = randomUUID()
  let testApp: TestApp
  let admin: TestSession
  let player: TestSession

  beforeEach(async () => {
    testApp = await createTestApp({ config: { adminAccountIds: [ADMIN_ID] } })
    admin = await testApp.createSession("email", { id: ADMIN_ID })
    player = await testApp.createSession("email")
  })

  afterEach(async () => {
    await testApp.close()
  })

  const status = (session?: TestSession) => {
    const request = testApp.http.get("/admin/status")
    return session ? request.set("Authorization", `Bearer ${session.accessToken}`) : request
  }

  it("tells an admin that they are one", async () => {
    const response = await status(admin)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ isAdmin: true })
  })

  it("tells another signed-in account that it is not an admin", async () => {
    const response = await status(player)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ isAdmin: false })
  })

  it("refuses a request without a token with 401", async () => {
    const response = await status()
    expect(response.status).toBe(401)
    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("answers a guest account with isAdmin false", async () => {
    const guest = await testApp.createSession("guest")
    const response = await status(guest)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ isAdmin: false })
  })

  it("answers 429 RATE_LIMITED on the 31st call in a minute", async () => {
    expect(ACCOUNT_RATE_LIMITS.adminStatus).toEqual({ limit: 30, windowMs: 60_000 })
    for (let call = 1; call <= 30; call++) {
      const response = await status(admin)
      if (response.status !== 200) expect.fail(`call ${call} got ${response.status}`)
    }
    const response = await status(admin)
    expect(response.status).toBe(429)
    expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
    expect(response.headers["retry-after"]).toBeDefined()
  })
})

describe("GET /admin/status with no admins configured", () => {
  it("answers false even for the account whose id would be an admin", async () => {
    const adminId = randomUUID()
    const testApp = await createTestApp({ config: { adminAccountIds: [] } })
    try {
      const session = await testApp.createSession("email", { id: adminId })
      const response = await testApp.http
        .get("/admin/status")
        .set("Authorization", `Bearer ${session.accessToken}`)
      expect(response.status).toBe(200)
      expect(response.body).toEqual({ isAdmin: false })
    } finally {
      await testApp.close()
    }
  })
})

describe("admin rate limits", () => {
  it("has the limit of each admin route", () => {
    expect(ACCOUNT_RATE_LIMITS.adminStatus).toEqual({ limit: 30, windowMs: 60_000 })
    expect(ACCOUNT_RATE_LIMITS.adminFind).toEqual({ limit: 60, windowMs: 60_000 })
    expect(ACCOUNT_RATE_LIMITS.adminChange).toEqual({ limit: 30, windowMs: 60_000 })
    expect(ACCOUNT_RATE_LIMITS.adminHistory).toEqual({ limit: 60, windowMs: 60_000 })
  })
})

// SC-003, FR-004: a non-admin learns nothing from any admin route.
describe.each(ADMIN_ROUTES)("admin route sweep: $name", (route) => {
  const ADMIN_ID = randomUUID()
  let testApp: TestApp
  let player: TestSession
  let outsider: TestSession

  beforeEach(async () => {
    testApp = await createTestApp({ config: { adminAccountIds: [ADMIN_ID] } })
    player = await testApp.createSession("email")
    outsider = await testApp.createSession("email")
  })

  afterEach(async () => {
    await testApp.close()
  })

  const call = (
    targetAccountId: string,
    body: object | undefined,
    session?: TestSession,
    pathOverride?: string
  ) => {
    const path = pathOverride ?? route.path(targetAccountId)
    const request = route.method === "get" ? testApp.http.get(path) : testApp.http.post(path)
    const withToken = session
      ? request.set("Authorization", `Bearer ${session.accessToken}`)
      : request
    return body === undefined ? withToken : withToken.send(body)
  }

  it("answers a non-admin with the same 403 for an existing target, a random target and a malformed body", async () => {
    const existing = await call(player.accountId, route.validBody?.(player.accountId), outsider)
    const unknown = await call(randomUUID(), route.validBody?.(randomUUID()), outsider)
    const malformed = await call(player.accountId, route.malformedBody, outsider)
    const responses = [existing, unknown, malformed]
    if (route.malformedPath) {
      responses.push(
        await call(player.accountId, undefined, outsider, route.malformedPath(player.accountId))
      )
    }
    for (const response of responses) {
      expect(response.status).toBe(403)
      expect(response.body).toEqual({ code: "ADMIN_ONLY", message: "Admins only." })
    }
  })

  it("answers a signed-out caller with 401 SESSION_INVALID", async () => {
    const response = await call(player.accountId, route.validBody?.(player.accountId))
    expect(response.status).toBe(401)
    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("rate-limits a non-admin per account before the admin check", async () => {
    const { limit } = ACCOUNT_RATE_LIMITS[route.limit]
    for (let attempt = 1; attempt <= limit; attempt++) {
      const response = await call(player.accountId, route.validBody?.(player.accountId), outsider)
      if (response.status !== 403) expect.fail(`call ${attempt} got ${response.status}`)
    }
    const response = await call(player.accountId, route.validBody?.(player.accountId), outsider)
    expect(response.status).toBe(429)
    expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
  })
})

// T017 (SC-003): the sweep above cannot miss a route that is added later.
describe("admin route sweep coverage", () => {
  const METHOD_NAMES: Record<number, string> = {
    [RequestMethod.GET]: "GET",
    [RequestMethod.POST]: "POST",
    [RequestMethod.PUT]: "PUT",
    [RequestMethod.DELETE]: "DELETE",
    [RequestMethod.PATCH]: "PATCH",
  }

  /** "METHOD /admin/players/<path>" for every route AdminController declares, from Nest's metadata. */
  const declaredRoutes = (): string[] => {
    const controllerPath = Reflect.getMetadata(PATH_METADATA, AdminController) as string
    const routes: string[] = []
    for (const name of Object.getOwnPropertyNames(AdminController.prototype)) {
      if (name === "constructor") continue
      const handler = (AdminController.prototype as unknown as Record<string, object>)[name]
      const routePath = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined
      if (routePath === undefined || method === undefined) continue
      routes.push(`${METHOD_NAMES[method]} /${controllerPath}/${routePath}`)
    }
    return routes
  }

  it("lists all three /admin/players routes, and exactly the ones AdminController declares", () => {
    expect(ADMIN_ROUTES).toHaveLength(3)
    expect(ADMIN_ROUTES.map((route) => route.name).sort()).toEqual(declaredRoutes().sort())
  })
})

// T017 (FR-018): an admin call never writes the looked-up email or the reason to a log.
describe("admin routes write no email or reason to the logs", () => {
  const ADMIN_ID = randomUUID()
  const NOTE = "a-very-private-reason-0042"
  let testApp: TestApp
  let admin: TestSession
  let player: TestSession
  let playerEmail: string
  let spies: ReturnType<typeof vi.spyOn>[] = []
  const logged: string[] = []

  const capture = (args: unknown[]): void => {
    logged.push(args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" "))
  }

  beforeEach(async () => {
    testApp = await createTestApp({ config: { adminAccountIds: [ADMIN_ID] } })
    admin = await testApp.createSession("email", { id: ADMIN_ID })
    player = await testApp.createSession("email")
    const row = await testApp.db.query.accounts.findFirst({
      where: (accounts, { eq }) => eq(accounts.id, player.accountId),
    })
    playerEmail = row!.email!
    logged.length = 0
    spies = [
      ...(["log", "warn", "error", "debug", "verbose", "fatal"] as const).map((method) =>
        vi.spyOn(Logger.prototype, method).mockImplementation((...args: unknown[]) => {
          capture(args)
        })
      ),
      ...(["log", "warn", "error", "info", "debug"] as const).map((method) =>
        vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
          capture(args)
        })
      ),
      vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
        capture([chunk])
        return true
      }),
      vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
        capture([chunk])
        return true
      }),
    ]
  })

  afterEach(async () => {
    for (const spy of spies) spy.mockRestore()
    await testApp.close()
  })

  it("keeps the email and the note out of the logs for a find, a change and a history read", async () => {
    const auth = { Authorization: `Bearer ${admin.accessToken}` }
    const found = await testApp.http
      .post("/admin/players/find")
      .set(auth)
      .send({ query: playerEmail })
    const changed = await testApp.http
      .post(`/admin/players/${player.accountId}/changes`)
      .set(auth)
      .send({
        requestId: randomUUID(),
        note: NOTE,
        currencies: [{ currency: "gold", direction: "grant", amount: 5 }],
      })
    const read = await testApp.http.get(`/admin/players/${player.accountId}/history`).set(auth)
    // A refused call must stay quiet about the email and the note as well.
    const refused = await testApp.http
      .post(`/admin/players/${randomUUID()}/changes`)
      .set(auth)
      .send({
        requestId: randomUUID(),
        note: NOTE,
        currencies: [{ currency: "gold", direction: "remove", amount: 5 }],
      })

    for (const response of [found, changed, read]) {
      expect(response.status, JSON.stringify(response.body)).toBe(200)
    }
    expect(refused.status).toBe(404)
    const everything = logged.join("\n")
    expect(everything).not.toContain(playerEmail)
    expect(everything).not.toContain(NOTE)
  })
})
