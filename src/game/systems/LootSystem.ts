import { createItem } from "@/composables/useGameState";
import { ITEM_CATALOG } from "@/data/items.catalog";
import type { Item, Rarity } from "@/types/item";

export interface ChestRewards {
  items: Item[];
  gold: number;
  diamonds: number;
}

const RARITIES: readonly Rarity[] = [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
];

// Base weights for rarity rolls. Higher wave numbers shift probability
// toward better rarities (5 tiers × +wave/5 shift).
const BASE_WEIGHTS: Record<Rarity, number> = {
  common: 55,
  uncommon: 25,
  rare: 12,
  epic: 6,
  legendary: 2,
};

const rollRarity = (wave: number): Rarity => {
  const shift = Math.min(Math.floor(wave / 5), 5);
  const w = {
    common: Math.max(5, BASE_WEIGHTS.common - shift * 9),
    uncommon: BASE_WEIGHTS.uncommon + shift * 2,
    rare: BASE_WEIGHTS.rare + shift * 3,
    epic: BASE_WEIGHTS.epic + shift * 2,
    legendary: BASE_WEIGHTS.legendary + shift * 1,
  };
  const total = w.common + w.uncommon + w.rare + w.epic + w.legendary;
  let roll = Math.random() * total;
  for (const rarity of RARITIES) {
    roll -= w[rarity];
    if (roll <= 0) return rarity;
  }
  return "common";
};

const catalogKeys = Object.keys(ITEM_CATALOG);

const rollItem = (wave: number): Item =>
  createItem({
    baseId: catalogKeys[Math.floor(Math.random() * catalogKeys.length)],
    rarity: rollRarity(wave),
  });

/**
 * Roll loot for a chest dropped at `wave` depth.
 *
 * Boss chests are more generous:
 *   - 2–3 items (normal chests yield 1–2)
 *   - 3× gold multiplier
 *   - guaranteed at least 1 diamond every other wave
 */
export const rollChestLoot = (wave: number, isBoss = false): ChestRewards => {
  const itemCount = isBoss
    ? Math.random() < 0.5 ? 3 : 2
    : Math.random() < 0.6 ? 1 : 2;

  const items: Item[] = [];
  for (let i = 0; i < itemCount; i++) {
    items.push(rollItem(wave));
  }

  const baseGold = 20 + wave * 8 + Math.random() * 20;
  const gold = Math.round(baseGold * (isBoss ? 3 : 1));

  const diamonds = isBoss
    ? Math.max(1, Math.floor(wave * 0.5 + Math.random() * 3))
    : Math.random() < 0.35 ? 1 : 0;

  return { items, gold, diamonds };
};

/**
 * Tiny gold drop per enemy kill — accumulated in RunScene and flushed at
 * run end rather than calling grantLoot() on every kill.
 */
export const goldForKill = (goldValue: number, wave: number): number =>
  Math.round(goldValue * Math.pow(1.08, wave - 1));
