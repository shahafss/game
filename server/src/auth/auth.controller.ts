import { Body, Controller, Get, HttpCode, Inject, Post, Res, UseGuards } from "@nestjs/common"
import type { Response } from "express"
import { Throttle } from "@nestjs/throttler"
import { IsString, Length } from "class-validator"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
// A value import: ValidationPipe reads the class from the decorator metadata at runtime.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { CredentialsDto } from "./dto/credentials.dto"
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DeleteAccountDto } from "./dto/delete-account.dto"
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PasswordResetRequestDto } from "./dto/password-reset-request.dto"
import { PasswordResetService } from "./password-reset.service"
import { LoginLimiter } from "./login-limiter"
import { WindowLimiter } from "./window-limiter"
import { AccessTokenGuard } from "./access-token.guard"
import { apiError } from "../common/api-error"
import { CurrentSession } from "./current-session.decorator"
import type { CurrentSessionInfo } from "./current-session.decorator"
import { AuthService } from "./auth.service"
import { SessionsService } from "./sessions.service"
import type {
  AccountResponse,
  RefreshRequest,
  TokenPairResponse,
  UpgradeResponse,
} from "@/types/api"

const REFRESH_TOKEN_LENGTH = 43

export class RefreshDto implements RefreshRequest {
  @IsString()
  @Length(REFRESH_TOKEN_LENGTH, REFRESH_TOKEN_LENGTH)
  refreshToken!: string
}

@Controller("auth")
export class AuthController {
  private readonly upgradeLimiter: WindowLimiter
  private readonly resendLimiter: WindowLimiter

  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(LoginLimiter) private readonly loginLimiter: LoginLimiter,
    @Inject(PasswordResetService) private readonly passwordReset: PasswordResetService,
    @Inject(CLOCK) clock: Clock
  ) {
    this.upgradeLimiter = new WindowLimiter(5, 3_600_000, clock)
    this.resendLimiter = new WindowLimiter(3, 3_600_000, clock)
  }

  @Post("upgrade")
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  async upgrade(
    @CurrentSession() current: CurrentSessionInfo | undefined,
    @Body() body: CredentialsDto,
    @Res({ passthrough: true }) response: Response
  ): Promise<UpgradeResponse> {
    if (!current) return apiError(401, "SESSION_INVALID", "Missing session.")
    // Every attempt that passes validation counts, including EMAIL_TAKEN. The ValidationPipe runs
    // before this handler, so a 400 never counts toward the limit (research R9). Checked before
    // any other work.
    const retryAfter = this.upgradeLimiter.hit(current.accountId)
    if (retryAfter !== null) {
      response.setHeader("Retry-After", String(retryAfter))
      return apiError(429, "RATE_LIMITED", "Too many requests. Try again later.")
    }
    return this.auth.upgradeGuest(current.accountId, current.sessionId, body.email, body.password)
  }

  @Post("verification/resend")
  @HttpCode(204)
  @UseGuards(AccessTokenGuard)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  async resendVerification(
    @CurrentSession() current: CurrentSessionInfo | undefined,
    @Res({ passthrough: true }) response: Response
  ): Promise<void> {
    if (!current) return apiError(401, "SESSION_INVALID", "Missing session.")
    // Every request that reaches the handler counts (research R9). Over the cap nothing is
    // issued, so the links already sent keep working, and the player is told how long to wait.
    const retryAfter = this.resendLimiter.hit(current.accountId)
    if (retryAfter !== null) {
      response.setHeader("Retry-After", String(retryAfter))
      return apiError(429, "RATE_LIMITED", "Too many requests. Try again later.")
    }
    await this.auth.resendVerification(current.accountId)
  }

  @Post("register")
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  register(@Body() body: CredentialsDto): Promise<TokenPairResponse> {
    return this.auth.register(body.email, body.password)
  }

  @Post("login")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 900_000 } })
  async login(
    @Body() body: CredentialsDto,
    @Res({ passthrough: true }) response: Response
  ): Promise<TokenPairResponse> {
    // Keyed on the normalized email whether or not it exists, so the limit reveals nothing
    // (SC-008). A slot is reserved before any password work, so parallel requests are counted.
    // The ValidationPipe already ran, so a 400 never counts (research R9).
    const retryAfter = this.loginLimiter.reserve(body.email)
    if (retryAfter !== null) {
      response.setHeader("Retry-After", String(retryAfter))
      return apiError(429, "RATE_LIMITED", "Too many attempts. Try again later.")
    }
    const tokens = await this.auth.login(body.email, body.password)
    if (!tokens) {
      // The reserved slot stays counted as the failure.
      return apiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.")
    }
    this.loginLimiter.clear(body.email)
    return tokens
  }

  @Post("password-reset/request")
  @HttpCode(202)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  requestPasswordReset(@Body() body: PasswordResetRequestDto): Record<string, never> {
    // Always 202 for a valid email (SC-008). The lookup, the per-email cap, the token and the
    // send all run after the reply.
    this.passwordReset.requestInBackground(body.email)
    return {}
  }

  @Post("refresh")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async refresh(@Body() body: RefreshDto): Promise<TokenPairResponse> {
    const rotated = await this.sessions.rotate(body.refreshToken)
    const account = await this.auth.loadAccount(rotated.accountId)
    return this.auth.issueTokenPair(account, rotated.sessionId, rotated.refreshToken)
  }

  // No access-token guard: the refresh token alone identifies the session, so a device whose
  // access token expired can still sign out. Only this session ends (SC-011).
  @Post("logout")
  @HttpCode(204)
  async logout(@Body() body: RefreshDto): Promise<void> {
    await this.sessions.revoke(body.refreshToken)
  }

  @Post("guest")
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  createGuest(): Promise<TokenPairResponse> {
    return this.auth.createGuest()
  }

  @Post("account/delete")
  @HttpCode(204)
  @UseGuards(AccessTokenGuard)
  async deleteAccount(
    @CurrentSession() current: CurrentSessionInfo | undefined,
    @Body() body: DeleteAccountDto,
    @Res({ passthrough: true }) response: Response
  ): Promise<void> {
    if (!current) return apiError(401, "SESSION_INVALID", "Missing session.")
    // The kind comes from the row: an access token issued before an upgrade still says "guest".
    const account = await this.auth.loadAccount(current.accountId)
    if (account.kind !== "guest") {
      const limiterKey = account.email ?? account.id
      // Same per-email limiter as sign-in; a slot is reserved before the check and a success
      // clears it, so a wrong or missing password counts as a failure.
      const retryAfter = this.loginLimiter.reserve(limiterKey)
      if (retryAfter !== null) {
        response.setHeader("Retry-After", String(retryAfter))
        return apiError(429, "RATE_LIMITED", "Too many attempts. Try again later.")
      }
      if (!(await this.auth.passwordMatches(account, body.password))) {
        return apiError(401, "INVALID_CREDENTIALS", "The password is incorrect.")
      }
      this.loginLimiter.clear(limiterKey)
    }
    await this.auth.deleteAccount(account)
  }

  @Get("me")
  @UseGuards(AccessTokenGuard)
  async me(@CurrentSession() current: CurrentSessionInfo | undefined): Promise<AccountResponse> {
    if (!current) return apiError(401, "SESSION_INVALID", "Missing session.")
    const account = await this.auth.loadAccount(current.accountId)
    await this.sessions.touch(current.sessionId)
    return { account: this.auth.toAccountDto(account) }
  }
}
