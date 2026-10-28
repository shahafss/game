import type { Item, ItemOption, Rarity } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { getItemBase } from "@/data/items.catalog"
import { RARITY_CONFIG } from "@/data/rarity.config"

export interface CreateItemOptions {
  /** Made by the caller (client: nanoid, server: randomUUID), so this module has no dependencies. */
  id: ItemId
  baseId: string
  rarity: Rarity
  level?: number
  investedDiamonds?: number
  /** Drop options from a boss chest (feature 014); an empty list leaves the item without. */
  dropOptions?: readonly ItemOption[]
}

const rollRarityStats = (rarity: Rarity, baseStats: Item["baseStats"]): Item["baseStats"] => {
  const multiplier = RARITY_CONFIG[rarity].statMultiplier
  const scaled: Item["baseStats"] = {}
  for (const [key, value] of Object.entries(baseStats)) {
    if (typeof value !== "number") continue
    scaled[key as keyof Item["baseStats"]] = Math.round(value * multiplier * 100) / 100
  }
  return scaled
}

export const createItem = ({
  id,
  baseId,
  rarity,
  level = 0,
  investedDiamonds = 0,
  dropOptions,
}: CreateItemOptions): Item => {
  const base = getItemBase(baseId)
  if (!base) {
    throw new Error(`Unknown item baseId: ${baseId}`)
  }
  return {
    id,
    baseId: base.baseId,
    slot: base.slot,
    rarity,
    level,
    baseStats: rollRarityStats(rarity, base.baseStats),
    investedDiamonds,
    weaponType: base.weaponType,
    ...(dropOptions && dropOptions.length > 0 ? { dropOptions: [...dropOptions] } : {}),
  }
}
