import { computed } from "vue"
import type { ItemId } from "@/types/ids"
import type { Item, EquipSlot } from "@/types/item"
import type { CharacterStats, StatKey } from "@/types/character"
import { BASE_CHARACTER_STATS, STAT_KEYS } from "@/types/character"
import { computeCharacterStats } from "@/data/characterStats.rules"
import type { StatsContext } from "@/data/characterStats.rules"
import { getHeroConfig, heroLevelBonusFromXp } from "@/data/heroes.config"
import { useGameState } from "@/composables/useGameState"

export {
  LEVEL_SCALE_PER_LEVEL,
  computeCharacterStats,
  scaleItemStats,
} from "@/data/characterStats.rules"
export type { StatsContext } from "@/data/characterStats.rules"

export interface StatContribution {
  key: StatKey
  base: number
  /** Archetype bonus plus equipped gear (without the hero level bonus and the passive tree). */
  fromGear: number
  /** Stat gain from the hero's level. */
  fromLevel: number
  fromPassiveTree: number
  total: number
}

/**
 * Splits the stats into base, gear, level and passive tree contributions with three
 * computeCharacterStats calls: (a) without the level bonus and the tree, (b) with the level
 * bonus and without the tree, (c) the full total. Differences between consecutive steps keep
 * the tree contribution exactly 0 when no passive node is unlocked ((b) and (c) are then the
 * same sum), which `total - gearOnly - fromLevel` would not (float leftovers).
 */
const buildBreakdown = (
  context: StatsContext
): { stats: CharacterStats; breakdown: StatContribution[] } => {
  const withoutLevelAndTree = computeCharacterStats({
    ...context,
    skillTree: undefined,
    heroLevelBonus: undefined,
  })
  const withoutTree = computeCharacterStats({ ...context, skillTree: undefined })
  const total = computeCharacterStats(context)

  const breakdown = STAT_KEYS.map((key) => ({
    key,
    base: BASE_CHARACTER_STATS[key],
    fromGear: withoutLevelAndTree[key] - BASE_CHARACTER_STATS[key],
    fromLevel: withoutTree[key] - withoutLevelAndTree[key],
    fromPassiveTree: total[key] - withoutTree[key],
    total: total[key],
  }))
  return { stats: total, breakdown }
}

export const breakdownCharacterStats = (context: StatsContext): StatContribution[] =>
  buildBreakdown(context).breakdown

export const useCharacterStats = () => {
  const game = useGameState()

  const heroBaseStats = computed(() => {
    const config = getHeroConfig(game.state.selectedHeroId)
    return config?.baseStats
  })

  const heroSkillTree = computed(
    () => (game.state.skillTree[game.state.selectedHeroId] ?? {}) as Record<string, boolean>
  )

  const heroLevelBonus = computed(() =>
    heroLevelBonusFromXp(
      game.state.selectedHeroId,
      game.state.heroProgression[game.state.selectedHeroId]?.xp ?? 0
    )
  )

  const heroEquipped = computed<Partial<Record<EquipSlot, ItemId>>>(
    () => game.state.heroEquipment[game.state.selectedHeroId] ?? {}
  )

  /**
   * Single cached computation that derives both stats and breakdown: three calls to
   * computeCharacterStats (see buildBreakdown) instead of separate calls for the stats and the
   * breakdown. Both `stats` and `breakdown` below share this cache and only recompute when the
   * inventory, equipped slots, skill tree, selected hero, or the selected hero's XP changes.
   */
  const _combined = computed(() => {
    const context: StatsContext = {
      inventory: game.state.inventory as readonly Item[],
      equipped: heroEquipped.value,
      skillTree: heroSkillTree.value,
      heroBaseStats: heroBaseStats.value,
      heroLevelBonus: heroLevelBonus.value,
    }
    return buildBreakdown(context)
  })

  const stats = computed<CharacterStats>(() => _combined.value.stats)
  const breakdown = computed<StatContribution[]>(() => _combined.value.breakdown)

  return { stats, breakdown }
}

export type UseCharacterStatsApi = ReturnType<typeof useCharacterStats>
