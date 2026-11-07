// Passive skill tree rules (feature 014, research R7 and R8). Pure, so the server checks a rank-up
// exactly as the game does. A hero's tree is a map of node id -> rank; every rank costs 1 point,
// and a hero's points are derived: (level - 1) - spent ranks.
import type { StatBlock } from "@/types/character"
import type { PassiveSkillNode } from "@/types/skills"
import { addStatBlocks } from "@/types/character"
import { PASSIVE_SKILL_NODES, getPassiveNode } from "@/data/passiveSkills.config"

export type PassiveRanks = Readonly<Record<string, number>>

export type CanRankUpNodeResult =
  | { ok: true }
  | { ok: false; reason: "unknown" | "maxed" | "fork_locked" | "prerequisites" | "points" }

const rankOf = (ranks: PassiveRanks, nodeId: string): number => {
  const rank = ranks[nodeId]
  return typeof rank === "number" && Number.isFinite(rank) && rank > 0 ? rank : 0
}

/** Total ranks a hero has bought, which is also the points spent. */
export const spentPoints = (ranks: PassiveRanks): number => {
  let total = 0
  for (const nodeId of Object.keys(ranks)) total += rankOf(ranks, nodeId)
  return total
}

/** Unspent points of a hero: one per level above 1, minus the ranks bought. Never negative. */
export const availablePassivePoints = (level: number, ranks: PassiveRanks): number =>
  Math.max(0, level - 1 - spentPoints(ranks))

/**
 * True when the node, or any ancestor of it, has a sibling (same parent, another id) with a rank.
 * Siblings are exclusive forks: once one side has a rank, the other side is locked.
 */
export const isForkLocked = (ranks: PassiveRanks, nodeId: string): boolean => {
  let current = getPassiveNode(nodeId)
  while (current) {
    const parentId = current.parent
    if (parentId === null) return false
    const currentId = current.id
    const hasRankedSibling = PASSIVE_SKILL_NODES.some(
      (candidate) =>
        candidate.parent === parentId &&
        candidate.id !== currentId &&
        rankOf(ranks, candidate.id) > 0
    )
    if (hasRankedSibling) return true
    current = getPassiveNode(parentId)
  }
  return false
}

/**
 * Whether one more rank of a node can be bought right now. On refusal, `reason` is the first rule
 * that failed: unknown node, maxed, fork-locked, parent not at max rank, no points.
 */
export const canRankUpNode = (
  ranks: PassiveRanks,
  availablePoints: number,
  nodeId: string
): CanRankUpNodeResult => {
  const node = getPassiveNode(nodeId)
  if (!node) return { ok: false, reason: "unknown" }
  if (rankOf(ranks, nodeId) >= node.maxRank) return { ok: false, reason: "maxed" }
  if (isForkLocked(ranks, nodeId)) return { ok: false, reason: "fork_locked" }
  if (node.parent !== null) {
    const parent = getPassiveNode(node.parent)
    if (!parent || rankOf(ranks, node.parent) < parent.maxRank) {
      return { ok: false, reason: "prerequisites" }
    }
  }
  if (availablePoints < 1) return { ok: false, reason: "points" }
  return { ok: true }
}

/** The other children of the node's parent: the sides of its fork. Empty for the root. */
export const getForkSiblings = (nodeId: string): readonly PassiveSkillNode[] => {
  const node = getPassiveNode(nodeId)
  if (!node || node.parent === null) return []
  return PASSIVE_SKILL_NODES.filter(
    (candidate) => candidate.parent === node.parent && candidate.id !== nodeId
  )
}

const roundStat = (value: number): number => Math.round(value * 1e6) / 1e6

/** Sum of every node's per-rank effect times its rank. */
export const computePassiveBonus = (ranks: PassiveRanks): StatBlock => {
  const mods: StatBlock[] = []
  for (const node of PASSIVE_SKILL_NODES) {
    const rank = rankOf(ranks, node.id)
    if (rank === 0) continue
    const scaled: StatBlock = {}
    for (const key of Object.keys(node.effectPerRank) as Array<keyof StatBlock>) {
      scaled[key] = roundStat((node.effectPerRank[key] ?? 0) * Math.min(rank, node.maxRank))
    }
    mods.push(scaled)
  }
  return addStatBlocks(...mods)
}
