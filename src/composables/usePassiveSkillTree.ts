import { computed } from "vue"
import { PASSIVE_SKILL_NODES } from "@/data/passiveSkills.config"
import { canUnlockNode } from "@/data/passiveSkills.rules"
import { useGameState } from "@/composables/useGameState"
import { refuseWhileRunElsewhere, usePlayerActions } from "@/composables/usePlayerActions"
import type { PassiveSkillNode } from "@/types/skills"

/**
 * usePassiveSkillTree — reactive façade over the permanent passive skill tree.
 *
 * Unlocking is a server action (usePlayerActions); the tree shown is the server's state.
 * Skill trees are isolated per hero — operations always target the currently
 * selected hero's tree.
 */
export const usePassiveSkillTree = () => {
  const game = useGameState()
  const actions = usePlayerActions()

  const currentHeroTree = computed(
    () => (game.state.skillTree[game.shownHeroId.value] ?? {}) as Record<string, boolean>
  )

  /** Whether a specific node is already unlocked for the current hero. */
  const isUnlocked = (id: string): boolean => Boolean(currentHeroTree.value[id])

  /** Whether a node can be unlocked right now (see `canUnlockNode`). */
  const canUnlock = (id: string): boolean =>
    canUnlockNode(currentHeroTree.value, game.state.passivePoints, id).ok

  /**
   * Asks the server to unlock a node for the current hero and waits for the answer. Returns true
   * on success, false if the conditions are not met or the server refuses (safe to call from the
   * UI without pre-checks; a node known to be locked sends nothing).
   */
  const unlockNode = async (id: string): Promise<boolean> => {
    // The view-only check comes first, before the tree's own check (R17).
    if (refuseWhileRunElsewhere("skills")) return false
    const check = canUnlockNode(currentHeroTree.value, game.state.passivePoints, id)
    if (!check.ok) return false
    const outcome = await actions.unlockSkillNode(id)
    return outcome.ok
  }

  /** All nodes that are currently available to unlock (not yet unlocked but prerequisites met and affordable). */
  const availableNodes = computed<readonly PassiveSkillNode[]>(() =>
    PASSIVE_SKILL_NODES.filter((n) => canUnlock(n.id))
  )

  /** All nodes that are already unlocked for the current hero. */
  const unlockedNodes = computed<readonly PassiveSkillNode[]>(() =>
    PASSIVE_SKILL_NODES.filter((n) => isUnlocked(n.id))
  )

  /** Current passive point balance (reactive). */
  const passivePoints = computed(() => game.state.passivePoints)

  return {
    nodes: PASSIVE_SKILL_NODES,
    passivePoints,
    availableNodes,
    unlockedNodes,
    isUnlocked,
    canUnlock,
    unlockNode,
  }
}

export type UsePassiveSkillTreeApi = ReturnType<typeof usePassiveSkillTree>
