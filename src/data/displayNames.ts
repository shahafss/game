/** Player-facing names for ids used in texts (feature 035): never show a raw id when a name exists. */

import { getHeroConfig } from "@/data/heroes.config"
import { getItemBase } from "@/data/items.catalog"
import type { EquipSlot } from "@/types/item"

const SLOT_NAMES: Record<EquipSlot, string> = {
  weapon: "Weapon",
  armor: "Armor",
  helmet: "Helmet",
  gloves: "Gloves",
  boots: "Boots",
  amulet: "Amulet",
  ring: "Ring",
}

/** The catalog name of an item base, or the id itself when the base is unknown. */
export const itemDisplayName = (baseId: string): string =>
  getItemBase(baseId)?.displayName ?? baseId

/** The player-facing name of an equipment slot, e.g. "Weapon". */
export const slotDisplayName = (slot: EquipSlot): string => SLOT_NAMES[slot]

/** The hero's name, or the id itself when the hero is unknown. */
export const heroDisplayName = (heroId: string): string => getHeroConfig(heroId)?.name ?? heroId
