import { Controller, Get, UseGuards } from "@nestjs/common"
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host"
import { JwtService } from "@nestjs/jwt"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { AccessTokenGuard } from "../src/auth/access-token.guard"
import { AccessTokensService } from "../src/auth/access-tokens.service"
import { AuthModule } from "../src/auth/auth.module"
import { CurrentSession } from "../src/auth/current-session.decorator"
import type { CurrentSessionInfo } from "../src/auth/current-session.decorator"
import { RevocationList } from "../src/auth/revocation-list"
import { expectApiErrorSync } from "./helpers/apiErrors"
import { createMovableClock } from "./helpers/fixtures"
import { TEST_CONFIG, createTestApp } from "./helpers/testApp"
import type { TestApp } from "./helpers/testApp"

@Controller("__test")
class MeController {
  @Get("me")
  @UseGuards(AccessTokenGuard)
  me(@CurrentSession() session: CurrentSessionInfo): CurrentSessionInfo {
    return session
  }
}

const SUBJECT = {
  accountId: "11111111-1111-4111-8111-111111111111",
  sessionId: "22222222-2222-4222-8222-222222222222",
  kind: "email" as const,
}
const MINUTE_MS = 60_000

describe("AccessTokenGuard", () => {
  describe("over HTTP", () => {
    let testApp: TestApp
    let time: ReturnType<typeof createMovableClock>
    let tokens: AccessTokensService
    let revocations: RevocationList

    async function boot(start: Date): Promise<void> {
      time = createMovableClock(start)
      testApp = await createTestApp({
        controllers: [MeController],
        imports: [AuthModule],
        clock: time.clock,
      })
      tokens = testApp.app.get(AccessTokensService)
      revocations = testApp.app.get(RevocationList)
    }

    beforeEach(async () => {
      await boot(new Date("2026-03-01T10:00:00.000Z"))
    })

    afterEach(async () => {
      await testApp.close()
    })

    it("refuses a missing header", async () => {
      const response = await testApp.http.get("/__test/me").expect(401)
      expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
    })

    it("refuses garbage", async () => {
      const response = await testApp.http
        .get("/__test/me")
        .set("Authorization", "Bearer garbage")
        .expect(401)
      expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
    })

    it("accepts a valid token and attaches the claims", async () => {
      const { token } = tokens.issue(SUBJECT)
      const response = await testApp.http
        .get("/__test/me")
        .set("Authorization", `Bearer ${token}`)
        .expect(200)
      expect(response.body).toEqual(SUBJECT)
    })

    it("refuses an expired token with TOKEN_EXPIRED", async () => {
      const { token } = tokens.issue(SUBJECT)
      time.advanceMs(11 * MINUTE_MS)
      const response = await testApp.http
        .get("/__test/me")
        .set("Authorization", `Bearer ${token}`)
        .expect(401)
      expect(response.body).toMatchObject({ code: "TOKEN_EXPIRED" })
    })

    it("refuses a token whose sid was revoked, immediately", async () => {
      const { token } = tokens.issue(SUBJECT)
      revocations.revokeSessions([SUBJECT.sessionId])
      const response = await testApp.http
        .get("/__test/me")
        .set("Authorization", `Bearer ${token}`)
        .expect(401)
      expect(response.body).toMatchObject({ code: "SESSION_INVALID" })
    })

    it("answers TOKEN_EXPIRED for a token issued before the server booted", async () => {
      await testApp.close()
      // Boot at 10:00:05, then issue a token with the clock set back to 10:00:00.
      await boot(new Date("2026-03-01T10:00:05.000Z"))
      time.set(new Date("2026-03-01T10:00:00.000Z"))
      const { token } = tokens.issue(SUBJECT)
      time.set(new Date("2026-03-01T10:00:06.000Z"))
      const response = await testApp.http
        .get("/__test/me")
        .set("Authorization", `Bearer ${token}`)
        .expect(401)
      expect(response.body).toMatchObject({ code: "TOKEN_EXPIRED" })
    })

    it("accepts a token issued in the same second as boot", async () => {
      await testApp.close()
      await boot(new Date("2026-03-01T10:00:00.900Z"))
      time.set(new Date("2026-03-01T10:00:00.950Z"))
      const { token } = tokens.issue(SUBJECT)
      await testApp.http.get("/__test/me").set("Authorization", `Bearer ${token}`).expect(200)
    })
  })

  // The guard has no database provider at all: building it needs only the token service and the
  // revocation list, so it cannot query.
  it("is stateless: it works with no database", () => {
    const time = createMovableClock(new Date("2026-03-01T10:00:00.000Z"))
    const tokens = new AccessTokensService(
      new JwtService({ secret: TEST_CONFIG.jwtAccessSecret }),
      time.clock
    )
    const guard = new AccessTokenGuard(tokens, new RevocationList(time.clock))
    const request: { headers: Record<string, string>; currentSession?: CurrentSessionInfo } = {
      headers: { authorization: `Bearer ${tokens.issue(SUBJECT).token}` },
    }
    expect(guard.canActivate(new ExecutionContextHost([request]))).toBe(true)
    expect(request.currentSession).toEqual(SUBJECT)

    time.advanceMs(11 * MINUTE_MS)
    expectApiErrorSync(
      () => guard.canActivate(new ExecutionContextHost([request])),
      "TOKEN_EXPIRED"
    )
  })
})
