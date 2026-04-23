import { computed } from "vue";
import type { ItemId } from "@/types/ids";
import type { Item, EquipSlot } from "@/types/item";
import { EQUIP_SLOTS } from "@/types/item";
import type { CharacterStats, StatBlock, StatKey } from "@/types/character";
import {
  BASE_CHARACTER_STATS,
  STAT_KEYS,
  applyStatBlock,
} from "@/types/character";
import { useGameState } from "@/composables/useGameState";

/**
 * Each level multiplies an item's baseStats by this factor.
 * Level 0 → 1.0×, level 10 → 2.0×. Linear for predictability.
 */
export const LEVEL_SCALE_PER_LEVEL = 0.1;

export const scaleItemStats = (item: Item): StatBlock => {
  const multiplier = 1 + item.level * LEVEL_SCALE_PER_LEVEL;
  const scaled: StatBlock = {};
  for (const key of STAT_KEYS) {
    const value = item.baseStats[key];
    if (typeof value !== "number") continue;
    scaled[key] = Math.round(value * multiplier * 100) / 100;
  }
  return scaled;
};

export interface StatsContext {
  inventory: readonly Item[];
  equipped: Partial<Record<EquipSlot, ItemId>>;
}

const findItemById = (
  inventory: readonly Item[],
  id: ItemId | undefined,
): Item | undefined => {
  if (!id) return undefined;
  for (const item of inventory) {
    if (item.id === id) return item;
  }
  return undefined;
};

export const computeCharacterStats = (
  context: StatsContext,
): CharacterStats => {
  const mods: StatBlock[] = [];
  for (const slot of EQUIP_SLOTS) {
    const item = findItemById(context.inventory, context.equipped[slot]);
    if (!item) continue;
    mods.push(scaleItemStats(item));
  }
  return applyStatBlock(BASE_CHARACTER_STATS, ...mods);
};

export interface StatContribution {
  key: StatKey;
  base: number;
  fromGear: number;
  total: number;
}

export const breakdownCharacterStats = (
  context: StatsContext,
): StatContribution[] => {
  const total = computeCharacterStats(context);
  return STAT_KEYS.map((key) => {
    const base = BASE_CHARACTER_STATS[key];
    return {
      key,
      base,
      fromGear: total[key] - base,
      total: total[key],
    };
  });
};

export const useCharacterStats = () => {
  const game = useGameState();
  const stats = computed<CharacterStats>(() =>
    computeCharacterStats({
      inventory: game.state.inventory as readonly Item[],
      equipped: game.state.equipped,
    }),
  );
  const breakdown = computed<StatContribution[]>(() =>
    breakdownCharacterStats({
      inventory: game.state.inventory as readonly Item[],
      equipped: game.state.equipped,
    }),
  );
  return { stats, breakdown };
};

export type UseCharacterStatsApi = ReturnType<typeof useCharacterStats>;
