import { Body, Controller, Get, Logger, Param, Post, UseGuards } from "@nestjs/common"
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler"
import { IsEmail } from "class-validator"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { apiError, apiErrorWithDetails } from "../src/common/api-error"
import type { ApiErrorCode } from "@/types/api"
import { createTestApp, type TestApp } from "./helpers/testApp"

class EmailBody {
  @IsEmail()
  email!: string
}

// Looks like the error the Postgres driver throws on a unique violation.
class DatabaseError extends Error {
  readonly code = "23505"
  readonly constraint = "accounts_email_unique"
  readonly detail = "Key (email)=(x@y.z) already exists."
  constructor() {
    super('duplicate key value (x@y.z) violates unique constraint "accounts_email_unique"')
    this.name = "DatabaseError"
  }
}

// Looks like the wrapper Drizzle throws: the message carries the query params, the pg error is the cause.
class DrizzleQueryError extends Error {
  constructor(readonly cause: unknown) {
    super("Failed query: insert into accounts ... params: x@y.z")
    this.name = "DrizzleQueryError"
  }
}

@Controller("__test")
class TestOnlyController {
  @Get("throw")
  throwPlainError(): never {
    throw new Error("boom")
  }

  @Get("db-error")
  throwDatabaseError(): never {
    throw new DatabaseError()
  }

  @Get("drizzle-error")
  throwDrizzleError(): never {
    throw new DrizzleQueryError(new DatabaseError())
  }

  @Get("coded/:code")
  throwCoded(@Param("code") code: string): never {
    return apiError(409, code as ApiErrorCode, "A coded refusal.")
  }

  @Get("run-active")
  throwRunActive(): never {
    return apiErrorWithDetails(409, "RUN_ACTIVE", "A run is already active.", {
      runId: "11111111-1111-4111-8111-111111111111",
      sameDevice: true,
    })
  }

  @Get("balance-too-low")
  throwBalanceTooLow(): never {
    return apiErrorWithDetails(409, "BALANCE_TOO_LOW", "Not enough.", {
      currency: "purity_stone",
      owned: 2,
      requested: 5,
    })
  }

  @Get("balance-too-high")
  throwBalanceTooHigh(): never {
    return apiErrorWithDetails(409, "BALANCE_TOO_HIGH", "Too much.", {
      currency: "gold",
      owned: 2_147_483_000,
      max: 2_147_483_647,
    })
  }

  @Get("run-not-resumable")
  throwRunNotResumable(): never {
    return apiErrorWithDetails(409, "RUN_NOT_RESUMABLE", "The run cannot be resumed.", {
      reason: "other_device",
    })
  }

  @Get("limited")
  @UseGuards(ThrottlerGuard)
  limited(): { ok: true } {
    return { ok: true }
  }

  @Post("validate")
  validate(@Body() body: EmailBody): EmailBody {
    return body
  }
}

const ALLOWED_ORIGIN = "http://localhost:5173"

