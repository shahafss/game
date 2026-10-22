import { Inject, Injectable } from "@nestjs/common"
import { Logger } from "@nestjs/common"
import { and, eq, sql } from "drizzle-orm"
import { apiError } from "../common/api-error"
import { describeError } from "../common/api-error.filter"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { accounts, playerStates } from "../db/schema"
import { CONFIG } from "../config/config"
import type { AppConfig } from "../config/config"
import { EMAIL_SENDER } from "../email/email-sender"
import type { EmailSender } from "../email/email-sender"
import { buildVerifyEmail } from "../email/templates"
import { PlayerStateService } from "../player-core/player-state.service"
import { EmailTokensService } from "./email-tokens.service"
import { DUMMY_PASSWORD_HASH, PASSWORD_HASHER } from "./password"
import type { PasswordHasher } from "./password"
import { SessionsService } from "./sessions.service"
import { ACCESS_TOKEN_LIFETIME_SECONDS, AccessTokensService } from "./access-tokens.service"
import type { AccountDto, TokenPairResponse, UpgradeResponse } from "@/types/api"

export type AccountRow = typeof accounts.$inferSelect

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(AccessTokensService) private readonly accessTokens: AccessTokensService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(EmailTokensService) private readonly emailTokens: EmailTokensService,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(PlayerStateService) private readonly playerState: PlayerStateService
  ) {}

  private readonly logger = new Logger(AuthService.name)

  /** A guest account and its first session, created in one transaction. */
  async createGuest(): Promise<TokenPairResponse> {
    const { account, session } = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(accounts)
        .values({ kind: "guest", createdAt: this.clock() })
        .returning()
      await this.playerState.createInitial(tx, created.id)
      const createdSession = await this.sessions.create(created.id, "guest", tx)
      return { account: created, session: createdSession }
    })
    // A new account has no ledger entry besides account_created, so it has no progress.
    return this.issueTokenPair(account, session.sessionId, session.refreshToken, false)
  }

  /** The only row -> AccountDto mapper: exactly the public fields. */
  toAccountDto(row: AccountRow, hasProgress: boolean): AccountDto {
    return {
      id: row.id,
      kind: row.kind,
      email: row.email,
      emailVerified: row.emailVerifiedAt !== null,
      createdAt: row.createdAt.toISOString(),
      hasProgress,
    }
  }

  /** Same rule as `PlayerStateDto.hasProgress`: `player_states.progressed_at` is set. */
  async loadHasProgress(accountId: string): Promise<boolean> {
    const [state] = await this.db
      .select({ progressedAt: playerStates.progressedAt })
      .from(playerStates)
      .where(eq(playerStates.accountId, accountId))
    return state !== undefined && state.progressedAt !== null
  }

  /** The account row's public view, with `hasProgress` read from the player state. */
  async toAccountDtoWithProgress(row: AccountRow): Promise<AccountDto> {
    return this.toAccountDto(row, await this.loadHasProgress(row.id))
  }

  /** A missing row means the account is gone: SESSION_INVALID. */
  async loadAccount(accountId: string): Promise<AccountRow> {
    const [row] = await this.db.select().from(accounts).where(eq(accounts.id, accountId))
    if (!row) return apiError(401, "SESSION_INVALID", "The session is not valid.")
    return row
  }

  async issueTokenPairForAccount(
    account: AccountRow,
    sessionId: string,
    refreshToken: string
  ): Promise<TokenPairResponse> {
    const hasProgress = await this.loadHasProgress(account.id)
    return this.issueTokenPair(account, sessionId, refreshToken, hasProgress)
  }

  issueTokenPair(
    account: AccountRow,
    sessionId: string,
    refreshToken: string,
    hasProgress: boolean
  ): TokenPairResponse {
    const { token } = this.accessTokens.issue({
      accountId: account.id,
      sessionId,
      kind: account.kind,
    })
    return {
      accessToken: token,
      accessTokenExpiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
      refreshToken,
      account: this.toAccountDto(account, hasProgress),
    }
  }

  /**
   * Guest -> email account, keeping the id and the session. The kind is read from the account
   * row, never from the token's claim. The refresh token is not rotated (the response has none).
   */
  async upgradeGuest(
    accountId: string,
    sessionId: string,
    email: string,
    password: string
  ): Promise<UpgradeResponse> {
    const current = await this.loadAccount(accountId)
    if (current.kind !== "guest") {
      return apiError(409, "NOT_GUEST", "This account already has an email.")
    }
    // Hashing is slow; do it before the transaction so no row lock is held meanwhile.
    const passwordHash = await this.hasher.hash(password)

    const upgraded = await this.db.transaction(async (tx) => {
      let rows: AccountRow[]
      try {
        rows = await tx
          .update(accounts)
          .set({ kind: "email", email, passwordHash, upgradedAt: this.clock() })
          .where(and(eq(accounts.id, accountId), eq(accounts.kind, "guest")))
          .returning()
      } catch (error) {
        if (isUniqueViolation(error)) {
          return apiError(409, "EMAIL_TAKEN", "That email already has an account.")
        }
        throw error
      }
      if (rows.length === 0) return apiError(409, "NOT_GUEST", "This account already has an email.")
      await this.sessions.setEmailLimits(sessionId, tx)
      return rows[0]
    })

    await this.sendVerificationEmail(upgraded)
    const { token } = this.accessTokens.issue({
      accountId: upgraded.id,
      sessionId,
      kind: upgraded.kind,
    })
    return {
      accessToken: token,
      accessTokenExpiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
      account: await this.toAccountDtoWithProgress(upgraded),
    }
  }

  /**
   * A new email account and its first session, created in one transaction (FR-010). The
   * verification email is sent after the commit. EMAIL_TAKEN comes from the unique index, so two
   * parallel registrations of one address cannot both succeed.
   */
  async register(email: string, password: string): Promise<TokenPairResponse> {
    // Hashing is slow; do it before the transaction so nothing is held meanwhile.
    const passwordHash = await this.hasher.hash(password)

    const { account, session } = await this.db.transaction(async (tx) => {
      let created: AccountRow
      try {
        const [row] = await tx
          .insert(accounts)
          .values({ kind: "email", email, passwordHash, createdAt: this.clock() })
          .returning()
        created = row
      } catch (error) {
        if (isUniqueViolation(error)) {
          return apiError(409, "EMAIL_TAKEN", "That email already has an account.")
        }
        throw error
      }
      await this.playerState.createInitial(tx, created.id)
      const createdSession = await this.sessions.create(created.id, "email", tx)
      return { account: created, session: createdSession }
    })

    await this.sendVerificationEmail(account)
    // A new account has no ledger entry besides account_created, so it has no progress.
    return this.issueTokenPair(account, session.sessionId, session.refreshToken, false)
  }

  /**
   * Email + password sign-in with a new session. Always runs one `verify` (against the dummy hash
   * when there is no email account), so unknown emails cost the same as wrong passwords. Returns
   * null for any credential failure; the caller answers INVALID_CREDENTIALS.
   */
  async login(email: string, password: string): Promise<TokenPairResponse | null> {
    const [found] = await this.db
      .select()
      .from(accounts)
      .where(and(eq(accounts.email, email), eq(accounts.kind, "email")))
    const verifiedHash = found?.passwordHash ?? DUMMY_PASSWORD_HASH
    const matches = await this.hasher.verify(password, verifiedHash)
    if (!found || !matches) return null

    // A concurrent password reset locks the same row, so either it finished first (the hash
    // differs now and this sign-in fails) or it waits and then revokes the session made here.
    const signedIn = await this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(accounts)
        .where(eq(accounts.id, found.id))
        .for("update")
      if (!locked || locked.passwordHash !== verifiedHash) return null
      const session = await this.sessions.create(locked.id, "email", tx)
      return { account: locked, session }
    })
    if (!signedIn) return null
    return this.issueTokenPairForAccount(
      signedIn.account,
      signedIn.session.sessionId,
      signedIn.session.refreshToken
    )
  }

  /**
   * Marks the email verified and the token used in one transaction, so a failure cannot use the
   * token up without verifying. False when the token is unknown, used or expired.
   */
  async verifyEmail(token: string): Promise<boolean> {
    const now = this.clock()
    return this.db.transaction(async (tx) => {
      const accountId = await this.emailTokens.consume(token, "verify_email", tx)
      if (accountId === null) return false
      await tx
        .update(accounts)
        .set({
          emailVerifiedAt: sql`coalesce(${accounts.emailVerifiedAt}, ${now.toISOString()}::timestamptz)`,
        })
        .where(eq(accounts.id, accountId))
      return true
    })
  }

  /**
   * Sends a new verification link. The kind is read from the account row, never from the token's
   * claim. An already verified account gets nothing. Earlier unused links die when the new one is
   * issued.
   */
  async resendVerification(accountId: string): Promise<void> {
    const account = await this.loadAccount(accountId)
    if (account.kind !== "email") {
      return apiError(409, "NOT_GUEST", "Guests have no email to verify.")
    }
    if (account.emailVerifiedAt !== null) return
    await this.sendVerificationEmail(account)
  }

  /** True when the account has a password and `password` matches it. */
  async passwordMatches(account: AccountRow, password: string | undefined): Promise<boolean> {
    if (password === undefined || account.passwordHash === null) return false
    return this.hasher.verify(password, account.passwordHash)
  }

  /**
   * Deletes the account; its sessions and email tokens go with it (cascade). The row is deleted
   * only if it still has the kind (and, for email accounts, the password hash) that the caller
   * checked, so an upgrade or a password reset in between cannot slip past the password check:
   * then nothing is deleted and the answer is INVALID_CREDENTIALS. The session ids are selected
   * and deleted in the same transaction and revoked only after the commit, so a rollback never
   * leaves live sessions revoked (data-model.md, server invariants).
   */
  async deleteAccount(checked: AccountRow): Promise<void> {
    const sessionIds = await this.db.transaction(async (tx) => {
      const ids = await this.sessions.deleteAllForAccount(checked.id, tx)
      const sameState =
        checked.kind === "guest"
          ? and(eq(accounts.id, checked.id), eq(accounts.kind, "guest"))
          : and(
              eq(accounts.id, checked.id),
              eq(accounts.kind, checked.kind),
              checked.passwordHash === null
                ? sql`false`
                : eq(accounts.passwordHash, checked.passwordHash)
            )
      const deleted = await tx.delete(accounts).where(sameState).returning({ id: accounts.id })
      // Throwing rolls the session deletion back too.
      if (deleted.length === 0) {
        return apiError(401, "INVALID_CREDENTIALS", "The password is incorrect.")
      }
      return ids
    })
    this.sessions.revokeSessionIds(sessionIds)
  }

  /** After the commit. A failure never fails the request and is logged without details. */
  private async sendVerificationEmail(account: AccountRow): Promise<void> {
    if (account.email === null) return
    try {
      const token = await this.emailTokens.issue(account.id, "verify_email")
      const link = `${this.config.publicBaseUrl}/auth/verify-email?token=${token}`
      const sent = await this.emailSender.send({ to: account.email, ...buildVerifyEmail(link) })
      if (!sent) this.logger.error("Verification email was not sent")
    } catch (error) {
      this.logger.error(`Verification email failed: ${describeError(error)}`)
    }
  }
}

const UNIQUE_VIOLATION = "23505"

// Drizzle wraps driver errors; the SQLSTATE sits on the error or on its cause.
function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < 3 && typeof current === "object" && current !== null; depth++) {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) return true
    current = (current as { cause?: unknown }).cause
  }
  return false
}
