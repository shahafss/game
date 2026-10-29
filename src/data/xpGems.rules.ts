// Feature 015 T006 (research R11; FR-033): the colour of an XP gem by its XP value.

export type GemTier = "green" | "blue" | "gold"

/** Gems worth this much or more are blue. */
export const GEM_TIER_BLUE_MIN = 3
/** Gems worth this much or more are gold. */
export const GEM_TIER_GOLD_MIN = 5

export const gemTier = (xpValue: number): GemTier => {
  if (xpValue >= GEM_TIER_GOLD_MIN) return "gold"
  if (xpValue >= GEM_TIER_BLUE_MIN) return "blue"
  return "green"
}
