import { computed } from "vue"
import { PASSIVE_SKILL_NODES, getPassiveNode } from "@/data/passiveSkills.config"
import { canRankUpNode, getForkSiblings } from "@/data/passiveSkills.rules"
import { useGameState } from "@/composables/useGameState"
import { refuseWhileRunElsewhere, usePlayerActions } from "@/composables/usePlayerActions"
import type { PassiveSkillNode } from "@/types/skills"

/**
 * What the tree shows for a node (feature 014):
 *   maxed      - at max rank
 *   forkLocked - the hero chose the other side of a fork above this node
 *   waiting    - the parent is not at max rank yet
 *   noPoints   - open, but the hero has no unspent point
 *   available  - open and affordable: one more rank can be bought
 */
export type PassiveNodeState = "maxed" | "available" | "waiting" | "forkLocked" | "noPoints"

export interface PassiveNodeView {
  node: PassiveSkillNode
  rank: number
  maxRank: number
  state: PassiveNodeState
}

/** What choosing a fork side gives up, for the confirmation ("Choosing X locks Y"). */
export interface ForkChoice {
  chosenBranch: string
  lockedBranches: string[]
}

/**
 * usePassiveSkillTree — reactive façade over the passive skill tree of the shown hero.
 *
 * Ranking up is a server action (usePlayerActions); the tree shown is the server's state. Skill
 * trees and points are per hero: reads follow the shown hero, the action targets the selected hero
 * (the same one unless the lobby is view-only).
 */
export const usePassiveSkillTree = () => {
  const game = useGameState()
  const actions = usePlayerActions()

  const currentHeroTree = computed<Record<string, number>>(
    () => game.state.skillTree[game.shownHeroId.value] ?? {}
  )

  /** The shown hero's unspent passive points (derived by the server). */
  const passivePoints = computed(() => game.heroProgressOf(game.shownHeroId.value).passivePoints)

  const rankOf = (id: string): number => currentHeroTree.value[id] ?? 0

  const checkOf = (id: string) => canRankUpNode(currentHeroTree.value, passivePoints.value, id)

  /** Whether one more rank of a node can be bought right now (see `canRankUpNode`). */
  const canRankUp = (id: string): boolean => checkOf(id).ok

  const stateOf = (id: string): PassiveNodeState => {
    const check = checkOf(id)
    if (check.ok) return "available"
    switch (check.reason) {
      case "maxed":
        return "maxed"
      case "fork_locked":
        return "forkLocked"
      case "prerequisites":
        return "waiting"
      case "points":
        return "noPoints"
      case "unknown":
        return "waiting"
    }
  }

  /** Every node with its rank and state for the shown hero. */
  const nodeViews = computed<readonly PassiveNodeView[]>(() =>
    PASSIVE_SKILL_NODES.map((node) => ({
      node,
      rank: rankOf(node.id),
      maxRank: node.maxRank,
      state: stateOf(node.id),
    }))
  )

  /**
   * For a fork-locked node: the branch the hero chose instead ("Locked: you chose Might"). It is
   * the first ranked sibling met on the way up from the node. Null when the node is not locked.
   */
  const lockedByBranch = (id: string): string | null => {
    let current = getPassiveNode(id)
    while (current && current.parent !== null) {
      const chosen = getForkSiblings(current.id).find((sibling) => rankOf(sibling.id) > 0)
      if (chosen) return chosen.branch
      current = getPassiveNode(current.parent)
    }
    return null
  }

  /**
   * The choice a first rank of this node makes: null unless the node has no rank yet and sits on
   * a fork (its parent has other children), which every first rank there locks for good.
   */
  const forkChoiceFor = (id: string): ForkChoice | null => {
    const node = getPassiveNode(id)
    if (!node || rankOf(id) > 0) return null
    const siblings = getForkSiblings(id)
    if (siblings.length === 0) return null
    return { chosenBranch: node.branch, lockedBranches: siblings.map((sibling) => sibling.branch) }
  }

  /**
   * Asks the server for one more rank of a node for the selected hero and waits for the answer.
   * Returns true on success, false if the conditions are not met or the server refuses (safe to
   * call from the UI without pre-checks; a node known to be locked sends nothing).
   */
  const rankUpNode = async (id: string): Promise<boolean> => {
    // The view-only check comes first, before the tree's own check (R17).
    if (refuseWhileRunElsewhere("skills")) return false
    if (!canRankUp(id)) return false
    const outcome = await actions.rankUpSkillNode(id)
    return outcome.ok
  }

  return {
    nodes: PASSIVE_SKILL_NODES,
    nodeViews,
    passivePoints,
    rankOf,
    stateOf,
    canRankUp,
    lockedByBranch,
    forkChoiceFor,
    rankUpNode,
  }
}

export type UsePassiveSkillTreeApi = ReturnType<typeof usePassiveSkillTree>
