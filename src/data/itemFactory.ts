import { nanoid } from "nanoid"
import type { Item, Rarity } from "@/types/item"
import { toItemId } from "@/types/ids"
import { getItemBase } from "@/data/items.catalog"
import { RARITY_CONFIG } from "@/data/rarity.config"

export interface CreateItemOptions {
  baseId: string
  rarity: Rarity
  level?: number
  investedDiamonds?: number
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
  baseId,
  rarity,
  level = 0,
  investedDiamonds = 0,
}: CreateItemOptions): Item => {
  const base = getItemBase(baseId)
  if (!base) {
    throw new Error(`Unknown item baseId: ${baseId}`)
  }
  return {
    id: toItemId(nanoid(10)),
    baseId: base.baseId,
    slot: base.slot,
    rarity,
    level,
    baseStats: rollRarityStats(rarity, base.baseStats),
    investedDiamonds,
    weaponType: base.weaponType,
  }
}
