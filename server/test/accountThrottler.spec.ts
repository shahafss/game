import { Controller, Get, UseGuards } from "@nestjs/common"
import { Throttle } from "@nestjs/throttler"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { AccessTokenGuard } from "../src/auth/access-token.guard"
import { AuthModule } from "../src/auth/auth.module"
import {
  ACCOUNT_RATE_LIMITS,
  AccountRateLimit,
  AccountThrottlerGuard,
  PLAYER_API_IP_THROTTLE,
} from "../src/common/account-throttler.guard"
import { createMovableClock } from "./helpers/fixtures"
import { createTestApp } from "./helpers/testApp"
import type { TestApp, TestSession } from "./helpers/testApp"

// Feature 007 T016 (research R12, Constitution VII): per-account limits on top of the per-IP
// throttle. A dummy controller stands in for the player and run controllers (T021, T029).

@Controller("__test")
@UseGuards(AccessTokenGuard, AccountThrottlerGuard)
class LimitedController {
  @Get("three")
  @AccountRateLimit({ limit: 3, windowMs: 60_000 })
  three(): { ok: true } {
    return { ok: true }
  }

  @Get("one")
  @AccountRateLimit({ limit: 1, windowMs: 60_000 })
  one(): { ok: true } {
    return { ok: true }
  }

  // Forgotten on purpose: the guard must not let a route through without a limit.
  @Get("unlimited")
  unlimited(): { ok: true } {
    return { ok: true }
  }
}

@Controller("__ip")
class IpController {
  @Get("player-api")
  @Throttle(PLAYER_API_IP_THROTTLE)
  playerApi(): { ok: true } {
    return { ok: true }
  }
}

const START = new Date("2026-10-15T10:00:00.000Z")

describe("AccountThrottlerGuard", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>
  let first: TestSession
  let second: TestSession

  beforeEach(async () => {
    time = createMovableClock(START)
    testApp = await createTestApp({
      controllers: [LimitedController, IpController],
      imports: [AuthModule],
      clock: time.clock,
    })
    first = await testApp.createSession("guest")
    second = await testApp.createSession("guest")
  })

  afterEach(async () => {
    await testApp.close()
  })

  const get = (path: string, session: TestSession, forwardedFor = "10.0.0.1") =>
    testApp.http
      .get(path)
      .set("Authorization", `Bearer ${session.accessToken}`)
      .set("X-Forwarded-For", forwardedFor)

  it("allows requests up to the route's limit", async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await get("/__test/three", first).expect(200)
    }
  })

  it("answers 429 RATE_LIMITED with Retry-After once the limit is passed", async () => {
    for (let attempt = 0; attempt < 3; attempt++) await get("/__test/three", first).expect(200)

    const response = await get("/__test/three", first).expect(429)

    expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
    expect(response.headers["retry-after"]).toBe("60")
  })

  it("counts down Retry-After and starts a new window afterwards", async () => {
    for (let attempt = 0; attempt < 3; attempt++) await get("/__test/three", first).expect(200)

    time.advanceMs(45_000)
    const blocked = await get("/__test/three", first).expect(429)
    expect(blocked.headers["retry-after"]).toBe("15")

    time.advanceMs(15_000)
    await get("/__test/three", first).expect(200)
  })

  it("limits per account: another account is not affected", async () => {
    for (let attempt = 0; attempt < 3; attempt++) await get("/__test/three", first).expect(200)
    await get("/__test/three", first).expect(429)

    await get("/__test/three", second).expect(200)
  })

  it("limits per route: another route has its own count", async () => {
    for (let attempt = 0; attempt < 3; attempt++) await get("/__test/three", first).expect(200)
    await get("/__test/three", first).expect(429)

    await get("/__test/one", first).expect(200)
    await get("/__test/one", first).expect(429)
  })

  it("cannot be avoided by changing the IP address", async () => {
    await get("/__test/one", first, "10.0.0.1").expect(200)
    await get("/__test/one", first, "10.0.0.2").expect(429)
  })

  it("does not count the same IP address against different accounts", async () => {
    await get("/__test/one", first, "10.0.0.1").expect(200)
    await get("/__test/one", second, "10.0.0.1").expect(200)
  })

  it("refuses a request without a session before counting anything", async () => {
    const response = await testApp.http.get("/__test/one").expect(401)
    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
    await get("/__test/one", first).expect(200)
  })

  it("fails closed on a route that has no limit configured", async () => {
    const response = await get("/__test/unlimited", first).expect(500)
    expect(response.body).toMatchObject({ code: "INTERNAL" })
  })
})

