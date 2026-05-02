import { computed } from "vue"
import type { ItemId } from "@/types/ids"
import type { Item, EquipSlot } from "@/types/item"
import { EQUIP_SLOTS } from "@/types/item"
import type { CharacterStats, StatBlock, StatKey } from "@/types/character"
import { BASE_CHARACTER_STATS, STAT_KEYS, applyStatBlock, addStatBlocks } from "@/types/character"
import { PASSIVE_SKILL_NODES } from "@/data/passiveSkills.config"
import { getHeroConfig } from "@/data/heroes.config"
import { useGameState } from "@/composables/useGameState"

/**
 * Each level multiplies an item's baseStats by this factor.
 * Level 0 → 1.0×, level 10 → 2.0×. Linear for predictability.
 */
export const LEVEL_SCALE_PER_LEVEL = 0.1

export const scaleItemStats = (item: Item): StatBlock => {
  const multiplier = 1 + item.level * LEVEL_SCALE_PER_LEVEL
  const scaled: StatBlock = {}
  for (const key of STAT_KEYS) {
    const value = item.baseStats[key]
    if (typeof value !== "number") continue
    scaled[key] = Math.round(value * multiplier * 100) / 100
  }
  return scaled
}

export interface StatsContext {
  inventory: readonly Item[]
  equipped: Partial<Record<EquipSlot, ItemId>>
  skillTree?: Record<string, boolean>
  heroBaseStats?: StatBlock
}

const findItemById = (inventory: readonly Item[], id: ItemId | undefined): Item | undefined => {
  if (!id) return undefined
  for (const item of inventory) {
    if (item.id === id) return item
  }
  return undefined
}

/** Sum the effect StatBlocks of all unlocked passive nodes. */
export const computePassiveBonus = (skillTree: Record<string, boolean>): StatBlock => {
  const mods: StatBlock[] = []
  for (const node of PASSIVE_SKILL_NODES) {
    if (skillTree[node.id]) {
      mods.push(node.effect)
    }
  }
  return addStatBlocks(...mods)
}

export const computeCharacterStats = (context: StatsContext): CharacterStats => {
  const gearMods: StatBlock[] = []
  for (const slot of EQUIP_SLOTS) {
    const item = findItemById(context.inventory, context.equipped[slot])
    if (!item) continue
    gearMods.push(scaleItemStats(item))
  }

  const heroBonus: StatBlock = context.heroBaseStats ?? {}
  const passiveBonus = context.skillTree ? computePassiveBonus(context.skillTree) : {}

  return applyStatBlock(BASE_CHARACTER_STATS, heroBonus, ...gearMods, passiveBonus)
}

export interface StatContribution {
  key: StatKey
  base: number
  fromGear: number
  fromPassiveTree: number
  total: number
}

export const breakdownCharacterStats = (context: StatsContext): StatContribution[] => {
  const gearOnly = computeCharacterStats({ ...context, skillTree: undefined })
  const total = computeCharacterStats(context)

  return STAT_KEYS.map((key) => {
    const base = BASE_CHARACTER_STATS[key]
    const fromGear = gearOnly[key] - base
    const fromPassiveTree = total[key] - gearOnly[key]
    return { key, base, fromGear, fromPassiveTree, total: total[key] }
  })
}

export const useCharacterStats = () => {
  const game = useGameState()

  const heroBaseStats = computed(() => {
    const config = getHeroConfig(game.state.selectedHeroId)
    return config?.baseStats
  })

  const heroSkillTree = computed(
    () => (game.state.skillTree[game.state.selectedHeroId] ?? {}) as Record<string, boolean>
  )

  const heroEquipped = computed<Partial<Record<EquipSlot, ItemId>>>(
    () => game.state.heroEquipment[game.state.selectedHeroId] ?? {}
  )

  const stats = computed<CharacterStats>(() =>
    computeCharacterStats({
      inventory: game.state.inventory as readonly Item[],
      equipped: heroEquipped.value,
      skillTree: heroSkillTree.value,
      heroBaseStats: heroBaseStats.value,
    })
  )

  const breakdown = computed<StatContribution[]>(() =>
    breakdownCharacterStats({
      inventory: game.state.inventory as readonly Item[],
      equipped: heroEquipped.value,
      skillTree: heroSkillTree.value,
      heroBaseStats: heroBaseStats.value,
    })
  )

  return { stats, breakdown }
}

export type UseCharacterStatsApi = ReturnType<typeof useCharacterStats>
