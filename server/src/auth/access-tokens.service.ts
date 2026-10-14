import { Inject, Injectable } from "@nestjs/common"
import { JwtService } from "@nestjs/jwt"
import { apiError } from "../common/api-error"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import type { AccountKind } from "@/types/api"

export const ACCESS_TOKEN_ISSUER = "gem-survivor-api"
export const ACCESS_TOKEN_AUDIENCE = "gem-survivor-client"
export const ACCESS_TOKEN_LIFETIME_SECONDS = 600
const CLOCK_TOLERANCE_SECONDS = 30

export interface AccessTokenClaims {
  sub: string
  sid: string
  kind: AccountKind
  iss: string
  aud: string
  iat: number
  exp: number
}

export interface AccessTokenSubject {
  accountId: string
  sessionId: string
  kind: AccountKind
}

function isClaims(value: unknown): value is AccessTokenClaims {
  if (typeof value !== "object" || value === null) return false
  const claims = value as Partial<Record<keyof AccessTokenClaims, unknown>>
  return (
    typeof claims.sub === "string" &&
    typeof claims.sid === "string" &&
    (claims.kind === "guest" || claims.kind === "email") &&
    typeof claims.iat === "number" &&
    typeof claims.exp === "number"
  )
}

@Injectable()
export class AccessTokensService {
  // The secret comes from the JwtService (JwtModule.registerAsync in AuthModule); everything
  // else is passed per call, so the options are visible next to the code that depends on them.
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(CLOCK) private readonly clock: Clock
  ) {}

  private nowSeconds(): number {
    return Math.floor(this.clock().getTime() / 1000)
  }

  issue(subject: AccessTokenSubject): { token: string; expiresIn: number } {
    // iat comes from CLOCK (never Date.now()), and exp is computed from it.
    const token = this.jwt.sign(
      {
        sub: subject.accountId,
        sid: subject.sessionId,
        kind: subject.kind,
        iat: this.nowSeconds(),
      },
      {
        algorithm: "HS256",
        expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
        issuer: ACCESS_TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
      }
    )
    return { token, expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS }
  }

  verify(token: string): AccessTokenClaims {
    let claims: unknown
    try {
      claims = this.jwt.verify(token, {
        algorithms: ["HS256"],
        issuer: ACCESS_TOKEN_ISSUER,
        audience: ACCESS_TOKEN_AUDIENCE,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        clockTimestamp: this.nowSeconds(),
      })
    } catch (error) {
      const name = error instanceof Error ? error.name : ""
      if (name === "TokenExpiredError") {
        return apiError(401, "TOKEN_EXPIRED", "The access token has expired.")
      }
      return apiError(401, "SESSION_INVALID", "The access token is not valid.")
    }
    if (!isClaims(claims)) {
      return apiError(401, "SESSION_INVALID", "The access token is not valid.")
    }
    return claims
  }
}
