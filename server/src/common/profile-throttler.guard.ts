import { Inject, Injectable, SetMetadata, applyDecorators } from "@nestjs/common"
import { Reflector } from "@nestjs/core"
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  Throttle,
  ThrottlerGuard,
} from "@nestjs/throttler"
import type { ThrottlerModuleOptions, ThrottlerRequest, ThrottlerStorage } from "@nestjs/throttler"
import { CONFIG } from "../config/config"
import type { AppConfig } from "../config/config"

const AUTH_ROUTE_THROTTLE_KEY = "authRouteThrottle"
/** What RATE_LIMIT_PROFILE=test multiplies the per-IP limit of an auth route by. */
const TEST_PROFILE_MULTIPLIER = 100

/**
 * The per-IP limit of an auth route (guest, register, login, upgrade, verification resend,
 * password reset). Same as `@Throttle`, but `RATE_LIMIT_PROFILE=test` multiplies it (research R12).
 */
export const AuthRouteThrottle = (limit: number, ttlMs: number): MethodDecorator =>
  applyDecorators(
    Throttle({ default: { limit, ttl: ttlMs } }),
    SetMetadata(AUTH_ROUTE_THROTTLE_KEY, true)
  )

// The global per-IP throttle (120 per minute), plus the test profile's multiplier for auth routes.
@Injectable()
export class ProfileThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    @Inject(Reflector) reflector: Reflector,
    @Inject(CONFIG) private readonly config: AppConfig
  ) {
    super(options, storageService, reflector)
  }

  protected override handleRequest(request: ThrottlerRequest): Promise<boolean> {
    const isAuthRoute = this.reflector.get<boolean | undefined>(
      AUTH_ROUTE_THROTTLE_KEY,
      request.context.getHandler()
    )
    const multiplier =
      isAuthRoute && this.config.rateLimitProfile === "test" ? TEST_PROFILE_MULTIPLIER : 1
    return super.handleRequest({ ...request, limit: request.limit * multiplier })
  }
}
