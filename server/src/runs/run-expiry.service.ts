import { Inject, Injectable, Logger } from "@nestjs/common"
import type { OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common"
import { and, eq, lt } from "drizzle-orm"
import { describeError } from "../common/api-error.filter"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { runs } from "../db/schema"
import { PlayerStateService } from "../player-core/player-state.service"

const HOUR_MS = 3_600_000
/** A run with no activity for longer than this is abandoned (FR-015, research R6). */
export const RUN_EXPIRY_MS = 24 * HOUR_MS
const SWEEP_INTERVAL_MS = HOUR_MS

// Ends active runs that had no activity for over 24 hours: status `abandoned`, end reason
// `expired`, whatever was claimed stays and no end rewards are granted. It happens lazily, before
// a request that touches the account's runs, and in a sweep every hour. Each expiry changes the
// player state (`activeRunRef`), so it increases the version by 1 under the account's row lock.
@Injectable()
export class RunExpiryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RunExpiryService.name)
  private sweepTimer: NodeJS.Timeout | null = null

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PlayerStateService) private readonly playerState: PlayerStateService
  ) {}

  /**
   * Expires the account's active run when it is stale, in a transaction of its own so the expiry
   * stays even when the request that asked for it is refused afterwards. Returns whether a run
   * was expired. Most calls only read.
   */
  async expireStale(accountId: string): Promise<boolean> {
    const [stale] = await this.db
      .select({ id: runs.id })
      .from(runs)
      .where(and(eq(runs.accountId, accountId), eq(runs.status, "active"), this.isStale()))
    if (!stale) return false

    return this.db.transaction(async (tx) => {
      await this.playerState.lock(tx, accountId)
      // Re-checked under the lock: a ping or claim may have kept the run alive meanwhile.
      const now = this.clock()
      const expired = await tx
        .update(runs)
        .set({ status: "abandoned", endReason: "expired", endedAt: now })
        .where(and(eq(runs.accountId, accountId), eq(runs.status, "active"), this.isStale()))
        .returning({ id: runs.id })
      if (expired.length === 0) return false
      await this.playerState.bumpVersion(tx, accountId)
      return true
    })
  }

  /** Expires every stale run of every account. Returns how many it expired. */
  async sweep(): Promise<number> {
    const stale = await this.db
      .selectDistinct({ accountId: runs.accountId })
      .from(runs)
      .where(and(eq(runs.status, "active"), this.isStale()))
    let expired = 0
    for (const { accountId } of stale) {
      try {
        if (await this.expireStale(accountId)) expired += 1
      } catch (error) {
        // One account (for example one deleted meanwhile) must not stop the sweep.
        this.logger.error(`Run expiry failed: ${describeError(error)}`)
      }
    }
    return expired
  }

  onApplicationBootstrap(): void {
    this.stopTimer()
    this.sweepTimer = setInterval(() => void this.safeSweep(), SWEEP_INTERVAL_MS)
    // The sweep must never keep the process alive on its own.
    this.sweepTimer.unref()
  }

  onApplicationShutdown(): void {
    this.stopTimer()
  }

  private stopTimer(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    this.sweepTimer = null
  }

  private async safeSweep(): Promise<void> {
    try {
      await this.sweep()
    } catch (error) {
      this.logger.error(`Run sweep failed: ${describeError(error)}`)
    }
  }

  // Stale means strictly older than 24 hours: a run idle for exactly 24 hours is still active.
  private isStale() {
    return lt(runs.lastActivityAt, new Date(this.clock().getTime() - RUN_EXPIRY_MS))
  }
}
