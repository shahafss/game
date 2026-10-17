import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { Controller, Get, UseGuards } from "@nestjs/common"
import { AccessTokenGuard } from "../src/auth/access-token.guard"
import { CurrentSession } from "../src/auth/current-session.decorator"
import type { CurrentSessionInfo } from "../src/auth/current-session.decorator"
import { generateToken } from "../src/auth/tokens"
import { AuthModule } from "../src/auth/auth.module"
import { createMovableClock } from "./helpers/fixtures"
import { createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"
import type { TokenPairResponse } from "@/types/api"

@Controller("__test")
class MeController {
  @Get("me")
  @UseGuards(AccessTokenGuard)
  me(@CurrentSession() session: CurrentSessionInfo): CurrentSessionInfo {
    return session
  }
}

const START = new Date("2026-03-01T10:00:00.000Z")
const SECOND_MS = 1000

describe("POST /auth/refresh", () => {
  let testApp: TestApp
  let time: ReturnType<typeof createMovableClock>

  beforeEach(async () => {
    time = createMovableClock(START)
    testApp = await createTestApp({
      controllers: [MeController],
      imports: [AuthModule],
      clock: time.clock,
    })
  })

  afterEach(async () => {
    await testApp.close()
  })

  it("returns a new token pair for a valid refresh token", async () => {
    const session = await testApp.createSession("email")
    const response = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(200)

    const body = response.body as TokenPairResponse
    expect(body.accessTokenExpiresIn).toBe(600)
    expect(body.refreshToken).not.toBe(session.refreshToken)
    expect(body.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(body.accessToken).toBeTruthy()
    expect(body.account.id).toBe(session.accountId)
    expect(body.account.kind).toBe("email")
    expect(Object.keys(body.account).sort()).toEqual([
      "createdAt",
      "email",
      "emailVerified",
      "hasProgress",
      "id",
      "kind",
    ])

    await testApp.http
      .get("/__test/me")
      .set("Authorization", `Bearer ${body.accessToken}`)
      .expect(200)
  })

  it("theft: a stale token ends the session and refuses its access tokens at once", async () => {
    const session = await testApp.createSession("guest")
    const holderA = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(200)
    const holderB = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: session.refreshToken })
      .expect(200)

    time.advanceMs(31 * SECOND_MS)
    const stolen = (holderA.body as TokenPairResponse).refreshToken
    const response = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: stolen })
      .expect(401)
    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })

    await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: (holderB.body as TokenPairResponse).refreshToken })
      .expect(401)
    const earlierAccessToken = (holderB.body as TokenPairResponse).accessToken
    const guarded = await testApp.http
      .get("/__test/me")
      .set("Authorization", `Bearer ${earlierAccessToken}`)
      .expect(401)
    expect(guarded.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("refuses an unknown token", async () => {
    const response = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: generateToken() })
      .expect(401)
    expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
  })

  it("refuses a body without a refresh token", async () => {
    const response = await testApp.http.post("/auth/refresh").send({}).expect(400)
    expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" })
  })

  it("rate limits the 31st refresh from one IP within a minute", async () => {
    for (let attempt = 0; attempt < 30; attempt++) {
      await testApp.http.post("/auth/refresh").send({ refreshToken: generateToken() }).expect(401)
    }
    const response = await testApp.http
      .post("/auth/refresh")
      .send({ refreshToken: generateToken() })
      .expect(429)
    expect(response.body).toMatchObject({ code: "RATE_LIMITED" })
    expect(Number(response.headers["retry-after"])).toBeGreaterThan(0)
  })
})