describe("HTTP plumbing", () => {
  let testApp: TestApp
  const logged: string[] = []

  function captureLogs(): void {
    logged.length = 0
    for (const method of ["log", "warn", "error", "debug", "verbose", "fatal"] as const) {
      vi.spyOn(Logger.prototype, method).mockImplementation((...args: unknown[]) => {
        logged.push(
          args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" ")
        )
      })
    }
  }

  beforeEach(async () => {
    testApp = await createTestApp({
      controllers: [TestOnlyController],
      imports: [ThrottlerModule.forRoot([{ name: "short", ttl: 30_000, limit: 1 }])],
    })
    captureLogs()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await testApp.close()
  })

  it("answers an unexpected error with a generic 500 INTERNAL and no stack", async () => {
    const response = await testApp.http.get("/__test/throw")
    expect(response.status).toBe(500)
    expect(response.body.code).toBe("INTERNAL")
    expect(typeof response.body.message).toBe("string")
    const raw = JSON.stringify(response.body)
    expect(raw).not.toContain("boom")
    expect(raw).not.toContain("at ")
    expect(raw).not.toContain("stack")
  })

  it.each([
    "RUN_ACTIVE",
    "RUN_NOT_RESUMABLE",
    "RUN_NOT_ACTIVE",
    "RUN_OTHER_DEVICE",
    "CLAIM_REFUSED",
    "NOT_ENOUGH_DIAMONDS",
    "NOT_ENOUGH_POINTS",
    "ITEM_NOT_FOUND",
    "NODE_LOCKED",
    "STAGE_LOCKED",
    "HARD_LOCKED", // feature 042
    "MAX_LEVEL",
    "INVALID_ACTION",
    // Feature 011 T005: without an entry in the filter's code list these would come out as INTERNAL.
    "NOT_ENOUGH_STONES",
    "NOT_ENOUGH_PURITY_STONES",
    "ITEM_NOT_ENHANCEABLE",
    "ITEM_ALREADY_ENHANCED",
    "ITEM_NOT_ENHANCED",
    // Feature 031 T003
    "ITEM_WRONG_CLASS",
    // Feature 014 T008
    "NODE_MAXED",
    "NODE_FORK_LOCKED",
    // Feature 024 T002
    "ADMIN_ONLY",
    "PLAYER_NOT_FOUND",
    "BALANCE_TOO_LOW",
    "BALANCE_TOO_HIGH",
  ])("passes the %s error code through unchanged", async (code) => {
    const response = await testApp.http.get(`/__test/coded/${code}`)
    expect(response.status).toBe(409)
    expect(response.body).toEqual({ code, message: "A coded refusal." })
  })

  it("passes the typed details of RUN_ACTIVE through unchanged (T067)", async () => {
    const response = await testApp.http.get("/__test/run-active")
    expect(response.status).toBe(409)
    expect(response.body).toEqual({
      code: "RUN_ACTIVE",
      message: "A run is already active.",
      details: { runId: "11111111-1111-4111-8111-111111111111", sameDevice: true },
    })
  })

  it("passes the typed details of RUN_NOT_RESUMABLE through unchanged (T067)", async () => {
    const response = await testApp.http.get("/__test/run-not-resumable")
    expect(response.status).toBe(409)
    expect(response.body).toEqual({
      code: "RUN_NOT_RESUMABLE",
      message: "The run cannot be resumed.",
      details: { reason: "other_device" },
    })
  })

  it("passes the typed details of BALANCE_TOO_LOW through unchanged (feature 024 T002)", async () => {
    const response = await testApp.http.get("/__test/balance-too-low")
    expect(response.status).toBe(409)
    expect(response.body).toEqual({
      code: "BALANCE_TOO_LOW",
      message: "Not enough.",
      details: { currency: "purity_stone", owned: 2, requested: 5 },
    })
  })

  it("passes the typed details of BALANCE_TOO_HIGH through unchanged (feature 024 T002)", async () => {
    const response = await testApp.http.get("/__test/balance-too-high")
    expect(response.status).toBe(409)
    expect(response.body).toEqual({
      code: "BALANCE_TOO_HIGH",
      message: "Too much.",
      details: { currency: "gold", owned: 2_147_483_000, max: 2_147_483_647 },
    })
  })

  it("rejects an invalid body with 400 VALIDATION_FAILED and per-field messages", async () => {
    const response = await testApp.http.post("/__test/validate").send({ email: "x", extra: 1 })
    expect(response.status).toBe(400)
    expect(response.body.code).toBe("VALIDATION_FAILED")
    expect(typeof response.body.fields.email).toBe("string")
  })

  it("rejects unknown fields", async () => {
    const response = await testApp.http.post("/__test/validate").send({ email: "a@b.co", extra: 1 })
    expect(response.status).toBe(400)
    expect(response.body.code).toBe("VALIDATION_FAILED")
  })

  it("accepts a valid body", async () => {
    const response = await testApp.http.post("/__test/validate").send({ email: "a@b.co" })
    expect(response.status).toBe(201)
    expect(response.body).toEqual({ email: "a@b.co" })
  })

  it("echoes an allowed origin on a CORS preflight and allows Authorization", async () => {
    const response = await testApp.http
      .options("/health")
      .set("Origin", ALLOWED_ORIGIN)
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "Authorization")
    expect(response.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN)
    expect(response.headers["access-control-allow-headers"]).toContain("Authorization")
  })

  it("allows the X-Device-Key header on a CORS preflight (T021)", async () => {
    const response = await testApp.http
      .options("/player/state")
      .set("Origin", ALLOWED_ORIGIN)
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "Authorization, X-Device-Key")
    expect(response.headers["access-control-allow-headers"]).toMatch(/x-device-key/i)
    expect(response.headers["access-control-allow-headers"]).toContain("Authorization")
  })

  it("lets a browser cache the preflight for 600 seconds (feature 029)", async () => {
    const response = await testApp.http
      .options("/health")
      .set("Origin", ALLOWED_ORIGIN)
      .set("Access-Control-Request-Method", "GET")
      .set("Access-Control-Request-Headers", "Authorization, Content-Type, X-Device-Key")
    expect(response.headers["access-control-max-age"]).toBe("600")
    expect(response.headers["access-control-allow-headers"]).toBe(
      "Authorization,Content-Type,X-Device-Key"
    )
  })

  it("sends no allow-origin header to another origin", async () => {
    const response = await testApp.http
      .options("/health")
      .set("Origin", "https://evil.example.com")
      .set("Access-Control-Request-Method", "GET")
    expect(response.headers["access-control-allow-origin"]).toBeUndefined()
  })

  it("does not send X-Powered-By", async () => {
    const response = await testApp.http.get("/health")
    expect(response.headers["x-powered-by"]).toBeUndefined()
  })

  it("logs a database error by name, code and constraint only", async () => {
    const response = await testApp.http.get("/__test/db-error")
    expect(response.status).toBe(500)
    expect(response.body.code).toBe("INTERNAL")
    const output = logged.join("\n")
    expect(output).toContain("23505")
    expect(output).toContain("accounts_email_unique")
    expect(output).not.toContain("x@y.z")
  })

  it("logs a Drizzle-wrapped database error by name, code and constraint only", async () => {
    const response = await testApp.http.get("/__test/drizzle-error")
    expect(response.status).toBe(500)
    const output = logged.join("\n")
    expect(output).toContain("23505")
    expect(output).toContain("accounts_email_unique")
    expect(output).not.toContain("x@y.z")
    expect(output).not.toContain("params")
  })

  it("answers an oversized body with 413 VALIDATION_FAILED and logs no server error", async () => {
    const response = await testApp.http
      .post("/__test/validate")
      .send({ email: "a@b.co", padding: "x".repeat(200 * 1024) })
    expect(response.status).toBe(413)
    expect(response.body.code).toBe("VALIDATION_FAILED")
    expect(logged.join("\n")).not.toContain("Error")
  })

  it("answers an unknown route with 404 INTERNAL", async () => {
    const response = await testApp.http.get("/nope")
    expect(response.status).toBe(404)
    expect(response.body.code).toBe("INTERNAL")
  })

  it("sends the real wait from a named throttler as Retry-After", async () => {
    expect((await testApp.http.get("/__test/limited")).status).toBe(200)
    const blocked = await testApp.http.get("/__test/limited")
    expect(blocked.status).toBe(429)
    expect(blocked.body.code).toBe("RATE_LIMITED")
    expect(blocked.headers["retry-after"]).toBe("30")
  })

  it("returns the caller IP from GET /health/ip, honouring X-Forwarded-For with TRUST_PROXY=1", async () => {
    const response = await testApp.http.get("/health/ip").set("X-Forwarded-For", "203.0.113.7")
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ ip: "203.0.113.7" })
  })

  it("ignores X-Forwarded-For when TRUST_PROXY=0", async () => {
    const untrusted = await createTestApp({ config: { trustProxy: 0 } })
    try {
      const response = await untrusted.http.get("/health/ip").set("X-Forwarded-For", "203.0.113.7")
      expect(response.status).toBe(200)
      expect(response.body.ip).not.toBe("203.0.113.7")
    } finally {
      await untrusted.close()
    }
  })
})
