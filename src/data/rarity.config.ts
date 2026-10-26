import type { Rarity } from "@/types/item"
import { RARITIES } from "@/types/item"

export interface RarityConfig {
  label: string
  statMultiplier: number
}

export const RARITY_CONFIG: Record<Rarity, RarityConfig> = {
  common: { label: "Common", statMultiplier: 1.0 },
  uncommon: { label: "Uncommon", statMultiplier: 1.25 },
  rare: { label: "Rare", statMultiplier: 1.6 },
  epic: { label: "Epic", statMultiplier: 2.1 },
  legendary: { label: "Legendary", statMultiplier: 2.85 },
}

export const rarityIndex = (rarity: Rarity): number => RARITIES.indexOf(rarity)
