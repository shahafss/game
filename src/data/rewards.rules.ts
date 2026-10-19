// Run-end reward rules (feature 007, research R2). Pure, so the server grants exactly what the
// game used to grant itself.
import type { Difficulty } from "@/types/stages"

export { heroXpForRun } from "@/data/heroes.config"

/**
 * Passive points awarded at the end of a run, scaled by waves survived
 * and a hard-mode bonus. Min: 1 point for any completion.
 */
export const computePassivePointsReward = (
  survivedWaves: number,
  difficulty: Difficulty
): number => {
  let points = survivedWaves >= 1 ? 1 : 0
  if (survivedWaves >= 5) points += 1
  if (survivedWaves >= 10) points += 1
  if (survivedWaves >= 20) points += 1
  if (difficulty === "hard") points += 1
  return points
}
