// Passive skill tree rule (feature 007, research R2). Pure, so the server checks an unlock exactly
// as the game does.
import { getPassiveNode } from "@/data/passiveSkills.config"

export type CanUnlockNodeResult =
  | { ok: true; cost: number }
  | { ok: false; reason: "unknown" | "unlocked" | "prerequisites" | "points" }

/**
 * Whether a node can be unlocked in `tree` (the hero's node id -> unlocked map) right now:
 *   1. The node exists and is not already unlocked.
 *   2. All its prerequisites are unlocked.
 *   3. The player has enough passive points.
 * On refusal, `reason` is the first rule that failed, in that order.
 */
export const canUnlockNode = (
  tree: Readonly<Record<string, boolean>>,
  passivePoints: number,
  nodeId: string
): CanUnlockNodeResult => {
  const node = getPassiveNode(nodeId)
  if (!node) return { ok: false, reason: "unknown" }
  if (tree[nodeId]) return { ok: false, reason: "unlocked" }
  if (!node.prerequisites.every((prerequisiteId) => tree[prerequisiteId])) {
    return { ok: false, reason: "prerequisites" }
  }
  if (passivePoints < node.cost) return { ok: false, reason: "points" }
  return { ok: true, cost: node.cost }
}
