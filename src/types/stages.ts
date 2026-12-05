import type { StageId } from "@/types/ids"
import type { LookId } from "@/types/stageLooks"
import type { HealEntry } from "@/types/healing"

export type Difficulty = "normal" | "hard"

/**
 * Stage id → difficulty → best accepted stage time in ms; only positive times are stored, a
 * missing key = no best time (feature 035). The key is a plain string because `StageId` is
 * branded.
 */
export type BestStageTimes = Record<string, Partial<Record<Difficulty, number>>>

export interface StageConfig {
  id: StageId
  /** 1-based position, 1..50 (feature 013). */
  stageNumber: number
  name: string
  description: string
  /** Stage time in ms; 900,000 on every stage (feature 015, FR-002). */
  stageLengthMs: number
  /** The look the stage is drawn with (feature 020). */
  lookId: LookId
  /** Timed healing of the stage, ordered by atMs (feature 043). The default list on every stage today. */
  healSchedule: readonly HealEntry[]
}

/** The stage clock's phase (feature 015): time runs only while playing. */
export type StagePhase = "playing" | "bossFight"

/** Dev-only simulation speed multiplier (feature 015, FR-047a). */
export type DebugSpeed = 1 | 2 | 4

/** What the HUD timer shows (feature 015, FR-031). */
export type ClockDisplay = "playing" | "bossWarning" | "bossFight"

/** The stage clock (feature 015, data-model.md "Stage clock"). */
export interface StageClockState {
  /** 0..stage length. */
  stageTimeMs: number
  phase: StagePhase
  /** 0 before the first boss; 1..3 = the current (bossFight) or last passed boss. */
  bossIndex: number
  /** 0..3, real kills only; a dev jump does not raise it. */
  bossesKilled: number
}

/** One chip of the stage jump bar: a block of ten stages (feature 013, FR-018). */
export interface StageBlock {
  /** For example "11–20". */
  label: string
  firstStageId: StageId
  /** False when every stage of the block is locked (the chip is dimmed, still tappable). */
  hasUnlocked: boolean
}
