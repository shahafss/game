import { randomUUID } from "node:crypto"
import { Inject, Injectable } from "@nestjs/common"
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm"
import { isUUID } from "class-validator"
import { apiError, apiErrorWithDetails } from "../common/api-error"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { accounts, items, ledgerEntries, playerMaterials, playerStates } from "../db/schema"
import { LedgerService } from "../player-core/ledger.service"
import { PlayerStateService, itemRowToDto } from "../player-core/player-state.service"
import { IdempotencyService } from "../player/idempotency.service"
import type { AdminChangeRequestDto } from "./admin.dto"
import { ADMIN_MAX_AMOUNT, MAX_STORED_BALANCE } from "@/data/admin.config"
import { createItem } from "@/data/itemFactory"
import { getItemBase } from "@/data/items.catalog"
import { MATERIAL_IDS } from "@/data/materials.config"
import { toItemId } from "@/types/ids"
import type {
  AdminChangeDto,
  AdminCurrency,
  AdminCurrencyChange,
  AdminHistoryResponse,
  AdminItemGrant,
  AdminItemRef,
  AdminPlayerView,
} from "@/types/admin"
import type { Rarity } from "@/types/item"
import type { MaterialCounts, MaterialId } from "@/types/material"

const NOT_FOUND_MESSAGE = "No account was found."

/** Changes per history page (research R8). */
const HISTORY_PAGE_SIZE = 20

