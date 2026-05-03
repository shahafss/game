import { computed } from "vue"
import { PASSIVE_SKILL_NODES, getPassiveNode } from "@/data/passiveSkills.config"
import { useGameState } from "@/composables/useGameState"
import type { PassiveSkillNode } from "@/types/skills"

/**
 * usePassiveSkillTree — reactive façade over the permanent passive skill tree.
 *
 * All mutations write through useGameState so state is persisted atomically.
 * Skill trees are isolated per hero — operations always target the currently
 * selected hero's tree.
 */
export const usePassiveSkillTree = () => {
  const game = useGameState()

  const currentHeroTree = computed(
    () =>
      (game.state.skillTree[game.state.selectedHeroId] ?? {}) as Record<string, boolean>
  )

  /** Whether a specific node is already unlocked for the current hero. */
  const isUnlocked = (id: string): boolean => Boolean(currentHeroTree.value[id])

  /**
   * Whether a node can be unlocked right now:
   *   1. Not already unlocked.
   *   2. All prerequisites are unlocked.
   *   3. Player has enough passivePoints.
   */
  const canUnlock = (id: string): boolean => {
    if (isUnlocked(id)) return false
    const node = getPassiveNode(id)
    if (!node) return false
    if (game.state.passivePoints < node.cost) return false
    return node.prerequisites.every((prereqId) => isUnlocked(prereqId))
  }

  /**
   * Attempt to unlock a node for the current hero. Returns true on success,
   * false if conditions are not met (idempotent — safe to call from UI without pre-checks).
   */
  const unlockNode = (id: string): boolean => {
    if (!canUnlock(id)) return false
    const node = getPassiveNode(id)
    if (!node) return false
    const spent = game.spendPassivePoints(node.cost)
    if (!spent) return false
    game.setSkillNodeUnlocked(game.state.selectedHeroId, id)
    return true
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
