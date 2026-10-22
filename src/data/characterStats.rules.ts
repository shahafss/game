// Character stats rules (feature 007, research R2). Pure: the server computes the stats of a run's
// loadout with the same code the game shows in the lobby.
import type { ItemId } from "@/types/ids"
import type { Item, EquipSlot } from "@/types/item"
import { EQUIP_SLOTS } from "@/types/item"
import type { CharacterStats, StatBlock } from "@/types/character"
import { BASE_CHARACTER_STATS, STAT_KEYS, applyStatBlock } from "@/types/character"
import { computePassiveBonus } from "@/data/passiveSkills.config"
import { getItemClassHero } from "@/data/items.catalog"
import { CLASS_SET_SLOTS, classSetBonusFor, countClassSetPieces } from "@/data/classSet.rules"
import { applyItemOptionsToStats, computeItemOptionTotals } from "@/data/itemOptions.rules"

/**
 * Each level multiplies an item's baseStats by this factor.
 * Level 0 → 1.0×, level 10 → 2.0×. Linear for predictability.
 */
export const LEVEL_SCALE_PER_LEVEL = 0.1

/**
 * An item's stats at its level. `bonus` is the class set fraction (feature 009, 0.1 = +10%); with
 * none, the numbers are the same as before sets existed.
 */
export const scaleItemStats = (item: Item, bonus = 0): StatBlock => {
  const multiplier = (1 + item.level * LEVEL_SCALE_PER_LEVEL) * (1 + bonus)
  const scaled: StatBlock = {}
  for (const key of STAT_KEYS) {
    const value = item.baseStats[key]
    if (typeof value !== "number") continue
    scaled[key] = Math.round(value * multiplier * 100) / 100
  }
  return scaled
}

export interface StatsContext {
  /** The hero whose stats are computed; its class decides which worn items form the set. */
  heroId: string
  inventory: readonly Item[]
  equipped: Partial<Record<EquipSlot, ItemId>>
  skillTree?: Record<string, boolean>
  heroBaseStats?: StatBlock
  /** Stat gain from the hero's level, merged between the archetype bonus and gear. */
  heroLevelBonus?: StatBlock
  /** Leaves the equipped items' options out (feature 011), for the breakdown's "from options" column. */
  ignoreItemOptions?: boolean
}

const findItemById = (inventory: readonly Item[], id: ItemId | undefined): Item | undefined => {
  if (!id) return undefined
  for (const item of inventory) {
    if (item.id === id) return item
  }
  return undefined
}

export const computeCharacterStats = (context: StatsContext): CharacterStats => {
  const setBonus = classSetBonusFor(
    countClassSetPieces(context.heroId, context.inventory, context.equipped)
  )
  const gearMods: StatBlock[] = []
  for (const slot of EQUIP_SLOTS) {
    const item = findItemById(context.inventory, context.equipped[slot])
    if (!item) continue
    const inOwnSet =
      CLASS_SET_SLOTS.includes(slot) && getItemClassHero(item.baseId) === context.heroId
    gearMods.push(scaleItemStats(item, inOwnSet ? setBonus : 0))
  }

  const heroBonus: StatBlock = context.heroBaseStats ?? {}
  const heroLevelBonus: StatBlock = context.heroLevelBonus ?? {}
  const passiveBonus = context.skillTree ? computePassiveBonus(context.skillTree) : {}

  const stats = applyStatBlock(
    BASE_CHARACTER_STATS,
    heroBonus,
    heroLevelBonus,
    ...gearMods,
    passiveBonus
  )
  if (context.ignoreItemOptions) return stats
  // Options come last (research R3): a percentage of the total from every permanent source.
  return applyItemOptionsToStats(
    stats,
    computeItemOptionTotals(context.inventory, context.equipped)
  )
}
