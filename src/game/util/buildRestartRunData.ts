import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { EquippedWeaponInfo } from "@/types/events"

/** Inputs read from the running scene when the player asks to restart. */
export interface RestartRunInput {
  stageId: StageId | null
  difficulty: Difficulty
  waveCount: number | undefined
  /** The run's current weapon (already the resumed weapon on resumed runs). */
  weapon: EquippedWeaponInfo | null
}

/** Payload for restarting the scene; never carries a resume snapshot (restarts begin at wave 1). */
export interface RestartRunData {
  stageId: StageId
  difficulty: Difficulty
  waveCount: number
  equippedWeapon?: EquippedWeaponInfo
}

/**
 * Builds the scene payload for `cmd:restart-run`. Returns null when the scene has no stage or
 * wave count, in which case the restart request is ignored. The run's weapon is passed through
 * unchanged (a bare-handed `weaponType: "none"` weapon included) so the restarted run fights
 * with the same weapon; the key is omitted only when the run had no weapon payload at all.
 */
export const buildRestartRunData = (input: RestartRunInput): RestartRunData | null => {
  if (!input.stageId || input.waveCount === undefined) return null
  const restartData: RestartRunData = {
    stageId: input.stageId,
    difficulty: input.difficulty,
    waveCount: input.waveCount,
  }
  if (input.weapon !== null) restartData.equippedWeapon = input.weapon
  return restartData
}
