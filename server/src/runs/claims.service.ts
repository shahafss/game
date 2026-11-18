import { randomUUID } from "node:crypto"
import { Inject, Injectable } from "@nestjs/common"
import { and, asc, eq, inArray } from "drizzle-orm"
import { apiError } from "../common/api-error"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { items, runClaims, runs } from "../db/schema"
import type { ItemSource, ReviewFlagReason, RunClaimGrant } from "../db/schema"
import { LedgerService } from "../player-core/ledger.service"
import { PlayerStateService, itemRowToDto } from "../player-core/player-state.service"
import type { RunClaimDto } from "./dto/run.dto"
import { loadoutEffects } from "./loadout-effects"
import { ReviewFlagsService } from "./review-flags.service"
import { RunExpiryService } from "./run-expiry.service"
import { createItem } from "@/data/itemFactory"
import { applyGoldBonus } from "@/data/itemOptions.rules"
import { chestPieces, rollChestByIdentity, rollGearDrop } from "@/data/loot.rules"
import type { ChestPiece, ItemRoll } from "@/data/loot.rules"
import { addMaterials } from "@/data/materials.rules"
import { rollScrollRank } from "@/data/materialDrops.rules"
import { createRng, deriveSeed } from "@/data/rng"
import {
  maxBossChests,
  maxGearDrops,
  maxMiniChests,
  maxPurityDrops,
  maxScrollDrops,
  maxStageTimeFor,
  maxStoneDrops,
} from "@/data/runLimits"
import { getStageById, stageNumberOf } from "@/data/stages.config"
import type { RunClaimResponse, RunResultDto } from "@/types/api"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import type { MaterialCounts } from "@/types/material"

type RunRow = typeof runs.$inferSelect

const DAY_MS = 24 * 3_600_000

type ChestClaimKind = "chest" | "miniChest"

const isChestKind = (kind: string): kind is ChestClaimKind =>
  kind === "chest" || kind === "miniChest"

/**
 * The pieces of a chest claim's chest (feature 026, FR-013, SC-006; feature 037, research R1,
 * R2): the shared rule `rollChestByIdentity` with the run's seed, the claim's kind, index and
 * stage time, the run's stored material factor and its stage, listed by `chestPieces`. The game
 * calls the same rules with the same arguments. A dev run's chest beyond the bosses reached is
 * rolled like any chest (FR-015).
 */
const chestPiecesOfClaim = (
  run: RunRow,
  claim: RunClaimDto & { kind: ChestClaimKind }
): ChestPiece[] =>
  chestPieces(
    rollChestByIdentity(
      run.seed,
      claim.kind,
      claim.index,
      claim.stageTimeMs,
      run.materialFactor,
      stageNumberOf(run.stageId)
    )
  )

/** What a claim decided: a grant (maybe a repeat), or a refusal that was written to the flags. */
type ClaimOutcome = { refused: false; response: RunClaimResponse } | { refused: true }

interface Refusal {
  reason: ReviewFlagReason
  /** A short machine-readable name of the rule that was broken. */
  rule: string
  limits?: Record<string, unknown>
}

