import { Inject, Injectable, Logger } from "@nestjs/common"
import type { OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common"
import { and, eq, lt } from "drizzle-orm"
import { apiError } from "../common/api-error"
import { describeError } from "../common/api-error.filter"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { actionRequests } from "../db/schema"
import type { ActionRequestKind } from "../db/schema"

const DAY_MS = 24 * 3_600_000
const RETENTION_MS = 7 * DAY_MS
const CLEANUP_INTERVAL_MS = DAY_MS

// Makes a request safe to retry (Constitution VII, research R4): the first execution stores its
// result under (account, requestId) in the caller's transaction, and a repeat returns that result
// without running again. Callers hold the account's player_states row lock, so two copies of one
// request never run side by side.
@Injectable()
export class IdempotencyService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(IdempotencyService.name)
  private cleanupTimer: NodeJS.Timeout | null = null

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock
  ) {}

  /**
   * Runs `work` once per request id. A refusal (any error thrown by `work`) is not stored, so the
   * same request can be sent again. A repeat under another kind is a client bug and is refused.
   */
  async run<T>(
    tx: Database,
    accountId: string,
    requestId: string,
    kind: ActionRequestKind,
    work: () => Promise<T>
  ): Promise<T> {
    const [stored] = await tx
      .select()
      .from(actionRequests)
      .where(and(eq(actionRequests.accountId, accountId), eq(actionRequests.requestId, requestId)))
    if (stored) {
      if (stored.kind !== kind) {
        return apiError(400, "VALIDATION_FAILED", "This request id was used for another request.")
      }
      return stored.result as T
    }

    const result = await work()
    await tx
      .insert(actionRequests)
      .values({ accountId, requestId, kind, result, createdAt: this.clock() })
    return result
  }

  /** Deletes the stored results older than 7 days. Returns how many rows it removed. */
  async deleteExpired(): Promise<number> {
    const cutoff = new Date(this.clock().getTime() - RETENTION_MS)
    const removed = await this.db
      .delete(actionRequests)
      .where(lt(actionRequests.createdAt, cutoff))
      .returning({ requestId: actionRequests.requestId })
    return removed.length
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.cleanUp()
    this.stopTimer()
    this.cleanupTimer = setInterval(() => void this.cleanUp(), CLEANUP_INTERVAL_MS)
    // The cleanup must never keep the process alive on its own.
    this.cleanupTimer.unref()
  }

  onApplicationShutdown(): void {
    this.stopTimer()
  }

  private stopTimer(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer)
    this.cleanupTimer = null
  }

  // A failed cleanup is logged and retried at the next tick; it never stops the app.
  private async cleanUp(): Promise<void> {
    try {
      await this.deleteExpired()
    } catch (error) {
      this.logger.error(`Request cleanup failed: ${describeError(error)}`)
    }
  }
}
