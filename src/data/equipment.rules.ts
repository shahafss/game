// Equipment rules (feature 007, research R2). Pure: they take the equipment map and return the new
// one, never changing the input. A hero has at most one item per slot, and an item is worn by at
// most one hero.
import type { ItemId } from "@/types/ids"
import type { EquipSlot } from "@/types/item"

/** heroId -> slot -> itemId. Inventory is global; loadouts are per hero. */
export type HeroEquipment = Record<string, Partial<Record<EquipSlot, ItemId>>>

/**
 * Equips `itemId` (which fits `slot`) on `heroId`. The item moves off another hero if one wears it,
 * and the hero's previous item in that slot is simply unequipped. Always returns a new top-level
 * object; callers that must not react to a no-op check the slot first.
 */
export const applyEquip = (
  heroEquipment: Readonly<HeroEquipment>,
  itemId: ItemId,
  heroId: string,
  slot: EquipSlot
): HeroEquipment => {
  if (heroEquipment[heroId]?.[slot] === itemId) return { ...heroEquipment }

  const next: HeroEquipment = {}
  for (const [ownerId, ownerSlots] of Object.entries(heroEquipment)) {
    if (ownerId === heroId || ownerSlots[slot] !== itemId) {
      next[ownerId] = ownerSlots
      continue
    }
    const { [slot]: _movedItem, ...remainingSlots } = ownerSlots
    next[ownerId] = remainingSlots
  }
  next[heroId] = { ...next[heroId], [slot]: itemId }
  return next
}

/** Empties `slot` on `heroId` (a no-op copy when it is already empty). */
export const applyUnequip = (
  heroEquipment: Readonly<HeroEquipment>,
  heroId: string,
  slot: EquipSlot
): HeroEquipment => {
  const heroSlots = heroEquipment[heroId]
  if (!heroSlots || heroSlots[slot] === undefined) return { ...heroEquipment }
  const { [slot]: _removedItem, ...remainingSlots } = heroSlots
  return { ...heroEquipment, [heroId]: remainingSlots }
}
