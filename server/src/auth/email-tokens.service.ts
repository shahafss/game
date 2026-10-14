import { Inject, Injectable } from "@nestjs/common"
import { and, eq, gt, isNull } from "drizzle-orm"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { emailTokens } from "../db/schema"
import { generateToken, hashToken } from "./tokens"

export type EmailTokenPurpose = "verify_email" | "reset_password"

const HOUR_MS = 3_600_000
const LIFETIME_MS: Record<EmailTokenPurpose, number> = {
  verify_email: 24 * HOUR_MS,
  reset_password: HOUR_MS,
}

@Injectable()
export class EmailTokensService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock
  ) {}

  /** Returns the raw token (only its hash is stored). Earlier unused tokens of the pair die. */
  async issue(accountId: string, purpose: EmailTokenPurpose): Promise<string> {
    const now = this.clock()
    const token = generateToken()
    await this.db.transaction(async (tx) => {
      await tx
        .delete(emailTokens)
        .where(
          and(
            eq(emailTokens.accountId, accountId),
            eq(emailTokens.purpose, purpose),
            isNull(emailTokens.usedAt)
          )
        )
      await tx.insert(emailTokens).values({
        accountId,
        purpose,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + LIFETIME_MS[purpose]),
        createdAt: now,
      })
    })
    return token
  }

  /**
   * Marks the token used and returns its account id, or null when it is not usable. `executor`
   * lets a caller consume inside its own transaction.
   */
  async consume(
    rawToken: string,
    purpose: EmailTokenPurpose,
    executor: Database = this.db
  ): Promise<string | null> {
    const now = this.clock()
    const [row] = await executor
      .update(emailTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(emailTokens.tokenHash, hashToken(rawToken)),
          eq(emailTokens.purpose, purpose),
          isNull(emailTokens.usedAt),
          gt(emailTokens.expiresAt, now)
        )
      )
      .returning({ accountId: emailTokens.accountId })
    return row?.accountId ?? null
  }

  /** Like consume, without using the token up. */
  async peek(rawToken: string, purpose: EmailTokenPurpose): Promise<string | null> {
    const [row] = await this.db
      .select({ accountId: emailTokens.accountId })
      .from(emailTokens)
      .where(
        and(
          eq(emailTokens.tokenHash, hashToken(rawToken)),
          eq(emailTokens.purpose, purpose),
          isNull(emailTokens.usedAt),
          gt(emailTokens.expiresAt, this.clock())
        )
      )
    return row?.accountId ?? null
  }
}
