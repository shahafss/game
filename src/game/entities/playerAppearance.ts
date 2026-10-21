import type { EquipSlot, Item } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { getGlowStep } from "@/styles/tokens"
import { heroAuraStepFor } from "@/data/heroAura.rules"

// Pure and Phaser-free so it can be unit-tested. `Player.updateAppearance` calls it on state
// changes only, never per frame.

export interface EquippedSnapshot {
  inventory: readonly Item[]
  equipped: Partial<Record<EquipSlot, ItemId>>
}

/**
 * The items that drive the hero's visual layers. Amulet, ring and gloves have no layer, so they
 * do not appear here.
 */
export interface AppearanceItems {
  weapon: Item | null
  armor: Item | null
  /** The helmet slot drives the head layer. */
  head: Item | null
  /** The boots slot drives the boots layer. */
  boots: Item | null
}

const lookupEquipped = (inventory: readonly Item[], id: ItemId | undefined): Item | null => {
  if (!id) return null
  for (let index = 0; index < inventory.length; index++) {
    if (inventory[index].id === id) return inventory[index]
  }
  return null
}

export const resolveAppearanceItems = (snapshot: EquippedSnapshot): AppearanceItems => ({
  weapon: lookupEquipped(snapshot.inventory, snapshot.equipped.weapon),
  armor: lookupEquipped(snapshot.inventory, snapshot.equipped.armor),
  head: lookupEquipped(snapshot.inventory, snapshot.equipped.helmet),
  boots: lookupEquipped(snapshot.inventory, snapshot.equipped.boots),
})

const glowStepOf = (item: Item | null): number => getGlowStep(item?.level ?? 0)?.level ?? 0

/**
 * Dirty key of the weapon and armor outline (research R12): empty when neither item glows, else
 * both glow steps. It ignores item ids, so `Player` rebuilds the filters only when a step
 * changes.
 */
export const heroItemGlowKey = (weapon: Item | null, armor: Item | null): string => {
  const weaponStep = glowStepOf(weapon)
  const armorStep = glowStepOf(armor)
  return weaponStep === 0 && armorStep === 0 ? "" : `w:${weaponStep}|a:${armorStep}`
}

/**
 * Dirty key of the hero aura: empty without an aura, else the aura step. `Player` rebuilds the
 * aura sprite only when it changes.
 */
export const auraKeyFor = (snapshot: EquippedSnapshot): string => {
  const step = heroAuraStepFor(snapshot.inventory, snapshot.equipped)
  return step === null ? "" : `u:${step}`
}
