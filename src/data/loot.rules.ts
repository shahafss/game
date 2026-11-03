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
import {
  chestMaterialChance,
  miniChestMaterialChance,
  rollScrollRank,
} from "@/data/materialDrops.rules"
import type { Rng } from "@/data/rng"
import { scheduledSpawnsBy } from "@/data/spawnSchedule.rules"
import { BOSS_COUNT, bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { goldTimeScale } from "@/data/enemies.config"
import { eventEnemiesBy, miniBossesBy } from "@/data/timeline.rules"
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
/** 5% gear chance of a mini-boss's small chest (feature 015: elites no longer drop per kill). */
export const GEAR_DROP_CHANCE_ELITE = 0.05

/** Boss k's chest scales like the old chest of boss minute 10k: tier 10, 20, 30 (research R6). */
export const BOSS_CHEST_TIER_STEP = 10

/**
 * A full hard run's expected gear items divided by a full normal run's (feature 013, research R5;
 * FR-011, SC-006). `hardGearChanceFactor` is derived from it.
 */
export const HARD_GEAR_RUN_MULTIPLIER = 1.5

const catalogKeys = Object.keys(ITEM_CATALOG)

const rollBaseId = (rng: Rng): string => catalogKeys[Math.floor(rng() * catalogKeys.length)]

/** Regular enemies of a full run of the stage: the stream and the timeline's events. */
const fullRunKills = (stageNumber: number, difficulty: Difficulty): number => {
  const length = stageLengthMs(stageNumber)
  return (
    scheduledSpawnsBy(stageNumber, difficulty, length) +
    eventEnemiesBy(stageNumber, difficulty, length)
  )
}

/** Expected gear items from the kills of a full run of the stage, at the normal chance. */
const expectedKillItems = (stageNumber: number, difficulty: Difficulty): number =>
  fullRunKills(stageNumber, difficulty) * GEAR_DROP_CHANCE_REGULAR

/** Expected gear items from the small chests of a full run, at the normal chance. */
const expectedMiniChestItems = (stageNumber: number, difficulty: Difficulty): number =>
  miniBossesBy(stageNumber, difficulty, stageLengthMs(stageNumber)) * GEAR_DROP_CHANCE_ELITE

/** Expected gear items from the boss chests of a full run: every boss drops its own chest. */
const expectedChestItems = (): number => {
  let items = 0
  for (let bossIndex = 1; bossIndex <= BOSS_COUNT; bossIndex++) items += chestGearChance(bossIndex)
  return items
}

const hardFactorByStage = new Map<number, number>()

/**
 * The factor on hard's gear chances (research R5, feature 015 R9): a full hard run (kills and
 * small chests at the factor, plus the boss chests) gives `HARD_GEAR_RUN_MULTIPLIER` times a full
 * normal run's items. `(1.5 x (Nk + Nm + Nc) - Hc) / (Hk + Hm)` from the schedule, the timeline
 * and the 3 boss chests (kills k, small chests m, boss chests c); in (0, 1) on stages 1-50.
 * Memoized.
 */
export const hardGearChanceFactor = (stageNumber: number): number => {
  let factor = hardFactorByStage.get(stageNumber)
  if (factor === undefined) {
    const bossChestItems = expectedChestItems()
    const normalItems =
      expectedKillItems(stageNumber, "normal") +
      expectedMiniChestItems(stageNumber, "normal") +
      bossChestItems
    factor =
      (HARD_GEAR_RUN_MULTIPLIER * normalItems - bossChestItems) /
      (expectedKillItems(stageNumber, "hard") + expectedMiniChestItems(stageNumber, "hard"))
    hardFactorByStage.set(stageNumber, factor)
  }
  return factor
}

/** The chance of a gear drop: 1% per regular kill, 5% per small chest; on hard times the stage's factor. */
export const gearDropChance = (
  isElite: boolean,
  difficulty: Difficulty,
  stageNumber: number
): number => {
  const normalChance = isElite ? GEAR_DROP_CHANCE_ELITE : GEAR_DROP_CHANCE_REGULAR
  return difficulty === "hard" ? normalChance * hardGearChanceFactor(stageNumber) : normalChance
}

/**
 * Roll loot for a boss chest (chests come only from bosses; a developer chest beyond the stage's
 * bosses is rolled the same way, with `forceGear`).
 *
 * `bossIndex` is the chest's boss, 1..3 (feature 015, research R6): it scales gold and diamonds
 * like the old tiers 10 / 20 / 30 (`chestTier = BOSS_CHEST_TIER_STEP x bossIndex`) and fixes the
 * stage time of the material chances (`bossTimesMs`, the third time for index 3 and beyond).
 *
 * Boss chests are generous:
 *   - 3x gold multiplier
 *   - at least 1 diamond, more for later bosses
 *
 * Draw order (feature 013, research R4): the gear chance (a hit when it is below
 * `chestGearChance(bossIndex)`, or whatever it is when `forceGear`), then the base, then the
 * rarity (against the chest odds of the stage), then gold, then diamonds, then the scroll hit, the
 * Enhancement Stone draw and the Purity Stone draw, then (only on a scroll hit) the rank, then
 * (feature 014) the drop option chance, drawn on every chest, and only when the chest holds an
 * item on an enhanceable slot and the chance hits, `rollItemOptions` (`1 + 2 x count` more
 * numbers). The base and the rarity are always drawn and used only on a hit, so a chest draws 9
 * numbers, 10 on a scroll hit, whatever it holds, plus the options. `items` has 0 or 1 entry.
 * The chances come from the run's `scales` (research R10).
 *
 * `forceGear` is the test-only chest switch (FR-022, research R13): the caller passes it only for
 * a dev run's chest beyond the stage's bosses.
 */
export const rollChestLoot = (
  bossIndex: number,
  rng: Rng,
  scales: MaterialDropScales,
  stageNumber: number,
  forceGear = false
): ChestRoll => {
  const chestTier = BOSS_CHEST_TIER_STEP * bossIndex
  const bossTimeMs = bossTimesMs(stageNumber)[Math.min(Math.max(bossIndex, 1), BOSS_COUNT) - 1]

  const gearDraw = rng()
  const baseId = rollBaseId(rng)
  const rarity = rollRarityFromOdds(rng, gearRarityOdds("chest", stageNumber))
  const items: ItemRoll[] =
    forceGear || gearDraw < chestGearChance(bossIndex) ? [{ baseId, rarity }] : []

  const baseGold = 20 + chestTier * 8 + rng() * 20
  const gold = Math.round(baseGold * 3)

  const diamonds = Math.max(1, Math.floor(chestTier * 0.5 + rng() * 3))

  const scrollHit = rng() < chestMaterialChance(scales, "scroll", bossTimeMs, stageNumber)
  const enhancementStones =
    rng() < chestMaterialChance(scales, "stone", bossTimeMs, stageNumber) ? 1 : 0
  const purityStones =
    rng() < chestMaterialChance(scales, "purity", bossTimeMs, stageNumber) ? 1 : 0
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

/** A mini-boss chest's gold is this share of a base roll (a small share of a boss chest). */
const MINI_CHEST_GOLD_BASE = 5
const MINI_CHEST_GOLD_SPREAD = 10
const MINI_CHEST_GOLD_MULTIPLIER = 2
/** Chance of one diamond in a small chest. */
const MINI_CHEST_DIAMOND_CHANCE = 0.25

/**
 * Roll loot for the small chest of a mini-boss that starts at stage time `stageTimeMs` (feature
 * 015, research R6, FR-022). Draw order: the gear chance (a hit when below
 * `gearDropChance(true, difficulty, stage)`), the base, the rarity (the stage's elite odds; both
 * always drawn), the gold, the diamonds, the material hit (one draw against the summed chance of
 * scroll, stone and purity at the elite weight); only on a hit the kind (by the ratio of the
 * three chances) and, on a scroll, the rank. It never rolls drop options. At most one diamond and
 * one material.
 */
export const rollMiniChestLoot = (
  stageTimeMs: number,
  rng: Rng,
  scales: MaterialDropScales,
  stageNumber: number,
  difficulty: Difficulty
): ChestRoll => {
  const gearDraw = rng()
  const baseId = rollBaseId(rng)
  const rarity = rollRarityFromOdds(rng, gearRarityOdds("elite", stageNumber))
  const items: ItemRoll[] =
    gearDraw < gearDropChance(true, difficulty, stageNumber) ? [{ baseId, rarity }] : []

  const gold = Math.round(
    (MINI_CHEST_GOLD_BASE + rng() * MINI_CHEST_GOLD_SPREAD) *
      goldTimeScale(stageNumber, stageTimeMs) *
      MINI_CHEST_GOLD_MULTIPLIER
  )
  const diamonds = rng() < MINI_CHEST_DIAMOND_CHANCE ? 1 : 0

  const scrollChance = miniChestMaterialChance(scales, "scroll", stageTimeMs, stageNumber)
  const stoneChance = miniChestMaterialChance(scales, "stone", stageTimeMs, stageNumber)
  const purityChance = miniChestMaterialChance(scales, "purity", stageTimeMs, stageNumber)
  const summedChance = scrollChance + stoneChance + purityChance

  let scrollRank: ScrollRank | null = null
  let enhancementStones = 0
  let purityStones = 0
  if (rng() < summedChance) {
    const kindDraw = rng() * summedChance
    if (kindDraw < scrollChance) scrollRank = rollScrollRank(rng, stageNumber)
    else if (kindDraw < scrollChance + stoneChance) enhancementStones = 1
    else purityStones = 1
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
 * What a regular kill's gear drop contains, once the chance roll (`gearDropChance`) said it
 * drops. The base is random; the rarity follows the stage's regular bands (feature 013, research
 * R3). Draw order: the base, then the rarity. Elites no longer drop gear per kill (feature 015,
 * FR-022): a mini-boss's small chest rolls its own gear (`rollMiniChestLoot`).
 */
export const rollGearDrop = (rng: Rng, stageNumber: number): ItemRoll => {
  const baseId = rollBaseId(rng)
  return { baseId, rarity: rollRarityFromOdds(rng, gearRarityOdds("regular", stageNumber)) }
}

/**
 * Tiny gold drop per enemy kill, rising by x1.08^9 over the stage (feature 015, FR-009) -
 * accumulated in RunScene and reported once in `run:ended` (`killGold`) rather than granted on
 * every kill.
 */
export const goldForKill = (
  goldValue: number,
  stageNumber: number,
  stageTimeMs: number,
  goldBonus = 0
): number => Math.round(goldValue * goldTimeScale(stageNumber, stageTimeMs) * (1 + goldBonus))
