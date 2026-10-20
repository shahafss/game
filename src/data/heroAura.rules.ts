// Hero aura rule (feature 010, research R9). Pure: the run and the paper doll read the same step.
import type { ItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"
import { CLASS_SET_SLOTS } from "@/data/classSet.rules"

/** The lowest item level that counts toward an aura. */
export const AURA_FIRST_LEVEL = 11

/**
 * The aura step for the levels of the class slots (one entry per `CLASS_SET_SLOTS` slot, `null`
 * for an empty slot): the lowest level, or `null` when a slot is empty or the lowest level is
 * below +11.
 */
export const heroAuraStep = (levels: readonly (number | null)[]): number | null => {
  if (levels.length !== CLASS_SET_SLOTS.length) return null
  let lowest = Infinity
  for (const level of levels) {
    if (level === null) return null
    if (level < lowest) lowest = level
  }
  return lowest >= AURA_FIRST_LEVEL ? lowest : null
}

/** Resolves the worn class-slot items and returns their aura step. Amulet and rings never count. */
export const heroAuraStepFor = (
  inventory: readonly Item[],
  equipped: Partial<Record<EquipSlot, ItemId>>
): number | null => {
  const levels: (number | null)[] = []
  for (const slot of CLASS_SET_SLOTS) {
    const itemId = equipped[slot]
    const item = itemId ? inventory.find((candidate) => candidate.id === itemId) : undefined
    levels.push(item ? item.level : null)
  }
  return heroAuraStep(levels)
}
