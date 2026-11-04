// Gear rarity unlock bands by stage (feature 026, research R1; FR-001-FR-005). Pure: the odds
// depend on the source and the stage only, never on the player's items.
import {
  DROP_BANDS,
  DROP_LEVEL_WEIGHTS,
  DROP_UPGRADE_CHANCE,
  EARLY_SHARE_START,
  EARLY_SHARE_STEP,
  EARLY_TIERS,
  LEGENDARY_ENTRY_STAGE,
  LEGENDARY_LAST_STAGE,
  LEGENDARY_SHARE,
  NEWEST_SHARE_END,
  NEWEST_SHARE_START,
  OLDER_TIER_RATIO,
  SOURCE_SHARE_BONUS,
} from "@/data/gearRarity.config"
import type { DropBand } from "@/data/gearRarity.config"
import type { Rng } from "@/data/rng"
import type { Rarity } from "@/types/item"

export type GearDropSource = "kill" | "mini" | "boss"

const TIERS_BY_RANK: readonly Rarity[] = ["common", "uncommon", "rare", "epic"]

/** The band of a stage: the first one whose last stage is not below it, else the last band. */
const bandOf = (stageNumber: number): DropBand =>
  DROP_BANDS.find((band) => stageNumber <= band.last) ?? DROP_BANDS[DROP_BANDS.length - 1]

/** The band's newest tier on the stage: uncommon 1-14, rare 15-29, epic 30+. */
export const dropNewestTier = (stageNumber: number): DropBand["newest"] =>
  bandOf(stageNumber).newest

const legendaryShare = (source: GearDropSource, stageNumber: number): number => {
  if (source === "kill" || stageNumber < LEGENDARY_ENTRY_STAGE) return 0
  const [atEntry, atLast] = LEGENDARY_SHARE[source]
  const progress = Math.min(
    1,
    (stageNumber - LEGENDARY_ENTRY_STAGE) / (LEGENDARY_LAST_STAGE - LEGENDARY_ENTRY_STAGE)
  )
  return atEntry + (atLast - atEntry) * progress
}

const buildOdds = (
  source: GearDropSource,
  stageNumber: number
): Readonly<Record<Rarity, number>> => {
  const odds: Record<Rarity, number> = { common: 0, uncommon: 0, rare: 0, epic: 0, legendary: 0 }
  // 1. Legendary.
  const legendary = legendaryShare(source, stageNumber)
  odds.legendary = legendary
  // 2. The boss chest's early tier.
  let remainder = 1 - legendary
  if (source === "boss") {
    const early = EARLY_TIERS.find(
      (entry) => stageNumber >= entry.first && stageNumber <= entry.last
    )
    if (early !== undefined) {
      const earlyShare = EARLY_SHARE_START + EARLY_SHARE_STEP * (stageNumber - early.first)
      odds[early.tier] = earlyShare
      remainder -= earlyShare
    }
  }
  // 3. The newest tier takes its share of the remainder.
  const band = bandOf(stageNumber)
  const progress = Math.min(1, (stageNumber - band.first) / (band.last - band.first))
  const share =
    NEWEST_SHARE_START +
    (NEWEST_SHARE_END - NEWEST_SHARE_START) * progress +
    SOURCE_SHARE_BONUS[source]
  odds[band.newest] = share * remainder
  // 4. The older tiers split the rest, each half the tier above it.
  const olderTiers = TIERS_BY_RANK.slice(0, TIERS_BY_RANK.indexOf(band.newest)).reverse()
  let weightSum = 0
  for (let rank = 0; rank < olderTiers.length; rank++) weightSum += OLDER_TIER_RATIO ** rank
  for (let rank = 0; rank < olderTiers.length; rank++) {
    odds[olderTiers[rank]] = ((1 - share) * remainder * OLDER_TIER_RATIO ** rank) / weightSum
  }
  return Object.freeze(odds)
}

const oddsCache = new Map<string, Readonly<Record<Rarity, number>>>()

/**
 * The rarity odds of a gear source on a stage: sums to 1, all non-negative. Build order:
 * legendary, the boss early tier, the newest tier's share of the remainder, the older tiers
 * halving. Memoized per (source, stage) and frozen, so a drop allocates nothing.
 */
export const gearRarityOdds = (
  source: GearDropSource,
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

const LEVEL_WEIGHT_TOTAL = DROP_LEVEL_WEIGHTS.reduce((sum, weight) => sum + weight, 0)

/**
 * The upgrade level of a dropped gear piece (feature 026, research R3): exactly one draw. Below
 * `1 - upgradeChance` the piece is +0; above it the rest of the range is split by
 * `DROP_LEVEL_WEIGHTS` (+1 first).
 */
export const rollDropLevel = (rng: Rng, source: GearDropSource): number => {
  const upgradeChance = DROP_UPGRADE_CHANCE[source]
  const draw = rng()
  if (draw < 1 - upgradeChance) return 0
  const position = ((draw - (1 - upgradeChance)) / upgradeChance) * LEVEL_WEIGHT_TOTAL
  let cumulative = 0
  for (let index = 0; index < DROP_LEVEL_WEIGHTS.length; index++) {
    cumulative += DROP_LEVEL_WEIGHTS[index]
    if (position < cumulative) return index + 1
  }
  return DROP_LEVEL_WEIGHTS.length
}
