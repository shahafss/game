import { Inject, Injectable } from "@nestjs/common"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"

// Access-token lifetime (10 min) + 60 s (research R17).
const ENTRY_LIFETIME_MS = 11 * 60 * 1000

/** In-memory sid -> revokedAt map, valid for a single instance (research R12, R17). */
@Injectable()
export class RevocationList {
  private readonly revokedAt = new Map<string, number>()
  /** Whole seconds, floored: the same unit as a JWT's iat. */
  readonly bootTimeSeconds: number

  constructor(@Inject(CLOCK) private readonly clock: Clock) {
    this.bootTimeSeconds = Math.floor(clock().getTime() / 1000)
  }

  revokeSessions(sessionIds: readonly string[]): void {
    this.prune()
    const now = this.clock().getTime()
    for (const sessionId of sessionIds) this.revokedAt.set(sessionId, now)
  }

  isRevoked(sessionId: string): boolean {
    this.prune()
    return this.revokedAt.has(sessionId)
  }

  get size(): number {
    this.prune()
    return this.revokedAt.size
  }

  private prune(): void {
    const threshold = this.clock().getTime() - ENTRY_LIFETIME_MS
    for (const [sessionId, revokedAt] of this.revokedAt) {
      if (revokedAt <= threshold) this.revokedAt.delete(sessionId)
    }
  }
}
