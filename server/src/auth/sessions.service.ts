import { Inject, Injectable } from "@nestjs/common"
import { and, eq, lt, or, sql } from "drizzle-orm"
import { apiError } from "../common/api-error"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { sessions } from "../db/schema"
import type { RetiredRefreshToken } from "../db/schema"
import { RevocationList } from "./revocation-list"
import { generateToken, hashToken } from "./tokens"
import type { AccountKind } from "@/types/api"

const DAY_MS = 24 * 3_600_000
const IDLE_LIMIT_MS = 14 * DAY_MS
const ABSOLUTE_LIMIT_MS = 90 * DAY_MS
const RACE_FORGIVENESS_MS = 30_000
const TOUCH_INTERVAL_MS = 3_600_000
const MAX_RETIRED = 5

export interface CreatedSession {
  sessionId: string
  refreshToken: string
}

export interface RotatedSession extends CreatedSession {
  accountId: string
}

type SessionRow = typeof sessions.$inferSelect

type RotationOutcome =
  | { result: "rotated"; session: RotatedSession }
  | { result: "unknown" }
  | { result: "reuse"; sessionId: string }
  | { result: "expired" }

// Refresh-token lifecycle (research R16). The row id is the access token's sid.
@Injectable()
export class SessionsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RevocationList) private readonly revocations: RevocationList
  ) {}

  /** `executor` lets a caller create the session inside its own transaction. */
  async create(
    accountId: string,
    kind: AccountKind,
    executor: Database = this.db
  ): Promise<CreatedSession> {
    const now = this.clock()
    const refreshToken = generateToken()
    const [row] = await executor
      .insert(sessions)
      .values({
        accountId,
        refreshTokenHash: hashToken(refreshToken),
        retiredRefreshTokens: [],
        createdAt: now,
        lastUsedAt: now,
        absoluteExpiresAt: kind === "email" ? new Date(now.getTime() + ABSOLUTE_LIMIT_MS) : null,
      })
      .returning({ id: sessions.id })
    return { sessionId: row.id, refreshToken }
  }

  async rotate(refreshToken: string): Promise<RotatedSession> {
    const presentedHash = hashToken(refreshToken)
    const now = this.clock()

    const outcome = await this.db.transaction(async (tx): Promise<RotationOutcome> => {
      // Find the row by any of its three hash locations, then lock it and decide on the
      // locked (fresh) row, so concurrent refreshes of one session are serialized.
      const [candidate] = await tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          or(
            eq(sessions.refreshTokenHash, presentedHash),
            eq(sessions.previousRefreshTokenHash, presentedHash),
            sql`${sessions.retiredRefreshTokens} @> ${JSON.stringify([{ hash: presentedHash }])}::jsonb`
          )
        )
        .limit(1)
      if (!candidate) return { result: "unknown" }

      const [session] = await tx
        .select()
        .from(sessions)
        .where(eq(sessions.id, candidate.id))
        .for("update")
      if (!session) return { result: "unknown" }

      const isCurrent = session.refreshTokenHash === presentedHash
      const isPrevious = session.previousRefreshTokenHash === presentedHash
      if (!isCurrent && !isPrevious) {
        const retiredEntry = session.retiredRefreshTokens.find(
          (entry) => entry.hash === presentedHash
        )
        if (!retiredEntry) return { result: "unknown" }
        const retiredAgeMs = now.getTime() - new Date(retiredEntry.retiredAt).getTime()
        if (retiredAgeMs > RACE_FORGIVENESS_MS) {
          // Reuse of a retired token: theft. The session ends; the caller revokes the sid.
          await tx.delete(sessions).where(eq(sessions.id, session.id))
          return { result: "reuse", sessionId: session.id }
        }
      }

      if (this.isExpired(session, now)) {
        await tx.delete(sessions).where(eq(sessions.id, session.id))
        return { result: "expired" }
      }

      const newToken = generateToken()
      const retiredAt = now.toISOString()
      if (isCurrent) {
        const retired: RetiredRefreshToken[] = [...session.retiredRefreshTokens]
        if (session.previousRefreshTokenHash) {
          retired.push({ hash: session.previousRefreshTokenHash, retiredAt })
        }
        await tx
          .update(sessions)
          .set({
            refreshTokenHash: hashToken(newToken),
            previousRefreshTokenHash: session.refreshTokenHash,
            retiredRefreshTokens: retired.slice(-MAX_RETIRED),
            rotatedAt: now,
            lastUsedAt: now,
          })
          .where(eq(sessions.id, session.id))
      } else {
        // Forgiven rotation (previous token or a recently retired one): the current token was
        // never delivered, or another tab won the race. It is retired; previous is unchanged.
        const retired = [
          ...session.retiredRefreshTokens,
          { hash: session.refreshTokenHash, retiredAt },
        ]
        await tx
          .update(sessions)
          .set({
            refreshTokenHash: hashToken(newToken),
            retiredRefreshTokens: retired.slice(-MAX_RETIRED),
            rotatedAt: now,
            lastUsedAt: now,
          })
          .where(eq(sessions.id, session.id))
      }
      return {
        result: "rotated",
        session: { sessionId: session.id, accountId: session.accountId, refreshToken: newToken },
      }
    })

    // Side effects after the commit, so a rollback never leaves a revoked sid behind.
    switch (outcome.result) {
      case "rotated":
        return outcome.session
      case "reuse":
        this.revocations.revokeSessions([outcome.sessionId])
        return apiError(401, "SESSION_INVALID", "The session is not valid.")
      case "expired":
        return apiError(401, "SESSION_EXPIRED", "The session has expired.")
      case "unknown":
        return apiError(401, "SESSION_INVALID", "The session is not valid.")
    }
  }

  /** Marks the session as an email session: absolute limit = now + 90 days. */
  async setEmailLimits(sessionId: string, executor: Database = this.db): Promise<void> {
    const absoluteExpiresAt = new Date(this.clock().getTime() + ABSOLUTE_LIMIT_MS)
    await executor.update(sessions).set({ absoluteExpiresAt }).where(eq(sessions.id, sessionId))
  }

  /** Deletes the session whose current or previous token matches and revokes its sid. */
  async revoke(refreshToken: string): Promise<void> {
    const hash = hashToken(refreshToken)
    const deleted = await this.db
      .delete(sessions)
      .where(or(eq(sessions.refreshTokenHash, hash), eq(sessions.previousRefreshTokenHash, hash)))
      .returning({ id: sessions.id })
    if (deleted.length === 0) {
      return apiError(401, "SESSION_INVALID", "The session is not valid.")
    }
    this.revocations.revokeSessions(deleted.map((row) => row.id))
  }

  /**
   * Deletes every session of the account and returns their ids. It revokes nothing: callers
   * that run it inside a transaction (password reset, account deletion; data-model.md) call
   * revokeSessionIds with the result after the commit, so a rollback never leaves sids revoked.
   */
  async deleteAllForAccount(accountId: string, executor: Database = this.db): Promise<string[]> {
    const deleted = await executor
      .delete(sessions)
      .where(eq(sessions.accountId, accountId))
      .returning({ id: sessions.id })
    return deleted.map((row) => row.id)
  }

  /** Call after the transaction that deleted the sessions has committed. */
  revokeSessionIds(sessionIds: readonly string[]): void {
    this.revocations.revokeSessions(sessionIds)
  }

  /** Convenience for callers without their own transaction. */
  async revokeAllForAccount(accountId: string): Promise<void> {
    const sessionIds = await this.deleteAllForAccount(accountId)
    this.revokeSessionIds(sessionIds)
  }

  /** Updates last_used_at at most once an hour. */
  async touch(sessionId: string): Promise<void> {
    const now = this.clock()
    await this.db
      .update(sessions)
      .set({ lastUsedAt: now })
      .where(
        and(
          eq(sessions.id, sessionId),
          lt(sessions.lastUsedAt, new Date(now.getTime() - TOUCH_INTERVAL_MS))
        )
      )
  }

  // Guest sessions have no absolute limit and no idle limit (FR-018). An email session is the
  // one with an absolute limit set (at creation, or by setEmailLimits on upgrade).
  private isExpired(session: SessionRow, now: Date): boolean {
    if (session.absoluteExpiresAt === null) return false
    return (
      now.getTime() >= session.absoluteExpiresAt.getTime() ||
      now.getTime() >= session.lastUsedAt.getTime() + IDLE_LIMIT_MS
    )
  }
}