describe("account rate limits (research R12)", () => {
  it("has the limit of each player and run route", () => {
    expect(ACCOUNT_RATE_LIMITS).toEqual({
      playerActions: { limit: 120, windowMs: 60_000 },
      playerState: { limit: 60, windowMs: 60_000 },
      runStart: { limit: 120, windowMs: 3_600_000 },
      runClaims: { limit: 300, windowMs: 60_000 },
      runPing: { limit: 10, windowMs: 60_000 },
      runEnd: { limit: 60, windowMs: 3_600_000 },
      runAbandon: { limit: 60, windowMs: 3_600_000 },
      runResume: { limit: 60, windowMs: 3_600_000 },
      // Feature 024 admin limits
      adminStatus: { limit: 30, windowMs: 60_000 },
      adminFind: { limit: 60, windowMs: 60_000 },
      adminChange: { limit: 30, windowMs: 60_000 },
      adminHistory: { limit: 60, windowMs: 60_000 },
    })
  })

  it("has a per-IP backstop of 1,200 per minute for the player and run controllers", () => {
    expect(PLAYER_API_IP_THROTTLE).toEqual({ default: { limit: 1_200, ttl: 60_000 } })
  })
})

describe("per-IP throttle of the player and run controllers", () => {
  let testApp: TestApp

  beforeEach(async () => {
    testApp = await createTestApp({ controllers: [IpController] })
  })

  afterEach(async () => {
    await testApp.close()
  })

  it("allows 1,200 requests a minute from one IP and refuses the next", async () => {
    for (let attempt = 0; attempt < 1_200; attempt++) {
      const response = await testApp.http.get("/__ip/player-api").set("X-Forwarded-For", "10.9.9.9")
      if (response.status !== 200) expect.fail(`request ${attempt + 1} got ${response.status}`)
    }

    const blocked = await testApp.http.get("/__ip/player-api").set("X-Forwarded-For", "10.9.9.9")
    expect(blocked.status).toBe(429)
    expect(blocked.body).toMatchObject({ code: "RATE_LIMITED" })
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0)
  }, 60_000)
})

describe("RATE_LIMIT_PROFILE=test", () => {
  let testApp: TestApp | null = null

  afterEach(async () => {
    await testApp?.close()
    testApp = null
  })

  it("keeps the production limit of 10 guests per hour from one IP by default", async () => {
    testApp = await createTestApp()
    for (let attempt = 0; attempt < 10; attempt++) {
      await testApp.http.post("/auth/guest").set("X-Forwarded-For", "10.1.1.1").expect(201)
    }
    await testApp.http.post("/auth/guest").set("X-Forwarded-For", "10.1.1.1").expect(429)
  })

  it("multiplies the per-IP auth-route limits by 100", async () => {
    testApp = await createTestApp({ config: { rateLimitProfile: "test" } })
    for (let attempt = 0; attempt < 25; attempt++) {
      await testApp.http.post("/auth/guest").set("X-Forwarded-For", "10.1.1.1").expect(201)
    }
  }, 60_000)

  it("does not change the limit of routes outside the auth list", async () => {
    testApp = await createTestApp({ config: { rateLimitProfile: "test" } })
    // The global 120 per minute stays: /health is not an auth route.
    for (let attempt = 0; attempt < 120; attempt++) {
      await testApp.http.get("/health").set("X-Forwarded-For", "10.2.2.2").expect(200)
    }
    await testApp.http.get("/health").set("X-Forwarded-For", "10.2.2.2").expect(429)
  }, 60_000)
})
