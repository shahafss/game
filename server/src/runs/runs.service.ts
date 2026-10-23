import { randomBytes, randomUUID } from "node:crypto"
import { Inject, Injectable } from "@nestjs/common"
import { and, asc, eq } from "drizzle-orm"
import { apiError, apiErrorWithDetails } from "../common/api-error"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DEV_TOOLS_FLAG } from "../common/dev-tools-flag"
import type { DevToolsFlag } from "../common/dev-tools-flag"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { items, playerStates, runs } from "../db/schema"
import { LedgerService } from "../player-core/ledger.service"
import { PlayerStateService, itemRowToDto } from "../player-core/player-state.service"
import type { PlayerStateRow } from "../player-core/player-state.service"
import { IdempotencyService } from "../player/idempotency.service"
import { ClaimsService } from "./claims.service"
import type { AbandonRunRequestDto, EndRunRequestDto, StartRunRequestDto } from "./dto/run.dto"
import { capEndReport } from "./end-caps"
import type { CappedEndReport } from "./end-caps"
import { loadoutEffects } from "./loadout-effects"
import { ReviewFlagsService } from "./review-flags.service"
import { RunExpiryService } from "./run-expiry.service"
import { computeCharacterStats } from "@/data/characterStats.rules"
import {
  getHeroConfig,
  heroLevelBonusFromXp,
  heroLevelFromXp,
  heroXpForRun,
} from "@/data/heroes.config"
import { computeItemOptionTotals, computeRunEffects } from "@/data/itemOptions.rules"
import {
  highestUnlockedStageNumber,
  materialFactor as computeMaterialFactor,
} from "@/data/materialDrops.rules"
import { computePassivePointsReward } from "@/data/rewards.rules"
import { STAGES, getStageById, stageNumberOf } from "@/data/stages.config"
import { evaluateUnlocks, markStageCompleted } from "@/data/stages.rules"
import type {
  AbandonRunResponse,
  EndRunResponse,
  ResumeRunResponse,
  RunNotResumableReason,
  RunResultDto,
  StartRunResponse,
} from "@/types/api"
import type { HeroLoadout } from "@/types/events"
import { toItemId } from "@/types/ids"
import type { ItemId, StageId } from "@/types/ids"
import type { EquipSlot } from "@/types/item"

const SEED_BYTES = 16

export { loadoutEffects }

/** The below-frontier factor of a run on `stageId` for a player with these stages unlocked. */
const materialFactorFor = (stageId: string, unlockedStages: readonly string[]): number =>
  computeMaterialFactor(stageNumberOf(stageId), highestUnlockedStageNumber(unlockedStages))

/** What an end stores for its `requestId`: the run too, so another run's end can't reuse it. */
interface StoredEnd {
  runId: string
  result: RunResultDto
}

/** What a start stores for its `requestId`: the run, not the state (a repeat gets the current one). */
type StartedRun = Pick<StartRunResponse, "runId" | "seed" | "loadout" | "materialFactor">

