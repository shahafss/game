import type { EquipSlot, Item } from "@/types/item"
import type { ItemId } from "@/types/ids"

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
