import type { StageId } from "@/types/ids"

export type Difficulty = "normal" | "hard"

export interface StageConfig {
  id: StageId
  /** 1-based position, 1..50 (feature 013). */
  stageNumber: number
  name: string
  description: string
  waveCount: number
  background: string
}

/** One chip of the stage jump bar: a block of ten stages (feature 013, FR-018). */
export interface StageBlock {
  /** For example "11–20". */
  label: string
  firstStageId: StageId
  /** False when every stage of the block is locked (the chip is dimmed, still tappable). */
  hasUnlocked: boolean
}