// The admin panel's operations on a player (feature 024). It never logs a query, an email or a
// note (FR-018).
@Injectable()
export class AdminService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PlayerStateService) private readonly playerState: PlayerStateService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService
  ) {}

  /**
   * Finds a player by account id or by email (research R4) and answers the full view. The reads
   * run in one read-only REPEATABLE READ snapshot, like `PlayerStateService.toDto`.
   */
  async find(query: string): Promise<AdminPlayerView> {
    const text = query.trim()
    const isId = isUUID(text)
    if (!isId && !text.includes("@")) {
      return apiError(400, "VALIDATION_FAILED", "The request is not valid.", {
        query: "must be an account id or an email",
      })
    }
    return this.db.transaction(
      async (tx) => {
        const [account] = await tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(
            isId ? eq(accounts.id, text.toLowerCase()) : eq(accounts.email, text.toLowerCase())
          )
        if (!account) return apiError(404, "PLAYER_NOT_FOUND", NOT_FOUND_MESSAGE)
        return this.view(tx, account.id)
      },
      { isolationLevel: "repeatable read", accessMode: "read only" }
    )
  }

  /**
   * Applies one admin change to the target (research R5), all or nothing, in the order of the
   * contract: body checks, target exists, lock, idempotency lookup, balances, writes. A repeat of
   * an applied `requestId` answers what the first request answered and changes nothing.
   */
  async applyChange(
    adminAccountId: string,
    targetAccountId: string,
    body: AdminChangeRequestDto
  ): Promise<AdminPlayerView> {
    const currencies = this.validatedCurrencies(body.currencies)
    const grants = this.validatedGrants(body.grantItems)
    const removeItemIds = this.validatedRemovals(body.removeItemIds)
    if (currencies.length === 0 && grants.length === 0 && removeItemIds.length === 0) {
      return this.invalid("currencies", "must contain at least one change")
    }

    return this.db.transaction(async (tx) => {
      // The admin service's own lock: a missing row is a 404 for the target, never a 401 that
      // would end the admin's own session (`PlayerStateService.lock` answers 401).
      const [state] = await tx
        .select({ gold: playerStates.gold, diamonds: playerStates.diamonds })
        .from(playerStates)
        .where(eq(playerStates.accountId, targetAccountId))
        .for("update")
      if (!state) return apiError(404, "PLAYER_NOT_FOUND", NOT_FOUND_MESSAGE)

      return this.idempotency.run(tx, targetAccountId, body.requestId, "admin", async () => {
        const materialCounts = await this.playerState.materialCounts(tx, targetAccountId)
        const owned = (currency: AdminCurrency): number =>
          currency === "gold"
            ? state.gold
            : currency === "diamonds"
              ? state.diamonds
              : (materialCounts[currency] ?? 0)

        let goldDelta = 0
        let diamondsDelta = 0
        const materialDeltas: MaterialCounts = {}
        for (const change of currencies) {
          const balance = owned(change.currency)
          if (change.direction === "remove" && change.amount > balance) {
            return apiErrorWithDetails(409, "BALANCE_TOO_LOW", "The player has too little.", {
              currency: change.currency,
              owned: balance,
              requested: change.amount,
            })
          }
          if (change.direction === "grant" && balance + change.amount > MAX_STORED_BALANCE) {
            return apiErrorWithDetails(409, "BALANCE_TOO_HIGH", "The balance would be too high.", {
              currency: change.currency,
              owned: balance,
              max: MAX_STORED_BALANCE,
            })
          }
          const signed = change.direction === "grant" ? change.amount : -change.amount
          if (change.currency === "gold") goldDelta = signed
          else if (change.currency === "diamonds") diamondsDelta = signed
          else materialDeltas[change.currency] = signed
        }

        // Every removal must be an item of the target (R5 step 6); one that is not refuses the
        // whole change.
        const removedRows =
          removeItemIds.length === 0
            ? []
            : await tx
                .select()
                .from(items)
                .where(and(eq(items.accountId, targetAccountId), inArray(items.id, removeItemIds)))
        if (removedRows.length !== removeItemIds.length) {
          return apiError(409, "ITEM_NOT_FOUND", "An item to remove was not found.")
        }

        // The ledger rows of one change share the admin, the request and the reason (R6).
        const refs = { adminAccountId, requestId: body.requestId }
        if (currencies.length > 0) {
          await this.ledger.record(tx, [
            {
              accountId: targetAccountId,
              reason: "admin",
              goldDelta,
              diamondsDelta,
              materials: materialDeltas,
              ...refs,
              details: { note: body.note },
            },
          ])
        }
        // Removals first: the ledger row, then the row delete (the description outlives the row).
        for (const row of removedRows) {
          await this.ledger.record(tx, [
            {
              accountId: targetAccountId,
              reason: "admin",
              itemId: row.id,
              itemChange: "removed",
              ...refs,
              details: {
                note: body.note,
                baseId: row.baseId,
                rarity: row.rarity,
                level: row.level,
                equippedHeroId: row.equippedHeroId,
              },
            },
          ])
          await tx.delete(items).where(eq(items.id, row.id))
        }
        for (const grant of grants) {
          for (let copy = 0; copy < grant.copies; copy++) {
            await this.createGrantedItem(tx, targetAccountId, grant, refs, body.note)
          }
        }
        await this.playerState.bumpVersion(tx, targetAccountId)
        return this.view(tx, targetAccountId)
      })
    })
  }

  /**
   * The admin changes of an account, newest first (research R8). A change is the group of
   * `reason = 'admin'` ledger rows with one request id. The cursor is a group filter (`HAVING`),
   * never a row filter, so a change is never split across two pages. One account's admin changes
   * never interleave in the ledger (each holds the account's row lock), so `max(id)` is exact.
   */
  async history(accountId: string, before?: number): Promise<AdminHistoryResponse> {
    const [account] = await this.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.id, accountId))
    if (!account) return apiError(404, "PLAYER_NOT_FOUND", NOT_FOUND_MESSAGE)

    const lastRowId = sql<string>`max(${ledgerEntries.id})`
    const groups = await this.db
      .select({ requestId: ledgerEntries.requestId, lastRowId })
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.accountId, accountId), eq(ledgerEntries.reason, "admin")))
      .groupBy(ledgerEntries.requestId)
      .having(before === undefined ? undefined : lt(lastRowId, before))
      .orderBy(desc(lastRowId))
      .limit(HISTORY_PAGE_SIZE + 1)
    const hasMore = groups.length > HISTORY_PAGE_SIZE
    const page = groups.slice(0, HISTORY_PAGE_SIZE)
    if (page.length === 0) return { changes: [], nextBefore: null }

    const requestIds = page.flatMap((group) => (group.requestId === null ? [] : [group.requestId]))
    const rows = await this.db
      .select()
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.accountId, accountId),
          eq(ledgerEntries.reason, "admin"),
          inArray(ledgerEntries.requestId, requestIds)
        )
      )
      .orderBy(asc(ledgerEntries.id))

    const changes = page.map((group) =>
      historyChange(
        group.requestId ?? "",
        rows.filter((row) => row.requestId === group.requestId)
      )
    )
    return { changes, nextBefore: hasMore ? Number(page[page.length - 1].lastRowId) : null }
  }

  /** Each currency at most once, known amounts within the currency's maximum (FR-008, R9). */
  private validatedCurrencies(
    changes: readonly AdminCurrencyChange[] | undefined
  ): AdminCurrencyChange[] {
    const seen = new Set<AdminCurrency>()
    for (const change of changes ?? []) {
      if (seen.has(change.currency)) return this.invalid("currencies", "lists a currency twice")
      seen.add(change.currency)
      if (change.amount > ADMIN_MAX_AMOUNT[change.currency]) {
        return this.invalid("currencies", `${change.currency} is above its maximum`)
      }
    }
    return [...(changes ?? [])]
  }

  /** Each line names a catalog item (the DTO checked rarity, level and copies). */
  private validatedGrants(grants: readonly AdminItemGrant[] | undefined): AdminItemGrant[] {
    for (const grant of grants ?? []) {
      if (!getItemBase(grant.baseId)) {
        return this.invalid("grantItems", "contains an unknown item")
      }
    }
    return [...(grants ?? [])]
  }

  /** Each removal id at most once; compared in lower case, as ids are stored. */
  private validatedRemovals(ids: readonly string[] | undefined): string[] {
    const lowered = (ids ?? []).map((id) => id.toLowerCase())
    if (new Set(lowered).size !== lowered.length) {
      return this.invalid("removeItemIds", "lists an item twice")
    }
    return lowered
  }

  /** One copy of a grant line: the item row (`source: "admin"`, no options) and its ledger row. */
  private async createGrantedItem(
    tx: Database,
    accountId: string,
    grant: AdminItemGrant,
    refs: { adminAccountId: string; requestId: string },
    note: string
  ): Promise<void> {
    const item = createItem({
      id: toItemId(randomUUID()),
      baseId: grant.baseId,
      rarity: grant.rarity,
      level: grant.level,
    })
    await tx.insert(items).values({
      id: item.id,
      accountId,
      baseId: item.baseId,
      slot: item.slot,
      rarity: item.rarity,
      level: item.level,
      investedDiamonds: item.investedDiamonds,
      baseStats: item.baseStats,
      weaponType: item.weaponType ?? null,
      options: [],
      dropOptions: [],
      equippedHeroId: null,
      createdAt: this.clock(),
      source: "admin",
    })
    await this.ledger.record(tx, [
      {
        accountId,
        reason: "admin",
        itemId: item.id,
        itemChange: "created",
        ...refs,
        details: { note, baseId: item.baseId, rarity: item.rarity, level: item.level },
      },
    ])
  }

  private invalid(field: string, message: string): never {
    return apiError(400, "VALIDATION_FAILED", "The request is not valid.", { [field]: message })
  }

  /**
   * The player as the panel shows it: account, balances, all six materials and every item with the
   * hero wearing it and its source. Read on the caller's executor, so a change answers with the
   * state it just wrote. An account without a player state counts as not found.
   */
  async view(executor: Database, accountId: string): Promise<AdminPlayerView> {
    const [account] = await executor
      .select({ id: accounts.id, kind: accounts.kind, email: accounts.email })
      .from(accounts)
      .where(eq(accounts.id, accountId))
    const [state] = await executor
      .select({
        gold: playerStates.gold,
        diamonds: playerStates.diamonds,
        version: playerStates.version,
      })
      .from(playerStates)
      .where(eq(playerStates.accountId, accountId))
    if (!account || !state) return apiError(404, "PLAYER_NOT_FOUND", NOT_FOUND_MESSAGE)

    const materialRows = await executor
      .select({ material: playerMaterials.material, count: playerMaterials.count })
      .from(playerMaterials)
      .where(eq(playerMaterials.accountId, accountId))
    const materials = Object.fromEntries(
      MATERIAL_IDS.map((materialId) => [materialId, 0])
    ) as Record<MaterialId, number>
    for (const row of materialRows) materials[row.material as MaterialId] = row.count

    // Oldest first, ties by id, like the player's own inventory.
    const itemRows = await executor
      .select()
      .from(items)
      .where(eq(items.accountId, accountId))
      .orderBy(asc(items.createdAt), asc(items.id))

    return {
      account: { id: account.id, kind: account.kind, email: account.email },
      gold: state.gold,
      diamonds: state.diamonds,
      materials,
      items: itemRows.map((row) => ({
        ...itemRowToDto(row),
        equippedHeroId: row.equippedHeroId,
        source: row.source,
      })),
      version: Number(state.version),
    }
  }
}

