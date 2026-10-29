// What the server accepts of an end report (contracts/player-api.md "POST /runs/:runId/end",
// research R5; feature 015 contracts/api.md and research R7). Pure: it reads only the shared run
// limits, so a report the limits allow is passed through unchanged and anything else is cut back,
// with a violation for each rule it broke.
import type { ReviewFlagReason } from "../db/schema"
import { maxKillGold, maxStageTimeFor } from "@/data/runLimits"
import { BOSS_COUNT, bossesReachedBy, getStageById, stageNumberOf } from "@/data/stages.config"
import type { RunEndOutcome } from "@/types/api"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"

export interface EndReport {
  outcome: RunEndOutcome
  stageTimeMs: number
  bossesKilled: number
  killGold: number
}

/** A rule the report broke: written to `review_flags` by the caller. */
export interface EndViolation {
  reason: ReviewFlagReason
  rule: string
  limits?: Record<string, unknown>
}

export interface CappedEndReport extends EndReport {
  violations: EndViolation[]
}

export const capEndReport = (
  stageId: StageId,
  difficulty: Difficulty,
  report: EndReport,
  elapsedMs: number,
  goldBonus = 0
): CappedEndReport => {
  const stage = getStageById(stageId)
  if (!stage) throw new Error(`Unknown stage ${stageId}`)
  const stageNumber = stageNumberOf(stageId)
  const violations: EndViolation[] = []

  // The stage time can't be beyond the stage, nor more than the wall time since the start allows.
  let stageTimeMs = report.stageTimeMs
  if (stageTimeMs > stage.stageLengthMs) {
    stageTimeMs = stage.stageLengthMs
    violations.push({
      reason: "end_rule",
      rule: "stage_time_beyond_stage",
      limits: { stageLengthMs: stage.stageLengthMs },
    })
  }
  const allowedMs = Math.floor(maxStageTimeFor(elapsedMs))
  if (stageTimeMs > allowedMs) {
    stageTimeMs = allowedMs
    violations.push({
      reason: "duration",
      rule: "stage_time_not_reachable",
      limits: { elapsedMs, allowedMs },
    })
  }

  // The bosses killed can't be more than the boss times the stage time has reached.
  let bossesKilled = report.bossesKilled
  const bossesReached = bossesReachedBy(stageNumber, stageTimeMs)
  if (bossesKilled > bossesReached) {
    bossesKilled = bossesReached
    violations.push({
      reason: "end_rule",
      rule: "bosses_over_reached",
      limits: { bossesReached },
    })
  }

  // A victory is the whole stage with all its bosses. One that isn't becomes a death, so it gives
  // no victory unlock or XP bonus. A cause already flagged above is not flagged twice.
  let outcome = report.outcome
  if (outcome === "victory") {
    const beforeStageEnd = stageTimeMs < stage.stageLengthMs
    const withoutBosses = bossesKilled < BOSS_COUNT
    if (beforeStageEnd || withoutBosses) {
      outcome = "death"
      if (violations.length === 0) {
        violations.push(
          beforeStageEnd
            ? {
                reason: "end_rule",
                rule: "victory_before_stage_end",
                limits: { stageLengthMs: stage.stageLengthMs },
              }
            : { reason: "end_rule", rule: "victory_without_bosses", limits: { bosses: BOSS_COUNT } }
        )
      }
    }
  }

  // The gold limit follows the stage time that is granted and the loadout's more-gold bonus. A
  // fraction of gold doesn't exist.
  const goldLimit = Math.floor(maxKillGold(stageId, difficulty, stageTimeMs) * (1 + goldBonus))
  let killGold = report.killGold
  if (killGold > goldLimit) {
    killGold = goldLimit
    violations.push({
      reason: "end_over_limit",
      rule: "kill_gold_over_limit",
      limits: { goldLimit },
    })
  }

  return { outcome, stageTimeMs, bossesKilled, killGold, violations }
}
