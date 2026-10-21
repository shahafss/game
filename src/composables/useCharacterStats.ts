import { computed } from "vue"
import type { ItemId } from "@/types/ids"
import type { Item, EquipSlot, ItemOption } from "@/types/item"
import type { CharacterStats, StatKey } from "@/types/character"
import { BASE_CHARACTER_STATS, STAT_KEYS } from "@/types/character"
import { computeCharacterStats } from "@/data/characterStats.rules"
import { countClassSetPieces } from "@/data/classSet.rules"
import { heroAuraStepFor } from "@/data/heroAura.rules"
import { ITEM_OPTIONS } from "@/data/itemOptions.config"
import { computeItemOptionTotals } from "@/data/itemOptions.rules"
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
  /** What the equipped items' options add on top of everything else (feature 011). */
  fromOptions: number
  total: number
}

/**
 * Splits the stats into base, gear, level, passive tree and options contributions with four
 * computeCharacterStats calls: (a) without the level bonus and the tree, (b) with the level
 * bonus and without the tree, (c) with the tree, all three without item options, and (d) the
 * full total with options. Differences between consecutive steps keep the tree contribution
 * exactly 0 when no passive node is unlocked ((b) and (c) are then the same sum), which
 * `total - gearOnly - fromLevel` would not (float leftovers). `fromOptions` is (d) - (c).
 */
const buildBreakdown = (
  context: StatsContext
): { stats: CharacterStats; breakdown: StatContribution[] } => {
  const withoutLevelAndTree = computeCharacterStats({
    ...context,
    skillTree: undefined,
    heroLevelBonus: undefined,
    ignoreItemOptions: true,
  })
  const withoutTree = computeCharacterStats({
    ...context,
    skillTree: undefined,
    ignoreItemOptions: true,
  })
  const withoutOptions = computeCharacterStats({ ...context, ignoreItemOptions: true })
  const total = computeCharacterStats(context)

  const breakdown = STAT_KEYS.map((key) => ({
    key,
    base: BASE_CHARACTER_STATS[key],
    fromGear: withoutLevelAndTree[key] - BASE_CHARACTER_STATS[key],
    fromLevel: withoutTree[key] - withoutLevelAndTree[key],
    fromPassiveTree: withoutOptions[key] - withoutTree[key],
    fromOptions: total[key] - withoutOptions[key],
    total: total[key],
  }))
  return { stats: total, breakdown }
}

export const breakdownCharacterStats = (context: StatsContext): StatContribution[] =>
  buildBreakdown(context).breakdown

export const useCharacterStats = () => {
  const game = useGameState()

  const heroBaseStats = computed(() => {
    const config = getHeroConfig(game.shownHeroId.value)
    return config?.baseStats
  })

  const heroSkillTree = computed(
    () => (game.state.skillTree[game.shownHeroId.value] ?? {}) as Record<string, boolean>
  )

  const heroLevelBonus = computed(() =>
    heroLevelBonusFromXp(
      game.shownHeroId.value,
      game.state.heroProgression[game.shownHeroId.value]?.xp ?? 0
    )
  )

  const heroEquipped = computed<Partial<Record<EquipSlot, ItemId>>>(
    () => game.state.heroEquipment[game.shownHeroId.value] ?? {}
  )

  /**
   * Single cached computation that derives both stats and breakdown: three calls to
   * computeCharacterStats (see buildBreakdown) instead of separate calls for the stats and the
   * breakdown. Both `stats` and `breakdown` below share this cache and only recompute when the
   * inventory, equipped slots, skill tree, selected hero, or the selected hero's XP changes.
   */
  const _combined = computed(() => {
    const context: StatsContext = {
      heroId: game.shownHeroId.value,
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

  /**
   * The shown hero's non-zero effect totals (crit chance and damage points, lifesteal, freeze,
   * more gold, skill cooldown), capped, in the option table's order.
   */
  const effects = computed<ItemOption[]>(() => {
    const totals = computeItemOptionTotals(
      game.state.inventory as readonly Item[],
      heroEquipped.value
    )
    return ITEM_OPTIONS.filter(
      (definition) => definition.group === "effect" && totals[definition.kind] > 0
    ).map((definition) => ({ kind: definition.kind, value: totals[definition.kind] }))
  })

  return { stats, breakdown, effects }
}

/**
 * How many own-class set pieces the shown hero wears (0-5), for the set line of the Character
 * screen. Counted once per state change; it does not run the stats computation.
 */
export const useClassSetCount = () => {
  const game = useGameState()

  return computed<number>(() =>
    countClassSetPieces(
      game.shownHeroId.value,
      game.state.inventory as readonly Item[],
      game.state.heroEquipment[game.shownHeroId.value] ?? {}
    )
  )
}

/**
 * The shown hero's aura step (11-15, or null), from the lowest level of the 5 class slots.
 * Computed once per state change, never in a render function.
 */
export const useHeroAuraStep = () => {
  const game = useGameState()

  return computed<number | null>(() =>
    heroAuraStepFor(
      game.state.inventory as readonly Item[],
      game.state.heroEquipment[game.shownHeroId.value] ?? {}
    )
  )
}

export type UseCharacterStatsApi = ReturnType<typeof useCharacterStats>
