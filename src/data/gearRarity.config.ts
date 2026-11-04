// Gear rarity unlock bands by stage (feature 026, research R1; FR-001-FR-005). Values are those of
// data-model.md "Rarity band". The enemy-HP / reference-hero tier table lives in enemies.config.
import type { Rarity } from "@/types/item"

/** A band: from stage `first` the tier is the newest unlocked one; its share ramps up to `last`. */
export interface DropBand {
  readonly newest: Exclude<Rarity, "common" | "legendary">
  readonly first: number
  readonly last: number
}

/** The unlock bands; a stage above the last band's `last` uses it at full progress. */
export const DROP_BANDS: readonly DropBand[] = [
  { newest: "uncommon", first: 1, last: 14 },
  { newest: "rare", first: 15, last: 29 },
  { newest: "epic", first: 30, last: 50 },
]

/** The newest tier's share of the remainder on the first stage of its band (a kill). */
export const NEWEST_SHARE_START = 0.1

/** The newest tier's share of the remainder on the last stage of its band (a kill). */
export const NEWEST_SHARE_END = 0.6

/** Added to the newest tier's share by source. */
export const SOURCE_SHARE_BONUS = { kill: 0, mini: 0.15, boss: 0.3 } as const

/** A boss chest's early tier: the next tier up, on the last five stages of a band. */
export const EARLY_TIERS: readonly {
  readonly tier: Exclude<Rarity, "common" | "uncommon" | "legendary">
  readonly first: number
  readonly last: number
}[] = [
  { tier: "rare", first: 10, last: 14 },
  { tier: "epic", first: 25, last: 29 },
]

/** The early tier's share on its first stage. */
export const EARLY_SHARE_START = 0.02

/** The early tier's share grows by this much per stage (2 to 10%). */
export const EARLY_SHARE_STEP = 0.02

/** The first stage with a legendary chance (chests only; kills never drop one). */
export const LEGENDARY_ENTRY_STAGE = 41

/** The last stage of the legendary ramp; the share is held above it. */
export const LEGENDARY_LAST_STAGE = 50

/** The legendary share from stage 41 to stage 50 (linear), held beyond; kills have none. */
export const LEGENDARY_SHARE = {
  mini: [0.0005, 0.002],
  boss: [0.005, 0.02],
} as const

/** Each older tier is this fraction of the tier above it. */
export const OLDER_TIER_RATIO = 0.5

/** The chance that a dropped gear piece comes upgraded (+1 to +5), by source (research R3). */
export const DROP_UPGRADE_CHANCE = { kill: 0.3, mini: 0.5, boss: 0.8 } as const

/** Weights of +1, +2, +3, +4, +5 among the upgraded drops (16/8/4/2/1 over 31). */
export const DROP_LEVEL_WEIGHTS: readonly number[] = [16, 8, 4, 2, 1]
