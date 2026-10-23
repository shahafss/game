// Loot rules (feature 007, research R2 and R3). Pure: every random draw comes from the `rng`
// parameter, so a seeded caller (the server, or the game with the run's seed) gets the same
// result on both sides. The rules return rolls, never items: the caller creates the items with
// its own ids.
//
// The order of the draws is part of each rule, so the game and the server agree on which draw
// decides what. It is the order the rules had inside LootSystem and GearDropSystem.
import { ITEM_CATALOG } from "@/data/items.catalog"
import { materialDropChance, rollScrollRank } from "@/data/materialDrops.rules"
import type { Rng } from "@/data/rng"
import type { Rarity } from "@/types/item"
import type { MaterialCounts, MaterialDropScales, ScrollRank } from "@/types/material"

/** What a drop is, before anyone gave it an id. */
export interface ItemRoll {
  baseId: string
  rarity: Rarity
}

export interface ChestRoll {
  items: ItemRoll[]
  gold: number
  diamonds: number
  /** The rank of the chest's scroll, or null; only boss chests can hold one (feature 012). */
  scrollRank: ScrollRank | null
  /** 0 or 1; only boss chests can hold one (feature 011). */
  enhancementStones: number
  /** 0 or 1; only boss chests can hold one (feature 011). */
  purityStones: number
}

/** 1% drop chance for regular enemies. */
export const GEAR_DROP_CHANCE_REGULAR = 0.01
/** 5% drop chance for elite enemies. */
export const GEAR_DROP_CHANCE_ELITE = 0.05

const RARITIES: readonly Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"]

// Base weights for rarity rolls. Higher wave numbers shift probability
// toward better rarities (5 tiers × +wave/5 shift).
const BASE_WEIGHTS: Record<Rarity, number> = {
  common: 55,
  uncommon: 25,
  rare: 12,
  epic: 6,
  legendary: 2,
}

const catalogKeys = Object.keys(ITEM_CATALOG)

const rollBaseId = (rng: Rng): string => catalogKeys[Math.floor(rng() * catalogKeys.length)]

const rollRarity = (wave: number, rng: Rng): Rarity => {
  const shift = Math.min(Math.floor(wave / 5), 5)
  const weights = {
    common: Math.max(5, BASE_WEIGHTS.common - shift * 9),
    uncommon: BASE_WEIGHTS.uncommon + shift * 2,
    rare: BASE_WEIGHTS.rare + shift * 3,
    epic: BASE_WEIGHTS.epic + shift * 2,
    legendary: BASE_WEIGHTS.legendary + shift * 1,
  }
  const total = weights.common + weights.uncommon + weights.rare + weights.epic + weights.legendary
  let roll = rng() * total
  for (const rarity of RARITIES) {
    roll -= weights[rarity]
    if (roll <= 0) return rarity
  }
  return "common"
}

/**
 * Roll loot for a chest dropped at `wave` depth.
 *
 * Boss chests are more generous:
 *   - 2–3 items (normal chests yield 1–2)
 *   - 3× gold multiplier
 *   - guaranteed at least 1 diamond every other wave
 *
 * Draw order: item count, then (base, rarity) per item, then gold, then diamonds, then (boss
 * chests only, at every wave) the scroll hit, the Enhancement Stone draw and the Purity Stone
 * draw, then (only on a scroll hit) the rank, drawn last. The items, gold and diamonds a seed
 * produces are the same as before features 010, 011 and 012. A boss chest draws exactly three
 * numbers for materials, always all three, plus one on a scroll hit; a normal chest draws none.
 * The chances come from the run's `scales` (research R10).
 */
export const rollChestLoot = (
  wave: number,
  isBoss: boolean,
  rng: Rng,
  scales: MaterialDropScales,
  stageNumber: number
): ChestRoll => {
  const itemCount = isBoss ? (rng() < 0.5 ? 3 : 2) : rng() < 0.6 ? 1 : 2

  const items: ItemRoll[] = []
  for (let itemIndex = 0; itemIndex < itemCount; itemIndex++) {
    const baseId = rollBaseId(rng)
    items.push({ baseId, rarity: rollRarity(wave, rng) })
  }

  const baseGold = 20 + wave * 8 + rng() * 20
  const gold = Math.round(baseGold * (isBoss ? 3 : 1))

  const diamonds = isBoss ? Math.max(1, Math.floor(wave * 0.5 + rng() * 3)) : rng() < 0.35 ? 1 : 0

  const scrollHit = isBoss && rng() < materialDropChance(scales, "scroll", "boss", wave)
  const enhancementStones =
    isBoss && rng() < materialDropChance(scales, "stone", "boss", wave) ? 1 : 0
  const purityStones = isBoss && rng() < materialDropChance(scales, "purity", "boss", wave) ? 1 : 0
  const scrollRank = scrollHit ? rollScrollRank(rng, stageNumber) : null

  return { items, gold, diamonds, scrollRank, enhancementStones, purityStones }
}

/** The materials of a chest roll as counts: its scroll by rank and its stones; zeros left out. */
export const chestMaterials = (roll: ChestRoll): MaterialCounts => {
  const counts: MaterialCounts = {}
  if (roll.scrollRank !== null) counts[`scroll_${roll.scrollRank}`] = 1
  if (roll.enhancementStones > 0) counts.enhancement_stone = roll.enhancementStones
  if (roll.purityStones > 0) counts.purity_stone = roll.purityStones
  return counts
}

/**
 * What a gear drop contains, once the chance roll (`GEAR_DROP_CHANCE_*`) said it drops.
 * Regular enemies drop Common; elites drop Uncommon (60%) or Rare (40%). The base is random.
 *
 * Draw order: elite rarity (elites only), then the base.
 */
export const rollGearDrop = (rng: Rng, isElite: boolean): ItemRoll => {
  const rarity: Rarity = isElite ? (rng() < 0.6 ? "uncommon" : "rare") : "common"
  return { baseId: rollBaseId(rng), rarity }
}

/**
 * Tiny gold drop per enemy kill — accumulated in RunScene and reported once in
 * `run:ended` (`killGold`) rather than granted on every kill.
 */
export const goldForKill = (goldValue: number, wave: number, goldBonus = 0): number =>
  Math.round(goldValue * Math.pow(1.08, wave - 1) * (1 + goldBonus))
