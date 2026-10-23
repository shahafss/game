import { Inject, Injectable } from "@nestjs/common"
import { and, eq, gte, sql } from "drizzle-orm"
import { MATERIAL_IDS } from "@/data/materials.config"
import type { MaterialCounts, MaterialId } from "@/types/material"
import { apiError } from "../common/api-error"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import type { Database } from "../db/db.module"
import { notEnoughScrollsMessage } from "./material-messages"
import { ledgerEntries, playerMaterials, playerStates } from "../db/schema"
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
  passivePoints?: number
  /** Signed material deltas (feature 012). */
  materials?: MaterialCounts
}

export interface LedgerEntryInput extends LedgerRefs {
  accountId: string
  reason: LedgerReason
  goldDelta?: number
  diamondsDelta?: number
  passivePointsDelta?: number
  /** Signed material deltas (feature 012, research R3). */
  materials?: MaterialCounts
}

export interface Balances {
  gold: number
  diamonds: number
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
        passivePointsDelta: entry.passivePointsDelta ?? 0,
        materialDeltas: nonZeroMaterials(entry.materials),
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
        passivePointsDelta: delta.passivePoints ?? 0,
        materials: delta.materials,
        ...refs,
      },
    ])
    const [state] = await tx
      .select({
        gold: playerStates.gold,
        diamonds: playerStates.diamonds,
        passivePoints: playerStates.passivePoints,
      })
      .from(playerStates)
      .where(eq(playerStates.accountId, accountId))
    return state
  }

  private async applyToState(tx: Database, entry: LedgerEntryInput): Promise<void> {
    const goldDelta = entry.goldDelta ?? 0
    const diamondsDelta = entry.diamondsDelta ?? 0
    const materialDeltas = nonZeroMaterials(entry.materials)
    const passivePointsDelta = entry.passivePointsDelta ?? 0
    const marksProgress = entry.reason !== "account_created"
    const changesBalances =
      goldDelta !== 0 ||
      diamondsDelta !== 0 ||
      passivePointsDelta !== 0 ||
      Object.keys(materialDeltas).length > 0
    if (!marksProgress && !changesBalances) return

    const now = this.clock()
    // The conditions make the update atomic: a change that would go below zero matches no row.
    const updated = await tx
      .update(playerStates)
      .set({
        gold: sql`${playerStates.gold} + ${goldDelta}`,
        diamonds: sql`${playerStates.diamonds} + ${diamondsDelta}`,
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
          gte(sql`${playerStates.passivePoints} + ${passivePointsDelta}`, 0)
        )
      )
      .returning({ accountId: playerStates.accountId })
    if (updated.length === 0) {
      await this.explainRefusal(
        tx,
        entry.accountId,
        { gold: goldDelta, diamonds: diamondsDelta, passivePoints: passivePointsDelta },
        materialDeltas
      )
    }
    await this.applyMaterials(tx, entry.accountId, materialDeltas)
  }

  // Research R3: in MATERIAL_IDS order, a gain is an upsert and a loss is a conditional update, so
  // a count can never go below zero. A refusal throws and the caller's transaction rolls back the
  // whole entry (gold, diamonds and every other material included).
  private async applyMaterials(
    tx: Database,
    accountId: string,
    deltas: MaterialCounts
  ): Promise<void> {
    for (const material of MATERIAL_IDS) {
      const delta = deltas[material] ?? 0
      if (delta > 0) {
        await tx
          .insert(playerMaterials)
          .values({ accountId, material, count: delta })
          .onConflictDoUpdate({
            target: [playerMaterials.accountId, playerMaterials.material],
            set: { count: sql`${playerMaterials.count} + ${delta}` },
          })
      } else if (delta < 0) {
        const updated = await tx
          .update(playerMaterials)
          .set({ count: sql`${playerMaterials.count} + ${delta}` })
          .where(
            and(
              eq(playerMaterials.accountId, accountId),
              eq(playerMaterials.material, material),
              gte(sql`${playerMaterials.count} + ${delta}`, 0)
            )
          )
          .returning({ material: playerMaterials.material })
        if (updated.length === 0) throw materialRefusal(material, -delta)
      }
    }
  }

  private async explainRefusal(
    tx: Database,
    accountId: string,
    delta: { gold: number; diamonds: number; passivePoints: number },
    materialDeltas: MaterialCounts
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
    const owned = await tx
      .select({ material: playerMaterials.material, count: playerMaterials.count })
      .from(playerMaterials)
      .where(eq(playerMaterials.accountId, accountId))
    for (const material of MATERIAL_IDS) {
      const delta = materialDeltas[material] ?? 0
      const count = owned.find((row) => row.material === material)?.count ?? 0
      if (delta < 0 && count + delta < 0) throw materialRefusal(material, -delta)
    }
    if (state.passivePoints + delta.passivePoints < 0) {
      return apiError(409, "NOT_ENOUGH_POINTS", "Not enough passive points.")
    }
    // Every balance was checked above, so the update only missed because the row is gone.
    throw new Error("The account has no player state to change")
  }
}

/** Drops zero entries, so the stored `material_deltas` only lists what changed. */
function nonZeroMaterials(materials: MaterialCounts | undefined): MaterialCounts {
  const result: MaterialCounts = {}
  for (const material of MATERIAL_IDS) {
    const delta = materials?.[material] ?? 0
    if (delta !== 0) result[material] = delta
  }
  return result
}

/** The refusal for a material the account does not own enough of (research R3). */
function materialRefusal(material: MaterialId, needed: number): never {
  if (material === "enhancement_stone") {
    return apiError(409, "NOT_ENOUGH_STONES", "You need an Enhancement Stone.")
  }
  if (material === "purity_stone") {
    return apiError(409, "NOT_ENOUGH_PURITY_STONES", "You need a Purity Stone.")
  }
  return apiError(409, "NOT_ENOUGH_SCROLLS", notEnoughScrollsMessage(material, needed))
}