// The lifecycle of a run outside loot claims and the end report: start, ping, resume and abandon
// (contracts/player-api.md, research R6). Writes that change the player state run in one
// transaction under the account's `player_states` row lock and increase its version by 1.
@Injectable()
export class RunsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(DEV_TOOLS_FLAG) private readonly devTools: DevToolsFlag,
    @Inject(PlayerStateService) private readonly playerState: PlayerStateService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(RunExpiryService) private readonly expiry: RunExpiryService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(ClaimsService) private readonly claims: ClaimsService,
    @Inject(ReviewFlagsService) private readonly reviewFlags: ReviewFlagsService
  ) {}

  /** Starts the account's run with its selected hero and current equipment. */
  async start(
    accountId: string,
    deviceKey: string,
    body: StartRunRequestDto
  ): Promise<StartRunResponse> {
    // Dev runs skip the plausibility limits, so only a server with the dev tools on takes them.
    if (body.dev === true && !this.devTools) {
      return apiError(400, "VALIDATION_FAILED", "The request is not valid.", {
        dev: "is not accepted by this server",
      })
    }
    // A stale run must not block the new one.
    await this.expiry.expireStale(accountId)

    return this.db.transaction(async (tx) => {
      const state = await this.playerState.lock(tx, accountId)
      const started = await this.idempotency.run<StartedRun>(
        tx,
        accountId,
        body.requestId,
        "run_start",
        () => this.begin(tx, state, deviceKey, body)
      )
      return { ...started, state: await this.playerState.toDto(accountId, deviceKey, tx) }
    })
  }

  /** Keeps a run alive. `RUN_OTHER_DEVICE` for another install, `RUN_NOT_ACTIVE` when it is over. */
  async ping(accountId: string, deviceKey: string, runId: string): Promise<void> {
    await this.expiry.expireStale(accountId)
    // One conditional update: a run that ended or was abandoned meanwhile matches no row.
    const touched = await this.db
      .update(runs)
      .set({ lastActivityAt: this.clock() })
      .where(
        and(
          eq(runs.id, runId),
          eq(runs.accountId, accountId),
          eq(runs.status, "active"),
          eq(runs.deviceKey, deviceKey)
        )
      )
      .returning({ id: runs.id })
    if (touched.length > 0) return

    const [run] = await this.db
      .select({ deviceKey: runs.deviceKey })
      .from(runs)
      .where(and(eq(runs.id, runId), eq(runs.accountId, accountId)))
    if (run && run.deviceKey !== deviceKey) {
      return apiError(409, "RUN_OTHER_DEVICE", "The run belongs to another device.")
    }
    return apiError(409, "RUN_NOT_ACTIVE", "The run is not active.")
  }

  /** Confirms that this install may continue the run locally, and keeps it alive. */
  async resume(accountId: string, deviceKey: string, runId: string): Promise<ResumeRunResponse> {
    await this.expiry.expireStale(accountId)
    // One conditional write: a run abandoned or ended since is not touched, so resume can't
    // answer 200 for it. The reason is looked up afterwards, only to explain a refusal.
    const resumed = await this.db
      .update(runs)
      .set({ lastActivityAt: this.clock() })
      .where(
        and(
          eq(runs.id, runId),
          eq(runs.accountId, accountId),
          eq(runs.status, "active"),
          eq(runs.deviceKey, deviceKey)
        )
      )
      .returning({ runId: runs.id, seed: runs.seed, materialFactor: runs.materialFactor })
    if (resumed.length > 0) return resumed[0]

    const [run] = await this.db
      .select({ status: runs.status, endReason: runs.endReason })
      .from(runs)
      .where(and(eq(runs.id, runId), eq(runs.accountId, accountId)))
    // Another account's run looks like a run that is gone.
    if (!run) return this.notResumable("abandoned")
    if (run.status === "ended") return this.notResumable("ended")
    if (run.status === "abandoned") {
      return this.notResumable(run.endReason === "expired" ? "expired" : "abandoned")
    }
    return this.notResumable("other_device")
  }

  /**
   * Abandons the account's active run from any device. What was claimed stays; no end rewards.
   * A repeat answers with the current state.
   */
  async abandon(
    accountId: string,
    runId: string,
    body: AbandonRunRequestDto,
    deviceKey: string | undefined
  ): Promise<AbandonRunResponse> {
    await this.expiry.expireStale(accountId)

    return this.db.transaction(async (tx) => {
      await this.playerState.lock(tx, accountId)
      const stored = await this.idempotency.run<{ runId: string }>(
        tx,
        accountId,
        body.requestId,
        "run_abandon",
        async () => {
          const now = this.clock()
          const abandoned = await tx
            .update(runs)
            .set({ status: "abandoned", endReason: "abandoned", endedAt: now })
            .where(
              and(eq(runs.id, runId), eq(runs.accountId, accountId), eq(runs.status, "active"))
            )
            .returning({ id: runs.id })
          if (abandoned.length === 0) {
            return apiError(409, "RUN_NOT_ACTIVE", "The run is not active.")
          }
          await this.playerState.bumpVersion(tx, accountId)
          return { runId }
        }
      )
      this.requireSameRun(stored.runId, runId)
      return { state: await this.playerState.toDto(accountId, deviceKey, tx) }
    })
  }

  /**
   * Ends the account's active run and grants its rewards by today's rules (`applyRunOutcome`,
   * `applySurrender`), within what the stage, difficulty and server time allow. A repeat of the
   * same `requestId` answers with the stored result and the current state.
   */
  async end(
    accountId: string,
    deviceKey: string,
    runId: string,
    body: EndRunRequestDto
  ): Promise<EndRunResponse> {
    await this.expiry.expireStale(accountId)

    return this.db.transaction(async (tx) => {
      const state = await this.playerState.lock(tx, accountId)
      const stored = await this.idempotency.run<StoredEnd>(
        tx,
        accountId,
        body.requestId,
        "run_end",
        async () => ({ runId, result: await this.finish(tx, state, deviceKey, runId, body) })
      )
      this.requireSameRun(stored.runId, runId)
      return {
        result: stored.result,
        state: await this.playerState.toDto(accountId, deviceKey, tx),
      }
    })
  }

  // ── End ──────────────────────────────────────────────────────────────────────────────────────

  private async finish(
    tx: Database,
    state: PlayerStateRow,
    deviceKey: string,
    runId: string,
    body: EndRunRequestDto
  ): Promise<RunResultDto> {
    const { accountId } = state
    const [run] = await tx
      .select()
      .from(runs)
      .where(and(eq(runs.id, runId), eq(runs.accountId, accountId)))
    if (!run) return apiError(409, "RUN_NOT_ACTIVE", "The run is not active.")
    if (run.deviceKey !== deviceKey) {
      return apiError(409, "RUN_OTHER_DEVICE", "The run belongs to another device.")
    }
    if (run.status !== "active") {
      // The run's own end_reason tells the client why it is over (research R17).
      return run.endReason
        ? apiErrorWithDetails(409, "RUN_NOT_ACTIVE", "The run is not active.", {
            reason: run.endReason,
          })
        : apiError(409, "RUN_NOT_ACTIVE", "The run is not active.")
    }

    const now = this.clock()
    const reported = {
      outcome: body.outcome,
      survivedWaves: body.survivedWaves,
      killGold: body.killGold,
    }
    // Dev runs skip the duration, victory-wave and gold limits (research R13), but a report is
    // still cut to the stage's wave count. That counts as cut back (`capped`), as for any run; a
    // dev run never writes a review flag.
    let accepted: CappedEndReport
    let capped: boolean
    if (run.dev) {
      const waveCount = getStageById(run.stageId)?.waveCount ?? reported.survivedWaves
      const survivedWaves = Math.min(reported.survivedWaves, waveCount)
      accepted = { ...reported, survivedWaves, violations: [] }
      capped = survivedWaves !== reported.survivedWaves
    } else {
      accepted = capEndReport(
        run.stageId,
        run.difficulty,
        reported,
        now.getTime() - run.startedAt.getTime(),
        loadoutEffects(run).goldBonus
      )
      capped = accepted.violations.length > 0
    }
    const { outcome, survivedWaves, killGold } = accepted
    for (const violation of accepted.violations) {
      await this.reviewFlags.record(tx, {
        accountId,
        runId,
        reason: violation.reason,
        details: {
          rule: violation.rule,
          reported,
          granted: { outcome, survivedWaves, killGold },
          ...(violation.limits ? { limits: violation.limits } : {}),
        },
      })
    }

    // Rewards. A surrender is only kill gold and the XP of the waves; the other two outcomes
    // also record the highest wave, give passive points and unlock stages.
    const heroId = run.heroId
    const isVictory = outcome === "victory"
    const isSurrender = outcome === "surrender"
    const heroXp = heroXpForRun(survivedWaves, isVictory)
    const xpBefore = state.heroProgression[heroId]?.xp ?? 0
    const xpAfter = xpBefore + heroXp
    const highestWave = isSurrender ? state.highestWave : Math.max(state.highestWave, survivedWaves)
    const passivePointsEarned = isSurrender
      ? 0
      : computePassivePointsReward(survivedWaves, run.difficulty)

    // The next stage on victory first, then the condition-based unlocks on top (as the game did).
    const newlyUnlockedStageIds: StageId[] = []
    let unlockedStages = state.unlockedStages
    if (!isSurrender) {
      if (isVictory) {
        const nextStageId = markStageCompleted(unlockedStages, run.stageId)
        if (nextStageId) {
          newlyUnlockedStageIds.push(nextStageId)
          unlockedStages = [...unlockedStages, nextStageId]
        }
      }
      const byCondition = evaluateUnlocks(unlockedStages, highestWave)
      newlyUnlockedStageIds.push(...byCondition)
      unlockedStages = [...unlockedStages, ...byCondition]
    }
    // The lobby lands on the newly unlocked stage that comes last in stage order.
    const newestStage = STAGES.filter((stage) => newlyUnlockedStageIds.includes(stage.id)).at(-1)

    if (killGold !== 0 || passivePointsEarned !== 0) {
      await this.ledger.record(tx, [
        {
          accountId,
          reason: isSurrender ? "run_surrender" : "run_end",
          goldDelta: killGold,
          passivePointsDelta: passivePointsEarned,
          runId,
          requestId: body.requestId,
          details: { outcome, survivedWaves, capped },
        },
      ])
    }
    await tx
      .update(playerStates)
      .set({
        highestWave,
        unlockedStages,
        ...(newestStage ? { selectedStageId: newestStage.id } : {}),
        ...(heroXp > 0
          ? { heroProgression: { ...state.heroProgression, [heroId]: { xp: xpAfter } } }
          : {}),
      })
      .where(eq(playerStates.accountId, accountId))

    const { loot, claims } = await this.claims.lootOf(tx, accountId, runId)
    // Loot collected at a wave the (capped) report says the player never reached: flagged, and
    // nothing is taken back.
    const claimsAboveReport = claims.filter((claim) => claim.wave > survivedWaves)
    if (!run.dev && claimsAboveReport.length > 0) {
      await this.reviewFlags.record(tx, {
        accountId,
        runId,
        reason: "end_rule",
        details: { rule: "claims_above_survived_waves", survivedWaves, claims: claimsAboveReport },
      })
    }

    const result: RunResultDto = {
      outcome,
      survivedWaves,
      heroXp,
      killGold,
      passivePointsEarned,
      levelBefore: heroLevelFromXp(xpBefore),
      levelAfter: heroLevelFromXp(xpAfter),
      newlyUnlockedStageIds,
      loot,
      capped,
    }
    await tx
      .update(runs)
      .set({
        status: "ended",
        endReason: outcome,
        endedAt: now,
        lastActivityAt: now,
        result,
      })
      .where(eq(runs.id, runId))
    await this.playerState.bumpVersion(tx, accountId)
    return result
  }

  // ── Start ────────────────────────────────────────────────────────────────────────────────────

  private async begin(
    tx: Database,
    state: PlayerStateRow,
    deviceKey: string,
    body: StartRunRequestDto
  ): Promise<StartedRun> {
    const { accountId } = state
    const stage = getStageById(body.stageId)
    if (!stage) return apiError(400, "INVALID_ACTION", "Unknown stage.")
    if (!state.unlockedStages.includes(stage.id)) {
      return apiError(409, "STAGE_LOCKED", "The stage is locked.")
    }

    const [active] = await tx
      .select({ id: runs.id, deviceKey: runs.deviceKey })
      .from(runs)
      .where(and(eq(runs.accountId, accountId), eq(runs.status, "active")))
    if (active) {
      return apiErrorWithDetails(409, "RUN_ACTIVE", "The account already has an active run.", {
        runId: active.id,
        sameDevice: active.deviceKey === deviceKey,
      })
    }

    const loadout = await this.snapshotLoadout(tx, state)
    const runId = randomUUID()
    const seed = randomBytes(SEED_BYTES).toString("hex")
    const now = this.clock()
    // Decided now from the locked row and stored: unlocking a stage mid-run changes nothing
    // (feature 012, research R17).
    const materialFactor = materialFactorFor(stage.id, state.unlockedStages)
    await tx.insert(runs).values({
      id: runId,
      accountId,
      status: "active",
      heroId: state.selectedHeroId,
      loadout,
      stageId: stage.id,
      difficulty: body.difficulty,
      seed,
      deviceKey,
      dev: body.dev === true,
      materialFactor,
      startedAt: now,
      lastActivityAt: now,
    })
    // The lobby shows the run's stage and difficulty from now on.
    await tx
      .update(playerStates)
      .set({ selectedStageId: stage.id, selectedDifficulty: body.difficulty })
      .where(eq(playerStates.accountId, accountId))
    await this.playerState.bumpVersion(tx, accountId)
    return { runId, seed, loadout, materialFactor }
  }

  // The hero's equipped items and the stats they give, as of now. Never changes afterwards.
  private async snapshotLoadout(tx: Database, state: PlayerStateRow): Promise<HeroLoadout> {
    const heroId = state.selectedHeroId
    const rows = await tx
      .select()
      .from(items)
      .where(and(eq(items.accountId, state.accountId), eq(items.equippedHeroId, heroId)))
      .orderBy(asc(items.createdAt), asc(items.id))
    const inventory = rows.map(itemRowToDto)
    const equipped: Partial<Record<EquipSlot, ItemId>> = {}
    for (const row of rows) equipped[row.slot] = toItemId(row.id)

    const stats = computeCharacterStats({
      heroId,
      inventory,
      equipped,
      skillTree: state.skillTree[heroId] ?? {},
      heroBaseStats: getHeroConfig(heroId)?.baseStats,
      heroLevelBonus: heroLevelBonusFromXp(heroId, state.heroProgression[heroId]?.xp ?? 0),
    })
    const effects = computeRunEffects(computeItemOptionTotals(inventory, equipped))
    return { heroId, stats, inventory, equipped, effects }
  }

  // A request id belongs to one run. A stored result for another run means the client reused it.
  private requireSameRun(storedRunId: string, runId: string): void {
    if (storedRunId.toLowerCase() !== runId.toLowerCase()) {
      apiError(400, "VALIDATION_FAILED", "This request id was used for another run.")
    }
  }

  private notResumable(reason: RunNotResumableReason): never {
    return apiErrorWithDetails(409, "RUN_NOT_RESUMABLE", "The run cannot be resumed.", { reason })
  }
}
