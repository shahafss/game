import { randomUUID } from "node:crypto"
import { Inject, Injectable } from "@nestjs/common"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { apiError } from "../common/api-error"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { items, playerMaterials, playerStates, runClaims, runs } from "../db/schema"
import type { LedgerReason } from "../db/schema"
import { LedgerService } from "./ledger.service"
import { DEFAULT_HERO_ID, heroLevelFromXp } from "@/data/heroes.config"
import { createItem } from "@/data/itemFactory"
import { availablePassivePoints } from "@/data/passiveSkills.rules"
import type { PlayerStateDto } from "@/types/api"
import type { ItemId } from "@/types/ids"
import { toItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"
import type { MaterialCounts, MaterialId } from "@/types/material"
import { DEFAULT_DIFFICULTY, DEFAULT_STAGE_ID } from "@/types/save"

type ItemRow = typeof items.$inferSelect

/** The common weapon base each hero of a new account starts with, already equipped. */
export const STARTER_WEAPONS = Symbol("STARTER_WEAPONS")
export type StarterWeapons = Readonly<Record<string, string>>
export const DEFAULT_STARTER_WEAPONS: StarterWeapons = Object.freeze({
  warrior: "dex_sword",
  mage: "dex_staff",
  archer: "dex_bow",
})
export type PlayerStateRow = typeof playerStates.$inferSelect

export const itemRowToDto = (row: ItemRow): Item => ({
  id: toItemId(row.id),
  baseId: row.baseId,
  slot: row.slot,
  rarity: row.rarity,
  level: row.level,
  baseStats: row.baseStats,
  investedDiamonds: row.investedDiamonds,
  ...(row.weaponType ? { weaponType: row.weaponType } : {}),
  // Only an enhanced item carries options (feature 011), like weaponType above.
  ...(row.options.length > 0 ? { options: row.options } : {}),
  // Likewise only an item that dropped with drop options carries them (feature 014).
  ...(row.dropOptions.length > 0 ? { dropOptions: row.dropOptions } : {}),
})

// The player's server-owned state: its starting values and the DTO the API answers with
// (data-model.md "player_states", FR-020).
@Injectable()
export class PlayerStateService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(STARTER_WEAPONS) private readonly starterWeapons: StarterWeapons
  ) {}

  /**
   * Writes the starting state of a new account (the values of the old empty save) and its
   * `account_created` ledger entry. Call it inside the transaction that creates the account.
   */
  async createInitial(tx: Database, accountId: string): Promise<void> {
    await tx.insert(playerStates).values({
      accountId,
      ...this.startingValues(),
    })
    await this.ledger.record(tx, [{ accountId, reason: "account_created" }])
    await this.grantStarterWeapons(tx, accountId, "account_created")
  }

  /**
   * Creates each hero's common starter weapon (`DEFAULT_STARTER_WEAPONS`), equipped on that hero. New
   * accounts pass `account_created`, so the weapons don't count as progress.
   */
  async grantStarterWeapons(tx: Database, accountId: string, reason: LedgerReason): Promise<void> {
    for (const [heroId, baseId] of Object.entries(this.starterWeapons)) {
      const item = createItem({ id: toItemId(randomUUID()), baseId, rarity: "common" })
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
        equippedHeroId: heroId,
        createdAt: this.clock(),
        source: "starter",
      })
      await this.ledger.record(tx, [
        {
          accountId,
          reason,
          itemId: item.id,
          itemChange: "created",
          details: { baseId: item.baseId, rarity: item.rarity, equippedHeroId: heroId },
        },
      ])
    }
  }

  /**
   * The account's non-zero material counts from `player_materials` (feature 012, research R11).
   * Pass the transaction to read inside it, so a check sees the locked player's own balances.
   */
  async materialCounts(executor: Database, accountId: string): Promise<MaterialCounts> {
    const rows = await executor
      .select({ material: playerMaterials.material, count: playerMaterials.count })
      .from(playerMaterials)
      .where(eq(playerMaterials.accountId, accountId))
    const counts: MaterialCounts = {}
    for (const row of rows) {
      if (row.count > 0) counts[row.material as MaterialId] = row.count
    }
    return counts
  }

  /** The player-state columns of a new account (also what the dev reset puts back). */
  startingValues(): Omit<typeof playerStates.$inferInsert, "accountId" | "version"> {
    return {
      gold: 0,
      diamonds: 0,
      bestStageTimes: {},
      selectedHeroId: DEFAULT_HERO_ID,
      selectedStageId: DEFAULT_STAGE_ID,
      selectedDifficulty: DEFAULT_DIFFICULTY,
      unlockedStages: [DEFAULT_STAGE_ID],
      // Explicit: the dev reset writes these values, and the column default would leave wins in place.
      normalWonStages: [],
      heroProgression: {},
      skillTree: {},
      // Explicit for the same reason: the dev reset starts the tutorial again (feature 044).
      tutorialStep: "notStarted",
      // Explicit for the same reason: the dev reset clears the done side tours (feature 044 Revision 1).
      tutorialToursDone: [],
      progressedAt: null,
      updatedAt: this.clock(),
    }
  }

  /**
   * Locks the account's `player_states` row (`SELECT … FOR UPDATE`) and returns it. Every request
   * that writes the player's state starts here, so one account's writes run one at a time and the
   * versions follow the real order (research R4). Call it first in the transaction.
   */
  async lock(tx: Database, accountId: string): Promise<PlayerStateRow> {
    const [state] = await tx
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, accountId))
      .for("update")
    // The access token outlives a deleted account until it expires.
    if (!state) return apiError(401, "SESSION_INVALID", "The session is not valid.")
    return state
  }

  /**
   * Increases `player_states.version` by exactly 1. Call it once per transaction that changed
   * anything in `PlayerStateDto`, after `lock`.
   */
  async bumpVersion(tx: Database, accountId: string): Promise<void> {
    await tx
      .update(playerStates)
      .set({ updatedAt: this.clock(), version: sql`${playerStates.version} + 1` })
      .where(eq(playerStates.accountId, accountId))
  }

  /**
   * The items the account's active run granted that still exist (FR-010a): they can't be
   * equipped, upgraded or dismantled until the run is over. Empty without an active run. Read it
   * on the executor of the request, so it sees the same snapshot (or the same lock) as the rest.
   */
  async lockedItemIds(executor: Database, accountId: string): Promise<ItemId[]> {
    const claims = await executor
      .select({ granted: runClaims.granted })
      .from(runClaims)
      .innerJoin(runs, eq(runs.id, runClaims.runId))
      .where(and(eq(runs.accountId, accountId), eq(runs.status, "active")))
      .orderBy(
        asc(runClaims.createdAt),
        asc(runClaims.kind),
        asc(runClaims.claimKey),
        asc(runClaims.piece)
      )
    const grantedIds = claims.flatMap((claim) => claim.granted.itemIds)
    if (grantedIds.length === 0) return []
    const existing = await executor
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.accountId, accountId), inArray(items.id, grantedIds)))
    const existingIds = new Set(existing.map((row) => row.id))
    return grantedIds.filter((id) => existingIds.has(id)).map(toItemId)
  }

  /**
   * The state as the client sees it. `deviceKey` is the request's `X-Device-Key`; it decides
   * `activeRunRef.sameDevice`. Pass the caller's transaction to read inside it. Without one, the
   * reads run in a single read-only REPEATABLE READ snapshot, so a concurrent action can't show
   * (for example) a dismantled item gone before its refund.
   */
  toDto(accountId: string, deviceKey?: string, executor?: Database): Promise<PlayerStateDto> {
    if (executor) return this.readDto(executor, accountId, deviceKey)
    return this.db.transaction((tx) => this.readDto(tx, accountId, deviceKey), {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    })
  }

  private async readDto(
    executor: Database,
    accountId: string,
    deviceKey: string | undefined
  ): Promise<PlayerStateDto> {
    const [state] = await executor
      .select()
      .from(playerStates)
      .where(eq(playerStates.accountId, accountId))
    // The access token outlives a deleted account until it expires.
    if (!state) return apiError(401, "SESSION_INVALID", "The session is not valid.")
    // Oldest first, ties by id, so the inventory order is the same on every call.
    const itemRows = await executor
      .select()
      .from(items)
      .where(eq(items.accountId, accountId))
      .orderBy(asc(items.createdAt), asc(items.id))
    const [activeRun] = await executor
      .select({ id: runs.id, deviceKey: runs.deviceKey })
      .from(runs)
      .where(and(eq(runs.accountId, accountId), eq(runs.status, "active")))

    const heroEquipment: Record<string, Partial<Record<EquipSlot, ItemId>>> = {}
    for (const row of itemRows) {
      if (!row.equippedHeroId) continue
      heroEquipment[row.equippedHeroId] = {
        ...heroEquipment[row.equippedHeroId],
        [row.slot]: toItemId(row.id),
      }
    }

    const heroProgression: PlayerStateDto["heroProgression"] = {}
    for (const [heroId, progress] of Object.entries(state.heroProgression)) {
      const level = heroLevelFromXp(progress.xp)
      heroProgression[heroId] = {
        xp: progress.xp,
        level,
        passivePoints: availablePassivePoints(level, state.skillTree[heroId] ?? {}),
        highestClearedStage: progress.highestClearedStage ?? 0,
      }
    }

    return {
      gold: state.gold,
      diamonds: state.diamonds,
      materials: await this.materialCounts(executor, accountId),
      bestStageTimes: state.bestStageTimes,
      selectedHeroId: state.selectedHeroId,
      selectedStageId: state.selectedStageId,
      selectedDifficulty: state.selectedDifficulty,
      unlockedStages: state.unlockedStages,
      normalWonStages: state.normalWonStages,
      heroProgression,
      skillTree: state.skillTree,
      inventory: itemRows.map(itemRowToDto),
      heroEquipment,
      activeRunRef: activeRun
        ? {
            runId: activeRun.id,
            sameDevice: deviceKey !== undefined && deviceKey === activeRun.deviceKey,
            lockedItemIds: await this.lockedItemIds(executor, accountId),
          }
        : null,
      hasProgress: state.progressedAt !== null,
      tutorialStep: state.tutorialStep,
      tutorialToursDone: state.tutorialToursDone,
      version: Number(state.version),
    }
  }
}
