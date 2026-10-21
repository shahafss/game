// What the server accepts of an end report (contracts/player-api.md "POST /runs/:runId/end",
// research R5). Pure: it reads only the shared run limits, so a report the limits allow is passed
// through unchanged and anything else is cut back, with a violation for each rule it broke.
import type { ReviewFlagReason } from "../db/schema"
import { maxKillGold, minMsForVictory, minMsToReachWave } from "@/data/runLimits"
import { getStageById } from "@/data/stages.config"
import type { RunEndOutcome } from "@/types/api"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"

export interface EndReport {
  outcome: RunEndOutcome
  survivedWaves: number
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

/** The most waves the elapsed time allows, at most `fromWave`. */
const latestReachableWave = (
  stageId: StageId,
  difficulty: Difficulty,
  fromWave: number,
  elapsedMs: number
): number => {
  let wave = fromWave
  while (wave > 0 && minMsToReachWave(stageId, difficulty, wave) > elapsedMs) wave -= 1
  return wave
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
  const violations: EndViolation[] = []

  // The wave the player was on can't be beyond the stage, nor earlier reachable than the time allows.
  let survivedWaves = report.survivedWaves
  if (survivedWaves > stage.waveCount) {
    survivedWaves = stage.waveCount
    violations.push({
      reason: "end_rule",
      rule: "waves_beyond_stage",
      limits: { waveCount: stage.waveCount },
    })
  }
  if (elapsedMs < minMsToReachWave(stageId, difficulty, survivedWaves)) {
    const reachable = latestReachableWave(stageId, difficulty, survivedWaves, elapsedMs)
    violations.push({
      reason: "duration",
      rule: "waves_not_reachable",
      limits: { elapsedMs, reachableWaves: reachable },
    })
    survivedWaves = reachable
  }

  // A victory is the last wave of the stage, won no faster than its enemies can spawn. One that
  // isn't becomes a death, so it gives no victory unlock or XP bonus. A cause already flagged
  // above is not flagged twice.
  let outcome = report.outcome
  if (outcome === "victory") {
    const earliestMs = minMsForVictory(stageId, difficulty)
    const reportedLastWave = report.survivedWaves === stage.waveCount
    if (!reportedLastWave || elapsedMs < earliestMs) {
      outcome = "death"
      if (violations.length === 0) {
        violations.push(
          reportedLastWave
            ? { reason: "duration", rule: "victory_too_fast", limits: { elapsedMs, earliestMs } }
            : {
                reason: "end_rule",
                rule: "victory_before_last_wave",
                limits: { waveCount: stage.waveCount },
              }
        )
      }
    }
  }

  // The gold limit follows the waves that are granted and the loadout's more-gold bonus. A fraction of gold doesn't exist.
  const goldLimit = Math.floor(maxKillGold(stageId, difficulty, survivedWaves) * (1 + goldBonus))
  let killGold = report.killGold
  if (killGold > goldLimit) {
    killGold = goldLimit
    violations.push({ reason: "end_over_limit", rule: "kill_gold_over_limit", limits: { goldLimit } })
  }

  return { outcome, survivedWaves, killGold, violations }
}
