import { randomUUID } from "node:crypto"
import { Inject, Injectable } from "@nestjs/common"
import { and, asc, count, eq, inArray } from "drizzle-orm"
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
import { rollChestLoot, rollGearDrop } from "@/data/loot.rules"
import type { ItemRoll } from "@/data/loot.rules"
import { createRng, deriveSeed } from "@/data/rng"
import {
  bossesInWave,
  isEliteClaimWave,
  maxEliteDrops,
  maxGearDrops,
  maxPurityDrops,
  maxStoneDrops,
  minMsToReachWave,
} from "@/data/runLimits"
import { getStageById, stageNumberOf } from "@/data/stages.config"
import type { RunClaimResponse, RunResultDto } from "@/types/api"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"

type RunRow = typeof runs.$inferSelect

const DAY_MS = 24 * 3_600_000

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
// checks that the run could have dropped it, and grants it once per (run, kind, index).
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
          eq(runClaims.claimKey, claim.index)
        )
      )
    if (existing) {
      return { refused: false, response: await this.storedGrant(tx, existing.granted, accountId) }
    }

    const refusal = this.findRefusal(run, claim, now) ?? (await this.findChestRefusal(tx, run, claim))
    if (refusal) {
      // A dev run is refused like any other, but never flagged for review (research R13).
      if (!run.dev) {
        await this.reviewFlags.record(tx, {
          accountId,
          runId,
          reason: refusal.reason,
          details: { claim, rule: refusal.rule, ...(refusal.limits ? { limits: refusal.limits } : {}) },
        })
      }
      return { refused: true }
    }

    return { refused: false, response: await this.grant(tx, run, claim, now) }
  }

  // An active run, or a run that ended less than 24 hours ago (loot collected offline and sent
  // later still counts, FR-015a). An abandoned run refuses every claim (FR-014).
  private acceptsClaims(run: RunRow, now: Date): boolean {
    if (run.status === "active") return true
    if (run.status === "abandoned" || run.endedAt === null) return false
    return now.getTime() - run.endedAt.getTime() < DAY_MS
  }

  // The rules and limits a claim has to pass. Dev runs skip the limits (research R13) but not the
  // rule that an ended run's loot comes from waves it reached.
  private findRefusal(run: RunRow, claim: RunClaimDto, now: Date): Refusal | null {
    if (run.status === "ended" && run.result !== null && claim.wave > run.result.survivedWaves) {
      return {
        reason: "claim_rule",
        rule: "wave_above_survived_waves",
        limits: { survivedWaves: run.result.survivedWaves },
      }
    }
    if (run.dev) return null

    const stage = getStageById(run.stageId)
    if (!stage) throw new Error(`Run ${run.id} has an unknown stage`)
    if (claim.wave > stage.waveCount) {
      return { reason: "claim_rule", rule: "wave_beyond_stage", limits: { waveCount: stage.waveCount } }
    }
    // The limits use server time since the start; for an ended run it stops at the end, so they
    // never loosen afterwards.
    const endOfTime = run.status === "ended" && run.endedAt ? run.endedAt : now
    const elapsedMs = endOfTime.getTime() - run.startedAt.getTime()
    const earliestMs = minMsToReachWave(stage.id, run.difficulty, claim.wave)
    if (elapsedMs < earliestMs) {
      return { reason: "claim_rule", rule: "wave_not_reachable", limits: { elapsedMs, earliestMs } }
    }

    switch (claim.kind) {
      case "gear": {
        const limit = maxGearDrops(stage.id, run.difficulty, claim.wave)
        return claim.index >= limit
          ? { reason: "claim_over_limit", rule: "gear_index_over_limit", limits: { limit } }
          : null
      }
      case "elite": {
        if (!isEliteClaimWave(claim.wave)) return { reason: "claim_rule", rule: "no_elite_in_wave" }
        const limit = maxEliteDrops(stage.id, run.difficulty, claim.wave)
        return claim.index >= limit
          ? { reason: "claim_over_limit", rule: "elite_index_over_limit", limits: { limit } }
          : null
      }
      case "stone": {
        const limit = maxStoneDrops(stage.id, run.difficulty, claim.wave)
        return claim.index >= limit
          ? { reason: "claim_over_limit", rule: "stone_index_over_limit", limits: { limit } }
          : null
      }
      case "purity": {
        const limit = maxPurityDrops(stage.id, run.difficulty, claim.wave)
        return claim.index >= limit
          ? { reason: "claim_over_limit", rule: "purity_index_over_limit", limits: { limit } }
          : null
      }
      case "chest":
        return bossesInWave(claim.wave, run.difficulty) === 0
          ? { reason: "claim_rule", rule: "no_boss_in_wave" }
          : null
    }
  }

  // At most as many chests per wave as the wave has bosses. Needs the claims already made.
  private async findChestRefusal(
    tx: Database,
    run: RunRow,
    claim: RunClaimDto
  ): Promise<Refusal | null> {
    if (run.dev || claim.kind !== "chest") return null
    const bosses = bossesInWave(claim.wave, run.difficulty)
    const [{ claimed }] = await tx
      .select({ claimed: count() })
      .from(runClaims)
      .where(
        and(
          eq(runClaims.runId, run.id),
          eq(runClaims.kind, "chest"),
          eq(runClaims.wave, claim.wave)
        )
      )
    return claimed >= bosses
      ? { reason: "claim_rule", rule: "chests_over_bosses", limits: { bosses, claimed } }
      : null
  }

  private async grant(
    tx: Database,
    run: RunRow,
    claim: RunClaimDto,
    now: Date
  ): Promise<RunClaimResponse> {
    const rng = createRng(deriveSeed(run.seed, `${claim.kind}:${claim.index}`)).next
    let rolls: ItemRoll[]
    let gold = 0
    let diamonds = 0
    let rareScrolls = 0
    let enhancementStones = 0
    let purityStones = 0
    let source: ItemSource = "gear_drop"
    if (claim.kind === "chest") {
      const chest = rollChestLoot(claim.wave, true, rng, stageNumberOf(run.stageId))
      rolls = chest.items
      // The bonus comes after the roll, so the roll itself is unchanged (research R4).
      gold = applyGoldBonus(chest.gold, loadoutEffects(run).goldBonus)
      diamonds = chest.diamonds
      rareScrolls = chest.rareScrolls
      enhancementStones = chest.enhancementStones
      purityStones = chest.purityStones
      source = "chest"
    } else if (claim.kind === "stone" || claim.kind === "purity") {
      // A stone claim grants exactly one stone of its kind and needs no roll (research R6).
      rolls = []
      if (claim.kind === "stone") enhancementStones = 1
      else purityStones = 1
    } else {
      rolls = [rollGearDrop(rng, claim.kind === "elite")]
    }

    const refs = { runId: run.id }
    const claimDetails = { kind: claim.kind, index: claim.index, wave: claim.wave }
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
          details: { ...claimDetails, baseId: item.baseId, rarity: item.rarity },
          ...refs,
        },
      ])
      granted.push(item)
    }
    if (
      gold !== 0 ||
      diamonds !== 0 ||
      rareScrolls !== 0 ||
      enhancementStones !== 0 ||
      purityStones !== 0
    ) {
      await this.ledger.record(tx, [
        {
          accountId: run.accountId,
          reason: "run_loot",
          goldDelta: gold,
          diamondsDelta: diamonds,
          rareScrollsDelta: rareScrolls,
          enhancementStonesDelta: enhancementStones,
          purityStonesDelta: purityStones,
          details: claimDetails,
          ...refs,
        },
      ])
    }

    await tx.insert(runClaims).values({
      runId: run.id,
      kind: claim.kind,
      claimKey: claim.index,
      wave: claim.wave,
      accountId: run.accountId,
      granted: {
        itemIds: granted.map((item) => item.id),
        gold,
        diamonds,
        rareScrolls,
        enhancementStones,
        purityStones,
      },
      createdAt: now,
    })
    await tx.update(runs).set({ lastActivityAt: now }).where(eq(runs.id, run.id))
    await this.playerState.bumpVersion(tx, run.accountId)
    return { items: granted, gold, diamonds, rareScrolls, enhancementStones, purityStones, repeat: false }
  }

  /**
   * Everything the run's claims granted, for the result of the run. Items dismantled since are
   * gone, so they are left out. Also returns the claims, for the checks at the end.
   */
  async lootOf(
    tx: Database,
    accountId: string,
    runId: string
  ): Promise<{ loot: RunResultDto["loot"]; claims: { kind: string; index: number; wave: number }[] }> {
    const rows = await tx
      .select()
      .from(runClaims)
      .where(eq(runClaims.runId, runId))
      .orderBy(asc(runClaims.createdAt), asc(runClaims.kind), asc(runClaims.claimKey))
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
        rareScrolls: rows.reduce((total, row) => total + (row.granted.rareScrolls ?? 0), 0),
        enhancementStones: rows.reduce(
          (total, row) => total + (row.granted.enhancementStones ?? 0),
          0
        ),
        purityStones: rows.reduce((total, row) => total + (row.granted.purityStones ?? 0), 0),
      },
      claims: rows.map((row) => ({ kind: row.kind, index: row.claimKey, wave: row.wave })),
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
      rareScrolls: stored.rareScrolls ?? 0,
      enhancementStones: stored.enhancementStones ?? 0,
      purityStones: stored.purityStones ?? 0,
      repeat: true,
    }
  }
}
