// Loot rules (feature 007, research R2 and R3). Pure: every random draw comes from the `rng`
// parameter, so a seeded caller (the server, or the game with the run's seed) gets the same
// result on both sides. The rules return rolls, never items: the caller creates the items with
// its own ids.
//
// The order of the draws is part of each rule, so the game and the server agree on which draw
// decides what. It is the order the rules had inside LootSystem and GearDropSystem.
import {
  PURITY_CHANCE_DIVISOR,
  RARE_SCROLL_CHEST_CHANCES,
  STONE_ARCHETYPE_MULTIPLIER,
  STONE_BASE_CHANCE,
  STONE_STAGE_GROWTH,
  STONE_WAVE_GROWTH,
} from "@/data/loot.config"
import { ITEM_CATALOG } from "@/data/items.catalog"
import type { Rng } from "@/data/rng"
import type { EnemyArchetype } from "@/data/waves.config"
import type { Rarity } from "@/types/item"

/** What a drop is, before anyone gave it an id. */
export interface ItemRoll {
  baseId: string
  rarity: Rarity
}

export interface ChestRoll {
  items: ItemRoll[]
  gold: number
  diamonds: number
  /** 0 or 1; only boss chests from wave 20 can hold one (feature 010). */
  rareScrolls: number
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
 * chests from wave 20 only) the rare scroll roll, then (boss chests only) the Enhancement Stone
 * draw and the Purity Stone draw. Each new roll comes last so the items, gold, diamonds and
 * scrolls a seed produces are the same as before features 010 and 011. A boss chest draws exactly
 * two numbers for stones, always both.
 */
export const rollChestLoot = (
  wave: number,
  isBoss: boolean,
  rng: Rng,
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

  const scrollChance = isBoss
    ? RARE_SCROLL_CHEST_CHANCES.find((entry) => wave >= entry.fromWave)?.chance
    : undefined
  const rareScrolls = scrollChance !== undefined && rng() < scrollChance ? 1 : 0

  const enhancementStones = isBoss && rng() < stoneDropChance("boss", wave, stageNumber) ? 1 : 0
  const purityStones = isBoss && rng() < purityDropChance("boss", wave, stageNumber) ? 1 : 0

  return { items, gold, diamonds, rareScrolls, enhancementStones, purityStones }
}

/**
 * Chance that one kill of an `archetype` in `wave` of the stage numbered `stageNumber` (1-based)
 * drops an Enhancement Stone (feature 011, research R5). A boss's chance is its chest's draw.
 */
export const stoneDropChance = (
  archetype: EnemyArchetype,
  wave: number,
  stageNumber: number
): number =>
  STONE_BASE_CHANCE *
  STONE_ARCHETYPE_MULTIPLIER[archetype] *
  Math.pow(STONE_WAVE_GROWTH, wave - 1) *
  Math.pow(STONE_STAGE_GROWTH, stageNumber - 1)

/** Chance of a Purity Stone for the same kill: its own draw, `PURITY_CHANCE_DIVISOR` times rarer. */
export const purityDropChance = (
  archetype: EnemyArchetype,
  wave: number,
  stageNumber: number
): number => stoneDropChance(archetype, wave, stageNumber) / PURITY_CHANCE_DIVISOR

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
