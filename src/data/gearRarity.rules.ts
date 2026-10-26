// Gear rarity bands by stage (feature 013, research R3; FR-008, FR-009, FR-010). Pure: the odds
// depend on the stage only, never on the player's items. Every cumulative threshold of the odds
// is non-decreasing in the stage, so one draw never gives a lower rarity on a higher stage.
import {
  BAND_LAST_STAGE,
  BAND_SHARE_END,
  BAND_SHARE_START,
  CHEST_GEAR_CHANCE_FIRST,
  CHEST_GEAR_CHANCE_STEP,
  ELITE_SHARE_BONUS,
  LEGENDARY_ENTRY_STAGE,
  LEGENDARY_SHARE,
  RARITY_ENTRY_STAGE,
} from "@/data/gearRarity.config"
import type { Rng } from "@/data/rng"
import type { Rarity } from "@/types/item"

export type GearSource = "regular" | "elite" | "chest"

type BandTier = Exclude<Rarity, "legendary">

const BAND_TIERS: readonly BandTier[] = ["common", "uncommon", "rare", "epic"]
const FIRST_BOSS_WAVE = 10

/** The highest tier (common to epic) whose entry stage is at or below the stage. */
export const newestTier = (stageNumber: number): BandTier => {
  let newest: BandTier = "common"
  for (const tier of BAND_TIERS) {
    if (stageNumber >= RARITY_ENTRY_STAGE[tier]) newest = tier
  }
  return newest
}

/** The last stage of the newest tier's band: the next tier's entry stage - 1, or the ramp's end. */
const bandLastStage = (tier: BandTier): number => {
  const next = BAND_TIERS[BAND_TIERS.indexOf(tier) + 1]
  return next === undefined ? BAND_LAST_STAGE : RARITY_ENTRY_STAGE[next] - 1
}

/** The newest tier's share of a regular kill: 0 on stages 1-7, then 0.1 to 0.9 inside each band. */
export const newestTierShare = (stageNumber: number): number => {
  const tier = newestTier(stageNumber)
  if (tier === "common") return 0
  const first = RARITY_ENTRY_STAGE[tier]
  const last = bandLastStage(tier)
  const progress = Math.min(1, (stageNumber - first) / (last - first))
  return BAND_SHARE_START + (BAND_SHARE_END - BAND_SHARE_START) * progress
}

const legendaryShare = (source: GearSource, stageNumber: number): number => {
  if (source === "regular" || stageNumber < LEGENDARY_ENTRY_STAGE) return 0
  const [atEntry, atLast] = LEGENDARY_SHARE[source]
  const progress = Math.min(
    1,
    (stageNumber - LEGENDARY_ENTRY_STAGE) / (BAND_LAST_STAGE - LEGENDARY_ENTRY_STAGE)
  )
  return atEntry + (atLast - atEntry) * progress
}

const buildOdds = (source: GearSource, stageNumber: number): Readonly<Record<Rarity, number>> => {
  const odds: Record<Rarity, number> = { common: 0, uncommon: 0, rare: 0, epic: 0, legendary: 0 }
  const legendary = legendaryShare(source, stageNumber)
  const newest = newestTier(stageNumber)
  const remainder = 1 - legendary
  odds.legendary = legendary
  if (newest === "common") {
    odds.common = remainder
    return Object.freeze(odds)
  }
  const share =
    source === "chest"
      ? 1
      : source === "elite"
        ? Math.min(1, newestTierShare(stageNumber) + ELITE_SHARE_BONUS)
        : newestTierShare(stageNumber)
  const below = BAND_TIERS[BAND_TIERS.indexOf(newest) - 1]
  odds[newest] = share * remainder
  odds[below] = (1 - share) * remainder
  return Object.freeze(odds)
}

const oddsCache = new Map<string, Readonly<Record<Rarity, number>>>()

/**
 * The rarity odds of a gear source on a stage: sums to 1, all non-negative, no tier below its
 * entry stage, at most two non-legendary tiers. Memoized per (source, stage) and frozen, so a
 * drop allocates nothing.
 */
export const gearRarityOdds = (
  source: GearSource,
  stageNumber: number
): Readonly<Record<Rarity, number>> => {
  const key = `${source}:${stageNumber}`
  let odds = oddsCache.get(key)
  if (odds === undefined) {
    odds = buildOdds(source, stageNumber)
    oddsCache.set(key, odds)
  }
  return odds
}

/** A boss chest's chance to hold an item: 25% on wave 10, +25 points per later boss wave, max 1. */
export const chestGearChance = (wave: number): number =>
  Math.min(
    1,
    CHEST_GEAR_CHANCE_FIRST +
      CHEST_GEAR_CHANCE_STEP * Math.max(0, Math.floor(wave / FIRST_BOSS_WAVE) - 1)
  )

/** Roll a rarity from the odds with exactly one draw; legendary is checked first. */
export const rollRarityFromOdds = (rng: Rng, odds: Readonly<Record<Rarity, number>>): Rarity => {
  const draw = rng()
  let threshold = odds.legendary
  if (draw < threshold) return "legendary"
  threshold += odds.epic
  if (draw < threshold) return "epic"
  threshold += odds.rare
  if (draw < threshold) return "rare"
  threshold += odds.uncommon
  if (draw < threshold) return "uncommon"
  return "common"
}
