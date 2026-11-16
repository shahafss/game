// Best time per stage and difficulty (feature 035, contract C1, research R2). Pure and shared with
// the server: the server raises a time at run end, the lobby reads one per stage card.
import type { BestStageTimes, Difficulty } from "@/types/stages"

/** The stored best time of `stageId` at `difficulty` in ms, or 0 when there is none. */
export const bestStageTimeFor = (
  times: BestStageTimes,
  stageId: string,
  difficulty: Difficulty
): number => times[stageId]?.[difficulty] ?? 0

/**
 * If `stageTimeMs <= 0` or not above the stored time, returns `times` itself (same reference);
 * otherwise a new object where only `[stageId][difficulty]` is `stageTimeMs`, other stages and the
 * other difficulty kept. Never mutates `times`.
 */
export const withBestStageTime = (
  times: BestStageTimes,
  stageId: string,
  difficulty: Difficulty,
  stageTimeMs: number
): BestStageTimes => {
  if (stageTimeMs <= 0 || stageTimeMs <= bestStageTimeFor(times, stageId, difficulty)) return times
  return { ...times, [stageId]: { ...times[stageId], [difficulty]: stageTimeMs } }
}
