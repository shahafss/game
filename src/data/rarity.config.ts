import type { Rarity } from "@/types/item";
import { RARITIES } from "@/types/item";

export interface RarityConfig {
  label: string;
  dropWeight: number;
  statMultiplier: number;
}

export const RARITY_CONFIG: Record<Rarity, RarityConfig> = {
  common: { label: "Common", dropWeight: 60, statMultiplier: 1.0 },
  uncommon: { label: "Uncommon", dropWeight: 25, statMultiplier: 1.25 },
  rare: { label: "Rare", dropWeight: 10, statMultiplier: 1.6 },
  epic: { label: "Epic", dropWeight: 4, statMultiplier: 2.1 },
  legendary: { label: "Legendary", dropWeight: 1, statMultiplier: 3.0 },
};

export const rarityWeightTable = (): Array<{ rarity: Rarity; weight: number }> =>
  RARITIES.map((rarity) => ({
    rarity,
    weight: RARITY_CONFIG[rarity].dropWeight,
  }));

export const rarityIndex = (rarity: Rarity): number => RARITIES.indexOf(rarity);
