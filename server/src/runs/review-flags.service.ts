import { Inject, Injectable } from "@nestjs/common"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import type { Database } from "../db/db.module"
import { reviewFlags } from "../db/schema"
import type { ReviewFlagReason } from "../db/schema"

export interface ReviewFlagInput {
  accountId: string
  runId: string
  reason: ReviewFlagReason
  /** What was claimed or reported, what was granted, and the limits that applied. */
  details: Record<string, unknown>
}

// The refusal record (data-model.md `review_flags`): a claim or an end report that the plausibility
// limits cut back or refused. Reviewing the flags is a later feature (moderation tools). A flag is
// written in the same transaction as the cut-back grant, or in a transaction of its own when
// nothing is granted, so a refusal never rolls its own record back.
@Injectable()
export class ReviewFlagsService {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  async record(tx: Database, flag: ReviewFlagInput): Promise<void> {
    await tx.insert(reviewFlags).values({
      accountId: flag.accountId,
      runId: flag.runId,
      reason: flag.reason,
      details: flag.details,
      createdAt: this.clock(),
    })
  }
}
