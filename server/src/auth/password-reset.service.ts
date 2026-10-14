import { Inject, Injectable, Logger } from "@nestjs/common"
import { and, eq, sql } from "drizzle-orm"
import { describeError } from "../common/api-error.filter"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { CONFIG } from "../config/config"
import type { AppConfig } from "../config/config"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { accounts } from "../db/schema"
import { EMAIL_SENDER } from "../email/email-sender"
import type { EmailSender } from "../email/email-sender"
import { buildResetEmail } from "../email/templates"
import { EmailTokensService } from "./email-tokens.service"
import { PASSWORD_HASHER } from "./password"
import type { PasswordHasher } from "./password"
import { SessionsService } from "./sessions.service"
import { WindowLimiter } from "./window-limiter"

const SENDS_PER_HOUR = 3
const HOUR_MS = 3_600_000
export const MIN_PASSWORD_LENGTH = 8
export const MAX_PASSWORD_LENGTH = 128

export type ResetOutcome = "changed" | "invalid"

/** The same rules as the sign-in forms, checked by hand because the page routes skip the pipe. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Use at most ${MAX_PASSWORD_LENGTH} characters.`
  }
  return null
}

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name)
  private readonly sendLimiter: WindowLimiter

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(EmailTokensService) private readonly emailTokens: EmailTokensService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher
  ) {
    this.sendLimiter = new WindowLimiter(SENDS_PER_HOUR, HOUR_MS, clock)
  }

  /**
   * Returns at once; the cap check, lookup, token issue and send run after the caller has
   * replied, so the response time never depends on whether the account exists (Constitution VII).
   */
  requestInBackground(email: string): void {
    setImmediate(() => {
      void this.processRequest(email)
    })
  }

  private async processRequest(email: string): Promise<void> {
    try {
      // Every request counts, whether or not the account exists, so the cap reveals nothing.
      // Over the cap nothing happens: no token is issued and none is invalidated.
      if (this.sendLimiter.hit(email) !== null) return
      const [account] = await this.db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.email, email), eq(accounts.kind, "email")))
      if (!account) return
      const token = await this.emailTokens.issue(account.id, "reset_password")
      const link = `${this.config.publicBaseUrl}/auth/password-reset?token=${token}`
      const sent = await this.emailSender.send({ to: email, ...buildResetEmail(link) })
      if (!sent) this.logger.error("Password reset email was not sent")
    } catch (error) {
      this.logger.error(`Password reset request failed: ${describeError(error)}`)
    }
  }

  /** True when the token could still be used. Consumes nothing. */
  async isTokenUsable(token: string): Promise<boolean> {
    return (await this.emailTokens.peek(token, "reset_password")) !== null
  }

  /**
   * Sets the new password, verifies the email, consumes the token and deletes every session of
   * the account in one transaction that locks the account row first (data-model.md). The sids
   * are revoked only after the commit.
   */
  async resetPassword(token: string, password: string): Promise<ResetOutcome> {
    const accountId = await this.emailTokens.peek(token, "reset_password")
    if (accountId === null) return "invalid"
    // Hashing is slow; do it before the transaction so no row lock is held meanwhile.
    const passwordHash = await this.hasher.hash(password)
    const now = this.clock()

    const sessionIds = await this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ id: accounts.id })
        .from(accounts)
        .where(eq(accounts.id, accountId))
        .for("update")
      if (!locked) return null
      // Atomic: of two parallel resets with one token, only one consumes it.
      const consumedFor = await this.emailTokens.consume(token, "reset_password", tx)
      if (consumedFor !== accountId) return null
      await tx
        .update(accounts)
        .set({
          passwordHash,
          emailVerifiedAt: sql`coalesce(${accounts.emailVerifiedAt}, ${now.toISOString()}::timestamptz)`,
        })
        .where(eq(accounts.id, accountId))
      return this.sessions.deleteAllForAccount(accountId, tx)
    })
    if (sessionIds === null) return "invalid"
    this.sessions.revokeSessionIds(sessionIds)
    return "changed"
  }
}
