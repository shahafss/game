import { JwtService } from "@nestjs/jwt"
import { beforeEach, describe, expect, it } from "vitest"
import { AccessTokensService } from "../src/auth/access-tokens.service"
import { TEST_CONFIG } from "./helpers/testApp"
import { expectApiErrorSync } from "./helpers/apiErrors"
import { createMovableClock } from "./helpers/fixtures"

const START = new Date("2026-03-01T10:00:00.500Z")
const SECOND_MS = 1000
const SECRET = TEST_CONFIG.jwtAccessSecret
const SUBJECT = {
  accountId: "11111111-1111-4111-8111-111111111111",
  sessionId: "22222222-2222-4222-8222-222222222222",
  kind: "guest" as const,
}

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url")
}

describe("AccessTokensService", () => {
  let time: ReturnType<typeof createMovableClock>
  let service: AccessTokensService

  beforeEach(() => {
    time = createMovableClock(START)
    service = new AccessTokensService(new JwtService({ secret: SECRET }), time.clock)
  })

  function claimsOf(token: string): Record<string, unknown> {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))
  }

  function foreignToken(
    secret: string,
    algorithm: "HS256" | "HS512",
    overrides: { iss?: string; aud?: string } = {}
  ): string {
    const iat = Math.floor(START.getTime() / SECOND_MS)
    return new JwtService({ secret }).sign(
      { sub: SUBJECT.accountId, sid: SUBJECT.sessionId, kind: SUBJECT.kind, iat },
      {
        algorithm,
        expiresIn: 600,
        issuer: overrides.iss ?? "gem-survivor-api",
        audience: overrides.aud ?? "gem-survivor-client",
      }
    )
  }

  it("issues a token with exactly the documented claims", () => {
    const { token, expiresIn } = service.issue(SUBJECT)
    const iat = Math.floor(START.getTime() / SECOND_MS)

    expect(expiresIn).toBe(600)
    expect(claimsOf(token)).toEqual({
      sub: SUBJECT.accountId,
      sid: SUBJECT.sessionId,
      kind: "guest",
      iss: "gem-survivor-api",
      aud: "gem-survivor-client",
      iat,
      exp: iat + 600,
    })
    expect(service.verify(token)).toEqual(claimsOf(token))
  })

  it("takes iat from the injected clock, even years in the past", () => {
    const past = new Date("2019-05-05T05:05:05.999Z")
    time.set(past)
    const { token } = service.issue(SUBJECT)
    expect(claimsOf(token).iat).toBe(Math.floor(past.getTime() / SECOND_MS))
    expect(service.verify(token).sid).toBe(SUBJECT.sessionId)
  })

  it("accepts a token within the 30 s tolerance and refuses it after", () => {
    const { token } = service.issue(SUBJECT)
    time.advanceMs(629 * SECOND_MS)
    expect(service.verify(token).sub).toBe(SUBJECT.accountId)
    time.advanceMs(2 * SECOND_MS)
    expectApiErrorSync(() => service.verify(token), "TOKEN_EXPIRED")
  })

  it.each([
    ["another secret", () => foreignToken("another-secret-another-secret-another-secret", "HS256")],
    [
      "alg none",
      () =>
        `${base64url({ alg: "none", typ: "JWT" })}.${base64url({
          sub: SUBJECT.accountId,
          sid: SUBJECT.sessionId,
          kind: "guest",
          iss: "gem-survivor-api",
          aud: "gem-survivor-client",
          iat: Math.floor(START.getTime() / SECOND_MS),
          exp: Math.floor(START.getTime() / SECOND_MS) + 600,
        })}.`,
    ],
    ["alg HS512", () => foreignToken(SECRET, "HS512")],
    ["a wrong issuer", () => foreignToken(SECRET, "HS256", { iss: "someone-else" })],
    ["a wrong audience", () => foreignToken(SECRET, "HS256", { aud: "someone-else" })],
    ["garbage", () => "not-a-jwt"],
  ])("refuses a token with %s", (_label, makeToken) => {
    expectApiErrorSync(() => service.verify(makeToken()), "SESSION_INVALID")
  })
})
