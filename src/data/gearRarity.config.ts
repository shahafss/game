// Gear rarity bands by stage (feature 013, research R3; FR-008, FR-009, FR-010). Values are
// exactly those of data-model.md "Gear rarity bands".
import type { Rarity } from "@/types/item"

/** The first stage whose gear can be of a tier (legendary has its own constant below). */
export const RARITY_ENTRY_STAGE: Readonly<Record<Exclude<Rarity, "legendary">, number>> = {
  common: 1,
  uncommon: 8,
  rare: 15,
  epic: 30,
}

/** The first stage with a legendary chance (elites and chests; regular kills never drop one). */
export const LEGENDARY_ENTRY_STAGE = 41

/** The last stage of the epic band's ramp; the newest tier's share is held above it. */
export const BAND_LAST_STAGE = 50

/** The newest tier's share of a regular kill on the first stage of its band. */
export const BAND_SHARE_START = 0.1

/** The newest tier's share of a regular kill on the last stage of its band. */
export const BAND_SHARE_END = 0.9

/** Elites add this to the newest tier's share (capped at 1). */
export const ELITE_SHARE_BONUS = 0.3

/** The legendary share from stage 41 to stage 50 (linear), held beyond; regular kills have none. */
export const LEGENDARY_SHARE = {
  elite: [0.0005, 0.002],
  chest: [0.005, 0.02],
} as const

/** A boss chest's chance to hold an item for boss 1 (boss k is the k-th boss of the stage). */
export const CHEST_GEAR_CHANCE_FIRST = 0.25

/** Added to the chest gear chance for each boss after the first (boss 2, 3, ...). */
export const CHEST_GEAR_CHANCE_STEP = 0.25
