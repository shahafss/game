// Class set rules (feature 009, research R3). Pure: the server counts a hero's set with the same
// code the game shows in the lobby.
import type { ItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"
import { getItemClassHero } from "@/data/items.catalog"

/** The slots whose own-class pieces count toward a hero's set. Amulet and ring never count. */
export const CLASS_SET_SLOTS: readonly EquipSlot[] = [
  "weapon",
  "armor",
  "helmet",
  "gloves",
  "boots",
]

export interface ClassSetTier {
  pieces: number
  bonus: number
}

/** Highest tier first; only the highest reached tier applies. */
export const CLASS_SET_TIERS: readonly ClassSetTier[] = [
  { pieces: 5, bonus: 0.3 },
  { pieces: 4, bonus: 0.2 },
  { pieces: 2, bonus: 0.1 },
]

/** How many of the hero's worn set-slot items belong to the hero's own class (0-5). */
export const countClassSetPieces = (
  heroId: string,
  inventory: readonly Item[],
  equipped: Partial<Record<EquipSlot, ItemId>>
): number => {
  let count = 0
  for (const slot of CLASS_SET_SLOTS) {
    const itemId = equipped[slot]
    if (!itemId) continue
    const item = inventory.find((candidate) => candidate.id === itemId)
    if (item && getItemClassHero(item.baseId) === heroId) count++
  }
  return count
}

/** The bonus fraction for a piece count: 0, 0.1, 0.2 or 0.3. */
export const classSetBonusFor = (count: number): number =>
  CLASS_SET_TIERS.find((tier) => count >= tier.pieces)?.bonus ?? 0

/** The tier with the fewest pieces above `count` in `tiers` (any order), or undefined. */
export const nextTierIn = (
  tiers: readonly ClassSetTier[],
  count: number
): ClassSetTier | undefined => {
  let next: ClassSetTier | undefined
  for (const tier of tiers) {
    if (tier.pieces > count && (!next || tier.pieces < next.pieces)) next = tier
  }
  return next
}

/** The lowest tier that needs more pieces than `count`, or undefined when all tiers are reached. */
export const nextClassSetTier = (count: number): ClassSetTier | undefined =>
  nextTierIn(CLASS_SET_TIERS, count)
