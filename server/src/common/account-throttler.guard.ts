import { Global, Inject, Injectable, Module, SetMetadata } from "@nestjs/common"
import type { CanActivate, ExecutionContext } from "@nestjs/common"
import { Reflector } from "@nestjs/core"
import type { Response } from "express"
import type { AuthenticatedRequest } from "../auth/current-session.decorator"
import { WindowLimiter } from "../auth/window-limiter"
import { CLOCK } from "./clock"
import type { Clock } from "./clock"
import { apiError } from "./api-error"

export interface AccountRateLimitOptions {
  limit: number
  windowMs: number
}

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000

/** The per-account limit of every player and run route (research R12). Normal play stays far below. */
export const ACCOUNT_RATE_LIMITS = {
  playerActions: { limit: 120, windowMs: MINUTE_MS },
  playerState: { limit: 60, windowMs: MINUTE_MS },
  runStart: { limit: 120, windowMs: HOUR_MS },
  runClaims: { limit: 300, windowMs: MINUTE_MS },
  runPing: { limit: 10, windowMs: MINUTE_MS },
  runEnd: { limit: 60, windowMs: HOUR_MS },
  runAbandon: { limit: 60, windowMs: HOUR_MS },
  runResume: { limit: 60, windowMs: HOUR_MS },
  // The admin panel (feature 024, research R10).
  adminStatus: { limit: 30, windowMs: MINUTE_MS },
  adminFind: { limit: 60, windowMs: MINUTE_MS },
  adminChange: { limit: 30, windowMs: MINUTE_MS },
  adminHistory: { limit: 60, windowMs: MINUTE_MS },
} as const satisfies Record<string, AccountRateLimitOptions>

/** The name of a route's limit in `ACCOUNT_RATE_LIMITS`. */
export type AccountLimitName = keyof typeof ACCOUNT_RATE_LIMITS

/** The per-account limits the guard applies to routes that name their limit. */
export type AccountLimits = Readonly<Record<AccountLimitName, AccountRateLimitOptions>>

export const ACCOUNT_LIMITS = Symbol("ACCOUNT_LIMITS")

// Provides the limits table, so a spec that needs thousands of requests from one account can
// replace it (`overrideProvider(ACCOUNT_LIMITS)`) without touching the production numbers.
@Global()
@Module({
  providers: [{ provide: ACCOUNT_LIMITS, useValue: ACCOUNT_RATE_LIMITS }],
  exports: [ACCOUNT_LIMITS],
})
export class AccountLimitsModule {}

/**
 * The per-IP backstop for `/player/*` and `/runs/*`, for `@Throttle(...)`. It is a floor against
 * unauthenticated floods and must not be stricter than the per-account limits behind it.
 */
export const PLAYER_API_IP_THROTTLE = { default: { limit: 1_200, ttl: MINUTE_MS } } as const

const ACCOUNT_RATE_LIMIT_KEY = "accountRateLimit"

/**
 * Sets the per-account limit of a route, either inline or by its name in `ACCOUNT_RATE_LIMITS`
 * (looked up in the injected `ACCOUNT_LIMITS`). `AccountThrottlerGuard` refuses routes without one.
 */
export const AccountRateLimit = (
  limit: AccountRateLimitOptions | AccountLimitName
): MethodDecorator => SetMetadata(ACCOUNT_RATE_LIMIT_KEY, limit)

// Counts requests per access-token account and route, in memory (one instance, like the other
// limiters). Use it after AccessTokenGuard: `@UseGuards(AccessTokenGuard, AccountThrottlerGuard)`.
// A request over the limit gets 429 RATE_LIMITED with Retry-After and does not reach the handler.
@Injectable()
export class AccountThrottlerGuard implements CanActivate {
  private readonly limiters = new Map<string, WindowLimiter>()

  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ACCOUNT_LIMITS) private readonly limits: AccountLimits
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>()
    const session = request.currentSession
    if (!session) return apiError(401, "SESSION_INVALID", "Missing access token.")

    const limit = this.reflector.get<AccountRateLimitOptions | AccountLimitName | undefined>(
      ACCOUNT_RATE_LIMIT_KEY,
      context.getHandler()
    )
    // A route without a limit is a bug, never an unlimited route (Constitution VII).
    if (!limit) throw new Error("A route behind AccountThrottlerGuard needs @AccountRateLimit")
    const options = typeof limit === "string" ? this.limits[limit] : limit

    const routeKey = `${context.getClass().name}.${context.getHandler().name}`
    const retryAfter = this.limiterFor(routeKey, options).hit(session.accountId)
    if (retryAfter !== null) {
      context.switchToHttp().getResponse<Response>().setHeader("Retry-After", String(retryAfter))
      return apiError(429, "RATE_LIMITED", "Too many requests. Try again later.")
    }
    return true
  }

  private limiterFor(routeKey: string, options: AccountRateLimitOptions): WindowLimiter {
    let limiter = this.limiters.get(routeKey)
    if (!limiter) {
      limiter = new WindowLimiter(options.limit, options.windowMs, this.clock)
      this.limiters.set(routeKey, limiter)
    }
    return limiter
  }
}
