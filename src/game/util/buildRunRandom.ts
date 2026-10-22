import { createRunRandom } from "@/data/runRandom"
import type { RunRandom } from "@/data/runRandom"
import type { MidRunSnapshot } from "@/types/save"

/**
 * Builds the run's random streams from its seed. A resumed run restores the saved stream states,
 * so it continues the numbers the interrupted run would have drawn next (feature 007, R3).
 */
export const buildRunRandom = (
  seed: string,
  resumeSnapshot: Pick<MidRunSnapshot, "rngState"> | null | undefined
): RunRandom => {
  const runRandom = createRunRandom(seed)
  if (resumeSnapshot) runRandom.restore(resumeSnapshot.rngState)
  return runRandom
}
