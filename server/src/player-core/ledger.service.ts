import { Inject, Injectable } from "@nestjs/common"
import { and, eq, gte, sql } from "drizzle-orm"
import { apiError } from "../common/api-error"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import type { Database } from "../db/db.module"
import { ledgerEntries, playerStates } from "../db/schema"
import type { LedgerItemChange, LedgerReason } from "../db/schema"

/** Where a ledger entry came from: the run, the request and the item it belongs to. */
export interface LedgerRefs {
  runId?: string
  requestId?: string
  itemId?: string
  itemChange?: LedgerItemChange
  details?: Record<string, unknown>
}

export interface CurrencyChange {
  gold?: number
  diamonds?: number
  rareScrolls?: number
  enhancementStones?: number
  purityStones?: number
  passivePoints?: number
}

export interface LedgerEntryInput extends LedgerRefs {
  accountId: string
  reason: LedgerReason
  goldDelta?: number
  diamondsDelta?: number
  rareScrollsDelta?: number
  enhancementStonesDelta?: number
  purityStonesDelta?: number
  passivePointsDelta?: number
}

export interface Balances {
  gold: number
  diamonds: number
  rareScrolls: number
  enhancementStones: number
  purityStones: number
  passivePoints: number
}

// The append-only change record (Constitution VIII, research R4). Every currency and item change
// of a player goes through here, inside the caller's transaction, so the balances can always be
// explained from the ledger and a rolled-back request leaves no trace.
@Injectable()
export class LedgerService {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  /**
   * Writes the entries in order. An entry's currency deltas are applied to the account's balances
   * in the same step, so a ledger row can never disagree with the state; a change that would leave
   * a balance below zero is refused (`NOT_ENOUGH_GOLD`, `NOT_ENOUGH_DIAMONDS`, `NOT_ENOUGH_SCROLLS`, `NOT_ENOUGH_STONES`,
   * `NOT_ENOUGH_PURITY_STONES`, `NOT_ENOUGH_POINTS`) and nothing is written. The first entry that is not `account_created` also sets `progressed_at` (never
   * cleared).
   */
  async record(tx: Database, entries: readonly LedgerEntryInput[]): Promise<void> {
    for (const entry of entries) {
      await this.applyToState(tx, entry)
      await tx.insert(ledgerEntries).values({
        accountId: entry.accountId,
        goldDelta: entry.goldDelta ?? 0,
        diamondsDelta: entry.diamondsDelta ?? 0,
        rareScrollsDelta: entry.rareScrollsDelta ?? 0,
        enhancementStonesDelta: entry.enhancementStonesDelta ?? 0,
        purityStonesDelta: entry.purityStonesDelta ?? 0,
        passivePointsDelta: entry.passivePointsDelta ?? 0,
        itemId: entry.itemId ?? null,
        itemChange: entry.itemChange ?? null,
        reason: entry.reason,
        runId: entry.runId ?? null,
        requestId: entry.requestId ?? null,
        details: entry.details ?? null,
        createdAt: this.clock(),
      })
    }
  }

  /** One currency change with its ledger row. Returns the balances after the change. */
  async applyCurrency(
    tx: Database,
    accountId: string,
    delta: CurrencyChange,
    reason: LedgerReason,
    refs: LedgerRefs
  ): Promise<Balances> {
    await this.record(tx, [
      {
        accountId,
        reason,
        goldDelta: delta.gold ?? 0,
        diamondsDelta: delta.diamonds ?? 0,
        rareScrollsDelta: delta.rareScrolls ?? 0,
        enhancementStonesDelta: delta.enhancementStones ?? 0,
        purityStonesDelta: delta.purityStones ?? 0,
        passivePointsDelta: delta.passivePoints ?? 0,
        ...refs,
      },
    ])
    const [state] = await tx
      .select({
        gold: playerStates.gold,
        diamonds: playerStates.diamonds,
        rareScrolls: playerStates.rareScrolls,
        enhancementStones: playerStates.enhancementStones,
        purityStones: playerStates.purityStones,
        passivePoints: playerStates.passivePoints,
      })
      .from(playerStates)
      .where(eq(playerStates.accountId, accountId))
    return state
  }

