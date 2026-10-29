import { BOSS_COUNT, bossTimesMs, stageLengthMs } from "@/data/stages.config"
import type { ClockDisplay, DebugSpeed, StageClockState } from "@/types/stages"

// Feature 015 T003 (research R1; FR-003, FR-010, FR-031, FR-047): the stage clock as a small pure
// state machine. Stage time grows only while playing and stops exactly on a boss time. Pure, so
// the game, the run snapshot and the server tests share the boss minutes.

/** The boss warning shows for the last 10 seconds before a boss time. */
export const BOSS_WARNING_MS = 10_000

const MS_PER_SECOND = 1_000
const SECONDS_PER_MINUTE = 60

export const createClock = (initial: Partial<StageClockState> = {}): StageClockState => ({
  stageTimeMs: 0,
  phase: "playing",
  bossIndex: 0,
  bossesKilled: 0,
  ...initial,
})

/** The time of the next boss that has not started, or null when all three have. */
const nextBossTime = (state: StageClockState, stageNumber: number): number | null => {
  const times = bossTimesMs(stageNumber)
  return state.bossIndex < times.length ? times[state.bossIndex] : null
}

/**
 * Advances stage time while playing. When it would reach the next boss time it stops exactly
 * there, enters the boss fight and returns "bossStart". Mutates `state` (no allocation).
 */
export const advanceClock = (
  state: StageClockState,
  deltaMs: number,
  stageNumber: number
): "none" | "bossStart" => {
  if (state.phase !== "playing") return "none"
  const bossTime = nextBossTime(state, stageNumber)
  const nextTime = Math.min(state.stageTimeMs + deltaMs, stageLengthMs(stageNumber))
  if (bossTime !== null && nextTime >= bossTime) {
    state.stageTimeMs = bossTime
    state.phase = "bossFight"
    state.bossIndex += 1
    return "bossStart"
  }
  state.stageTimeMs = nextTime
  return "none"
}

/** Counts the kill and resumes play, or reports victory after the last boss. Mutates `state`. */
export const onBossKilled = (state: StageClockState): "resume" | "victory" => {
  if (state.phase !== "bossFight") return "resume"
  // A second call after the last boss (a victory) does nothing.
  if (state.bossesKilled >= BOSS_COUNT) return "victory"
  state.bossesKilled += 1
  if (state.bossIndex >= BOSS_COUNT) return "victory"
  state.phase = "playing"
  return "resume"
}

export const clockDisplay = (state: StageClockState, stageNumber: number): ClockDisplay => {
  if (state.phase === "bossFight") return "bossFight"
  const bossTime = nextBossTime(state, stageNumber)
  return bossTime !== null && state.stageTimeMs >= bossTime - BOSS_WARNING_MS
    ? "bossWarning"
    : "playing"
}

/**
 * Dev only (FR-047): sets the stage time and passes the bosses whose time is before it.
 * `bossesKilled` does not change, so a jump never counts as a kill.
 */
export const jumpTo = (state: StageClockState, stageTimeMs: number, stageNumber: number): void => {
  state.stageTimeMs = stageTimeMs
  state.phase = "playing"
  state.bossIndex = bossTimesMs(stageNumber).filter((bossTime) => bossTime < stageTimeMs).length
}

/** Dev panel speeds (FR-047a), in the order the speed button cycles through. */
export const DEBUG_SPEEDS: readonly DebugSpeed[] = [1, 2, 4]

/** Dev panel "+1:00" step. */
const MINUTE_MS = 60_000

/**
 * Dev panel "Next boss": the start of the warning (`BOSS_WARNING_MS` before) of the first boss
 * whose time is after `stageTimeMs`. Null when already inside that warning or after the last boss.
 */
export const nextBossJumpTarget = (stageNumber: number, stageTimeMs: number): number | null => {
  const nextBossTimeMs = bossTimesMs(stageNumber).find((bossTime) => bossTime > stageTimeMs)
  if (nextBossTimeMs === undefined) return null
  const target = nextBossTimeMs - BOSS_WARNING_MS
  return target > stageTimeMs ? target : null
}

/** Dev panel "+1:00": one minute on, at most the last millisecond of the stage; null when already there. */
export const minuteJumpTarget = (stageNumber: number, stageTimeMs: number): number | null => {
  const lastMs = stageLengthMs(stageNumber) - 1
  const target = Math.min(stageTimeMs + MINUTE_MS, lastMs)
  return target > stageTimeMs ? target : null
}

/** "mm:ss" of a stage time. */
export const formatStageTime = (stageTimeMs: number): string => {
  const totalSeconds = Math.floor(stageTimeMs / MS_PER_SECOND)
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE)
  const seconds = totalSeconds % SECONDS_PER_MINUTE
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}