type LedgerRow = typeof ledgerEntries.$inferSelect

/** One change of the history from its ledger rows (oldest row first). */
function historyChange(requestId: string, rows: readonly LedgerRow[]): AdminChangeDto {
  const first = rows[0]
  const currencies: AdminChangeDto["currencies"] = {}
  const itemsGranted: AdminItemRef[] = []
  const itemsRemoved: AdminItemRef[] = []
  for (const row of rows) {
    if (row.itemChange === "created" || row.itemChange === "removed") {
      const details = row.details ?? {}
      const ref: AdminItemRef = {
        itemId: row.itemId ?? "",
        baseId: String(details.baseId ?? ""),
        rarity: details.rarity as Rarity,
        level: Number(details.level ?? 0),
      }
      if (row.itemChange === "created") itemsGranted.push(ref)
      else itemsRemoved.push(ref)
      continue
    }
    if (row.goldDelta !== 0) currencies.gold = row.goldDelta
    if (row.diamondsDelta !== 0) currencies.diamonds = row.diamondsDelta
    for (const [material, delta] of Object.entries(row.materialDeltas)) {
      if (delta !== 0) currencies[material as MaterialId] = delta
    }
  }
  return {
    requestId,
    at: first.createdAt.toISOString(),
    adminAccountId: first.adminAccountId ?? "",
    note: String(first.details?.note ?? ""),
    currencies,
    itemsGranted,
    itemsRemoved,
  }
}