  private async applyToState(tx: Database, entry: LedgerEntryInput): Promise<void> {
    const goldDelta = entry.goldDelta ?? 0
    const diamondsDelta = entry.diamondsDelta ?? 0
    const rareScrollsDelta = entry.rareScrollsDelta ?? 0
    const enhancementStonesDelta = entry.enhancementStonesDelta ?? 0
    const purityStonesDelta = entry.purityStonesDelta ?? 0
    const passivePointsDelta = entry.passivePointsDelta ?? 0
    const marksProgress = entry.reason !== "account_created"
    const changesBalances =
      goldDelta !== 0 ||
      diamondsDelta !== 0 ||
      rareScrollsDelta !== 0 ||
      enhancementStonesDelta !== 0 ||
      purityStonesDelta !== 0 ||
      passivePointsDelta !== 0
    if (!marksProgress && !changesBalances) return

    const now = this.clock()
    // The conditions make the update atomic: a change that would go below zero matches no row.
    const updated = await tx
      .update(playerStates)
      .set({
        gold: sql`${playerStates.gold} + ${goldDelta}`,
        diamonds: sql`${playerStates.diamonds} + ${diamondsDelta}`,
        rareScrolls: sql`${playerStates.rareScrolls} + ${rareScrollsDelta}`,
        enhancementStones: sql`${playerStates.enhancementStones} + ${enhancementStonesDelta}`,
        purityStones: sql`${playerStates.purityStones} + ${purityStonesDelta}`,
        passivePoints: sql`${playerStates.passivePoints} + ${passivePointsDelta}`,
        progressedAt: marksProgress
          ? sql`coalesce(${playerStates.progressedAt}, ${now.toISOString()}::timestamptz)`
          : playerStates.progressedAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(playerStates.accountId, entry.accountId),
          gte(sql`${playerStates.gold} + ${goldDelta}`, 0),
          gte(sql`${playerStates.diamonds} + ${diamondsDelta}`, 0),
          gte(sql`${playerStates.rareScrolls} + ${rareScrollsDelta}`, 0),
          gte(sql`${playerStates.enhancementStones} + ${enhancementStonesDelta}`, 0),
          gte(sql`${playerStates.purityStones} + ${purityStonesDelta}`, 0),
          gte(sql`${playerStates.passivePoints} + ${passivePointsDelta}`, 0)
        )
      )
      .returning({ accountId: playerStates.accountId })
    if (updated.length > 0) return

    await this.explainRefusal(tx, entry.accountId, {
      gold: goldDelta,
      diamonds: diamondsDelta,
      rareScrolls: rareScrollsDelta,
      enhancementStones: enhancementStonesDelta,
      purityStones: purityStonesDelta,
      passivePoints: passivePointsDelta,
    })
  }

  private async explainRefusal(
    tx: Database,
    accountId: string,
    delta: Required<CurrencyChange>
  ): Promise<never> {
    const [state] = await tx
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, accountId))
    if (!state) throw new Error("The account has no player state")
    if (state.gold + delta.gold < 0) {
      return apiError(409, "NOT_ENOUGH_GOLD", "Not enough gold.")
    }
    if (state.diamonds + delta.diamonds < 0) {
      return apiError(409, "NOT_ENOUGH_DIAMONDS", "Not enough diamonds.")
    }
    if (state.rareScrolls + delta.rareScrolls < 0) {
      return apiError(409, "NOT_ENOUGH_SCROLLS", "Not enough rare scrolls.")
    }
    if (state.enhancementStones + delta.enhancementStones < 0) {
      return apiError(409, "NOT_ENOUGH_STONES", "You need an Enhancement Stone.")
    }
    if (state.purityStones + delta.purityStones < 0) {
      return apiError(409, "NOT_ENOUGH_PURITY_STONES", "You need a Purity Stone.")
    }
    if (state.passivePoints + delta.passivePoints < 0) {
      return apiError(409, "NOT_ENOUGH_POINTS", "Not enough passive points.")
    }
    // Every balance was checked above, so the update only missed because the row is gone.
    throw new Error("The account has no player state to change")
  }
}