// Loot claims (contracts/player-api.md "POST /runs/:runId/claims", research R3, R5, R6). The game
// reports what it collected; the server derives the contents from the run's seed, kind and index,
// checks that the run could have dropped it, and grants it once per (run, kind, index, piece).
// A chest is granted piece by piece (feature 037, contracts/loot-claims.md): `piece` names one
// entry of `chestPieces`; every other kind has piece 0.
@Injectable()
export class ClaimsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PlayerStateService) private readonly playerState: PlayerStateService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(ReviewFlagsService) private readonly reviewFlags: ReviewFlagsService,
    @Inject(RunExpiryService) private readonly expiry: RunExpiryService
  ) {}

  async claim(
    accountId: string,
    deviceKey: string,
    runId: string,
    claim: RunClaimDto
  ): Promise<RunClaimResponse> {
    await this.expiry.expireStale(accountId)

    const outcome = await this.db.transaction(async (tx) => {
      await this.playerState.lock(tx, accountId)
      return this.decide(tx, accountId, deviceKey, runId, claim)
    })
    // The refusal is thrown after the transaction committed, so its review flag stays.
    if (outcome.refused) {
      return apiError(409, "CLAIM_REFUSED", "The run could not have collected this loot.")
    }
    return outcome.response
  }

  private async decide(
    tx: Database,
    accountId: string,
    deviceKey: string,
    runId: string,
    claim: RunClaimDto
  ): Promise<ClaimOutcome> {
    const [run] = await tx
      .select()
      .from(runs)
      .where(and(eq(runs.id, runId), eq(runs.accountId, accountId)))
    if (!run) return apiError(409, "RUN_NOT_ACTIVE", "The run is not active.")
    if (run.deviceKey !== deviceKey) {
      return apiError(409, "RUN_OTHER_DEVICE", "The run belongs to another device.")
    }
    const now = this.clock()
    if (!this.acceptsClaims(run, now)) {
      return apiError(409, "RUN_NOT_ACTIVE", "The run is not active.")
    }

    const [existing] = await tx
      .select()
      .from(runClaims)
      .where(
        and(
          eq(runClaims.runId, runId),
          eq(runClaims.kind, claim.kind),
          eq(runClaims.claimKey, claim.index),
          eq(runClaims.piece, claim.piece ?? 0)
        )
      )
    if (existing) {
      return { refused: false, response: await this.storedGrant(tx, existing.granted, accountId) }
    }

    const chest = isChestKind(claim.kind)
      ? chestPiecesOfClaim(run, { ...claim, kind: claim.kind })
      : null
    const refusal =
      this.findRefusal(run, claim, now) ??
      (chest ? await this.findChestPieceRefusal(tx, run, claim, chest) : null)
    if (refusal) {
      // A dev run is refused like any other, but never flagged for review (research R13).
      if (!run.dev) {
        await this.reviewFlags.record(tx, {
          accountId,
          runId,
          reason: refusal.reason,
          details: {
            claim,
            rule: refusal.rule,
            ...(refusal.limits ? { limits: refusal.limits } : {}),
          },
        })
      }
      return { refused: true }
    }

    return { refused: false, response: await this.grant(tx, run, claim, now, chest) }
  }

  // An active run, or a run that ended less than 24 hours ago (loot collected offline and sent
  // later still counts, FR-015a). An abandoned run refuses every claim (FR-014).
  private acceptsClaims(run: RunRow, now: Date): boolean {
    if (run.status === "active") return true
    if (run.status === "abandoned" || run.endedAt === null) return false
    return now.getTime() - run.endedAt.getTime() < DAY_MS
  }

  // The rules and limits a claim has to pass. Dev runs skip the limits (research R13) but not the
  // rule that an ended run's loot comes from stage time it reached.
  private findRefusal(run: RunRow, claim: RunClaimDto, now: Date): Refusal | null {
    if (
      run.status === "ended" &&
      run.result !== null &&
      claim.stageTimeMs > run.result.stageTimeMs
    ) {
      return {
        reason: "claim_rule",
        rule: "stage_time_above_result",
        limits: { stageTimeMs: run.result.stageTimeMs },
      }
    }
    if (run.dev) return null

    const stage = getStageById(run.stageId)
    if (!stage) throw new Error(`Run ${run.id} has an unknown stage`)
    if (claim.stageTimeMs > stage.stageLengthMs) {
      return {
        reason: "claim_rule",
        rule: "stage_time_beyond_stage",
        limits: { stageLengthMs: stage.stageLengthMs },
      }
    }
    // The limits use server time since the start; for an ended run it stops at the end, so they
    // never loosen afterwards.
    const endOfTime = run.status === "ended" && run.endedAt ? run.endedAt : now
    const elapsedMs = endOfTime.getTime() - run.startedAt.getTime()
    if (claim.stageTimeMs > maxStageTimeFor(elapsedMs)) {
      return {
        reason: "claim_rule",
        rule: "stage_time_not_reachable",
        limits: { elapsedMs, allowedMs: Math.floor(maxStageTimeFor(elapsedMs)) },
      }
    }

    const { stageTimeMs, index } = claim
    switch (claim.kind) {
      case "gear": {
        const limit = maxGearDrops(stage.id, run.difficulty, stageTimeMs)
        return index >= limit
          ? { reason: "claim_over_limit", rule: "gear_index_over_limit", limits: { limit } }
          : null
      }
      case "scroll": {
        const limit = maxScrollDrops(stage.id, run.difficulty, stageTimeMs, run.materialFactor)
        return index >= limit
          ? { reason: "claim_over_limit", rule: "scroll_index_over_limit", limits: { limit } }
          : null
      }
      case "stone": {
        const limit = maxStoneDrops(stage.id, run.difficulty, stageTimeMs, run.materialFactor)
        return index >= limit
          ? { reason: "claim_over_limit", rule: "stone_index_over_limit", limits: { limit } }
          : null
      }
      case "purity": {
        const limit = maxPurityDrops(stage.id, run.difficulty, stageTimeMs, run.materialFactor)
        return index >= limit
          ? { reason: "claim_over_limit", rule: "purity_index_over_limit", limits: { limit } }
          : null
      }
      case "chest": {
        // The chest index counts boss deaths in order, so it is below the bosses reached.
        const limit = maxBossChests(stage.id, stageTimeMs)
        return index >= limit
          ? { reason: "claim_over_limit", rule: "chest_index_over_bosses", limits: { limit } }
          : null
      }
      case "miniChest": {
        const limit = maxMiniChests(stage.id, run.difficulty, stageTimeMs)
        return index >= limit
          ? { reason: "claim_over_limit", rule: "mini_chest_index_over_limit", limits: { limit } }
          : null
      }
    }
  }

  // A chest piece's own rules, checked for every run (a dev run too, unflagged) after the limits
  // (feature 037, contracts/loot-claims.md). The pieces of one chest come from one roll, so they
  // carry one stage time (research R9); and the piece must be one the chest holds.
  private async findChestPieceRefusal(
    tx: Database,
    run: RunRow,
    claim: RunClaimDto,
    chest: ChestPiece[]
  ): Promise<Refusal | null> {
    const [claimed] = await tx
      .select({ stageTimeMs: runClaims.stageTimeMs })
      .from(runClaims)
      .where(
        and(
          eq(runClaims.runId, run.id),
          eq(runClaims.kind, claim.kind),
          eq(runClaims.claimKey, claim.index)
        )
      )
      .limit(1)
    if (claimed && claimed.stageTimeMs !== claim.stageTimeMs) {
      return {
        reason: "claim_rule",
        rule: "chest_piece_time_mismatch",
        limits: { stageTimeMs: claimed.stageTimeMs },
      }
    }
    if ((claim.piece ?? 0) >= chest.length) {
      return {
        reason: "claim_over_limit",
        rule: "chest_piece_out_of_range",
        limits: { pieces: chest.length },
      }
    }
    return null
  }

  private async grant(
    tx: Database,
    run: RunRow,
    claim: RunClaimDto,
    now: Date,
    chest: ChestPiece[] | null
  ): Promise<RunClaimResponse> {
    let rolls: ItemRoll[] = []
    let gold = 0
    let diamonds = 0
    let materials: MaterialCounts = {}
    let source: ItemSource = "gear_drop"
    if (chest) {
      // One piece of the chest (feature 037, research R3); its position was checked above.
      const piece = chest[claim.piece ?? 0]
      source = "chest"
      switch (piece.kind) {
        case "gear":
          rolls = [piece.item]
          break
        case "material":
          materials = { [piece.material]: 1 }
          break
        case "gold":
          // The bonus comes after the roll, so the roll itself is unchanged (research R4).
          gold = applyGoldBonus(piece.amount, loadoutEffects(run).goldBonus)
          break
        case "diamonds":
          diamonds = piece.amount
          break
      }
    } else if (claim.kind === "scroll") {
      // A scroll claim grants exactly one scroll; its rank is the server's draw (research R9).
      const rng = createRng(deriveSeed(run.seed, `${claim.kind}:${claim.index}`)).next
      const rank = rollScrollRank(rng, stageNumberOf(run.stageId))
      materials = { [`scroll_${rank}`]: 1 }
    } else if (claim.kind === "stone" || claim.kind === "purity") {
      // A stone claim grants exactly one stone of its kind and needs no roll (research R6).
      materials = claim.kind === "stone" ? { enhancement_stone: 1 } : { purity_stone: 1 }
    } else {
      const rng = createRng(deriveSeed(run.seed, `${claim.kind}:${claim.index}`)).next
      rolls = [rollGearDrop(rng, stageNumberOf(run.stageId))]
    }

    const refs = { runId: run.id }
    const claimDetails = {
      kind: claim.kind,
      index: claim.index,
      // A chest piece names its piece (feature 037).
      ...(chest ? { piece: claim.piece ?? 0 } : {}),
      stageTimeMs: claim.stageTimeMs,
      // A scroll claim names the scroll it granted (contracts/player-api.md).
      ...(claim.kind === "scroll" ? { material: Object.keys(materials)[0] } : {}),
    }
    const granted: Item[] = []
    for (const roll of rolls) {
      const item = createItem({ id: toItemId(randomUUID()), ...roll })
      await tx.insert(items).values({
        id: item.id,
        accountId: run.accountId,
        baseId: item.baseId,
        slot: item.slot,
        rarity: item.rarity,
        level: item.level,
        investedDiamonds: item.investedDiamonds,
        baseStats: item.baseStats,
        weaponType: item.weaponType ?? null,
        dropOptions: item.dropOptions ? [...item.dropOptions] : [],
        equippedHeroId: null,
        createdAt: now,
        source,
      })
      await this.ledger.record(tx, [
        {
          accountId: run.accountId,
          reason: "run_loot",
          itemId: item.id,
          itemChange: "created",
          details: {
            ...claimDetails,
            baseId: item.baseId,
            rarity: item.rarity,
            level: item.level,
            ...(item.dropOptions ? { dropOptions: item.dropOptions } : {}),
          },
          ...refs,
        },
      ])
      granted.push(item)
    }
    if (gold !== 0 || diamonds !== 0 || Object.keys(materials).length > 0) {
      await this.ledger.record(tx, [
        {
          accountId: run.accountId,
          reason: "run_loot",
          goldDelta: gold,
          diamondsDelta: diamonds,
          materials,
          details: claimDetails,
          ...refs,
        },
      ])
    }

    await tx.insert(runClaims).values({
      runId: run.id,
      kind: claim.kind,
      claimKey: claim.index,
      piece: claim.piece ?? 0,
      stageTimeMs: claim.stageTimeMs,
      accountId: run.accountId,
      granted: {
        itemIds: granted.map((item) => item.id),
        gold,
        diamonds,
        materials,
      },
      createdAt: now,
    })
    await tx.update(runs).set({ lastActivityAt: now }).where(eq(runs.id, run.id))
    await this.playerState.bumpVersion(tx, run.accountId)
    return { items: granted, gold, diamonds, materials, repeat: false }
  }

  /**
   * Everything the run's claims granted, for the result of the run. Items dismantled since are
   * gone, so they are left out. Also returns the claims, for the checks at the end.
   */
  async lootOf(
    tx: Database,
    accountId: string,
    runId: string
  ): Promise<{
    loot: RunResultDto["loot"]
    claims: { kind: string; index: number; piece?: number; stageTimeMs: number }[]
  }> {
    const rows = await tx
      .select()
      .from(runClaims)
      .where(eq(runClaims.runId, runId))
      .orderBy(
        asc(runClaims.createdAt),
        asc(runClaims.kind),
        asc(runClaims.claimKey),
        asc(runClaims.piece)
      )
    const itemIds = rows.flatMap((row) => row.granted.itemIds)
    const owned =
      itemIds.length === 0
        ? []
        : await tx
            .select()
            .from(items)
            .where(and(eq(items.accountId, accountId), inArray(items.id, itemIds)))
    const byId = new Map(owned.map((row) => [row.id, itemRowToDto(row)]))
    return {
      loot: {
        items: itemIds.flatMap((id) => {
          const item = byId.get(id)
          return item ? [item] : []
        }),
        gold: rows.reduce((total, row) => total + row.granted.gold, 0),
        diamonds: rows.reduce((total, row) => total + row.granted.diamonds, 0),
        // Rows written before feature 012 have no `materials`; their balances were reset (R14).
        materials: rows.reduce<MaterialCounts>(
          (total, row) => addMaterials(total, row.granted.materials ?? {}),
          {}
        ),
      },
      claims: rows.map((row) => ({
        kind: row.kind,
        index: row.claimKey,
        // A chest's claims are its pieces (feature 037).
        ...(isChestKind(row.kind) ? { piece: row.piece } : {}),
        stageTimeMs: row.stageTimeMs,
      })),
    }
  }

  // A repeat answers with what the first copy granted. Items dismantled since are gone, so they
  // are left out; the client never adds a repeat's items again.
  private async storedGrant(
    tx: Database,
    stored: RunClaimGrant,
    accountId: string
  ): Promise<RunClaimResponse> {
    const rows =
      stored.itemIds.length === 0
        ? []
        : await tx
            .select()
            .from(items)
            .where(and(eq(items.accountId, accountId), inArray(items.id, stored.itemIds)))
            .orderBy(asc(items.createdAt), asc(items.id))
    const order = new Map(stored.itemIds.map((id, position) => [id, position]))
    const granted = rows
      .map(itemRowToDto)
      .sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0))
    return {
      items: granted,
      gold: stored.gold,
      diamonds: stored.diamonds,
      materials: stored.materials ?? {},
      repeat: true,
    }
  }
}
