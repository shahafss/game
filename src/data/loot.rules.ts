// Loot rules (feature 007, research R2 and R3). Pure: every random draw comes from the `rng`
// parameter, so a seeded caller (the server, or the game with the run's seed) gets the same
// result on both sides. The rules return rolls, never items: the caller creates the items with
// its own ids.
//
// The order of the draws is part of each rule, so the game and the server agree on which draw
// decides what. It is the order the rules had inside LootSystem and GearDropSystem.
import { ITEM_CATALOG } from "@/data/items.catalog"
import { DROP_OPTION_CHANCE, ENHANCEABLE_SLOTS } from "@/data/itemOptions.config"
import { rollItemOptions } from "@/data/itemOptions.rules"
import { chestGearChance, gearRarityOdds, rollRarityFromOdds } from "@/data/gearRarity.rules"
import { chestMaterialChance, rollScrollRank } from "@/data/materialDrops.rules"
import type { Rng } from "@/data/rng"
import { waveCountForStage } from "@/data/stages.config"
import { effectiveWaveDefinition } from "@/data/waves.config"
import type { ItemOption, Rarity } from "@/types/item"
import type { MaterialCounts, MaterialDropScales, ScrollRank } from "@/types/material"
import type { Difficulty } from "@/types/stages"

/** What a drop is, before anyone gave it an id. */
export interface ItemRoll {
  baseId: string
  rarity: Rarity
  /** Permanent options of a boss chest's item (feature 014); never on a kill drop. */
  dropOptions?: ItemOption[]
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

/**
 * A full hard run's expected gear items divided by a full normal run's (feature 013, research R5;
 * FR-011, SC-006). `hardGearChanceFactor` is derived from it.
 */
export const HARD_GEAR_RUN_MULTIPLIER = 1.5

const catalogKeys = Object.keys(ITEM_CATALOG)

const rollBaseId = (rng: Rng): string => catalogKeys[Math.floor(rng() * catalogKeys.length)]

/** Expected gear items from the kills of a full run of the stage (unrounded shares). */
const expectedKillItems = (stageNumber: number, difficulty: Difficulty): number => {
  let items = 0
  for (let wave = 1; wave <= waveCountForStage(stageNumber); wave++) {
    const definition = effectiveWaveDefinition(stageNumber, wave, difficulty)
    let totalWeight = 0
    for (const entry of definition.composition) totalWeight += entry.weight
    for (const entry of definition.composition) {
      const chance = entry.archetype === "elite" ? GEAR_DROP_CHANCE_ELITE : GEAR_DROP_CHANCE_REGULAR
      items += definition.quantity * (entry.weight / totalWeight) * chance
    }
  }
  return items
}

/** Expected gear items from the boss chests of a full run: every boss drops its own chest. */
const expectedChestItems = (stageNumber: number, difficulty: Difficulty): number => {
  let items = 0
  for (let wave = 1; wave <= waveCountForStage(stageNumber); wave++) {
    items +=
      effectiveWaveDefinition(stageNumber, wave, difficulty).bossCount * chestGearChance(wave)
  }
  return items
}

const hardFactorByStage = new Map<number, number>()

/**
 * The factor on hard's per-kill gear chance (research R5): a full hard run (kills at the factor,
 * plus its chests) gives `HARD_GEAR_RUN_MULTIPLIER` times a full normal run's items.
 * `(1.5 x (Nk + Nc) - Hc) / Hk` over the stage's wave tables; in (0, 1) on stages 1-50. Memoized.
 */
export const hardGearChanceFactor = (stageNumber: number): number => {
  let factor = hardFactorByStage.get(stageNumber)
  if (factor === undefined) {
    const normalItems =
      expectedKillItems(stageNumber, "normal") + expectedChestItems(stageNumber, "normal")
    factor =
      (HARD_GEAR_RUN_MULTIPLIER * normalItems - expectedChestItems(stageNumber, "hard")) /
      expectedKillItems(stageNumber, "hard")
    hardFactorByStage.set(stageNumber, factor)
  }
  return factor
}

/** The chance that a kill drops gear: 1% regular, 5% elite; on hard times the stage's factor. */
export const gearDropChance = (
  isElite: boolean,
  difficulty: Difficulty,
  stageNumber: number
): number => {
  const normalChance = isElite ? GEAR_DROP_CHANCE_ELITE : GEAR_DROP_CHANCE_REGULAR
  return difficulty === "hard" ? normalChance * hardGearChanceFactor(stageNumber) : normalChance
}

/**
 * Roll loot for a boss chest (chests come only from bosses; a developer chest on a wave without a
 * boss is rolled the same way).
 *
 * Boss chests are generous:
 *   - 3x gold multiplier
 *   - at least 1 diamond, more on later waves
 *
 * Draw order (feature 013, research R4): the gear chance (a hit when it is below
 * `chestGearChance(wave)`, or whatever it is when `forceGear`), then the base, then the rarity
 * (against the chest odds of the stage), then gold, then diamonds, then the scroll hit, the Enhancement Stone draw and the Purity Stone draw, then (only on
 * a scroll hit) the rank, then (feature 014) the drop option chance, drawn on every chest, and only
 * when the chest holds an item on an enhanceable slot and the chance hits, `rollItemOptions`
 * (`1 + 2 x count` more numbers). The base and the rarity are always drawn and used only on a
 * hit, so a chest draws 9 numbers, 10 on a scroll hit, whatever it holds, plus the options.
 * `items` has 0 or 1 entry. The chances come from the run's `scales` (research R10).
 *
 * `forceGear` is the test-only chest switch (FR-022, research R13): the caller passes it only for a
 * dev run's chest on a wave without a boss. `bossCount` is the wave's boss count; the chest's
 * material chances are shared by the wave's bosses (`chestMaterialChance`, research R6).
 */
export const rollChestLoot = (
  wave: number,
  rng: Rng,
  scales: MaterialDropScales,
  stageNumber: number,
  bossCount: number,
  forceGear = false
): ChestRoll => {
  const gearDraw = rng()
  const baseId = rollBaseId(rng)
  const rarity = rollRarityFromOdds(rng, gearRarityOdds("chest", stageNumber))
  const items: ItemRoll[] =
    forceGear || gearDraw < chestGearChance(wave) ? [{ baseId, rarity }] : []

  const baseGold = 20 + wave * 8 + rng() * 20
  const gold = Math.round(baseGold * 3)

  const diamonds = Math.max(1, Math.floor(wave * 0.5 + rng() * 3))

  const scrollHit = rng() < chestMaterialChance(scales, "scroll", wave, bossCount)
  const enhancementStones = rng() < chestMaterialChance(scales, "stone", wave, bossCount) ? 1 : 0
  const purityStones = rng() < chestMaterialChance(scales, "purity", wave, bossCount) ? 1 : 0
  const scrollRank = scrollHit ? rollScrollRank(rng, stageNumber) : null

  const dropOptionDraw = rng()
  if (
    items.length === 1 &&
    ENHANCEABLE_SLOTS.includes(ITEM_CATALOG[items[0].baseId].slot) &&
    dropOptionDraw < DROP_OPTION_CHANCE
  ) {
    items[0].dropOptions = rollItemOptions(rng).options
  }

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
 * What a gear drop contains, once the chance roll (`gearDropChance`) said it drops. The base is
 * random; the rarity follows the stage's bands for the source (feature 013, research R3).
 *
 * Draw order: elite = rarity, then base; regular = base, then rarity. So the base of every drop for
 * a seed is the same as before feature 013 (the regular rarity draw is new and comes last).
 */
export const rollGearDrop = (
  rng: Rng,
  source: "regular" | "elite",
  stageNumber: number
): ItemRoll => {
  const odds = gearRarityOdds(source, stageNumber)
  if (source === "elite") {
    const rarity = rollRarityFromOdds(rng, odds)
    return { baseId: rollBaseId(rng), rarity }
  }
  const baseId = rollBaseId(rng)
  return { baseId, rarity: rollRarityFromOdds(rng, odds) }
}

/**
 * Tiny gold drop per enemy kill — accumulated in RunScene and reported once in
 * `run:ended` (`killGold`) rather than granted on every kill.
 */
export const goldForKill = (goldValue: number, wave: number, goldBonus = 0): number =>
  Math.round(goldValue * Math.pow(1.08, wave - 1) * (1 + goldBonus))
