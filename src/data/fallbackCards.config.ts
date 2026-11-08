// Feature 028 (FR-005, FR-020; research R10): what the fallback cards give. Start values for the
// play test. The gold amount is `goldForKill(FALLBACK_GOLD_BASE, stage, t, goldBonus)`, computed
// by RunScene when `onGoldGranted()` fires, so the time scale and the gold bonus apply as for a kill.

/** The share of max HP the heal fallback restores. */
export const FALLBACK_HEAL_SHARE = 0.3
/** The gold value of a gold fallback card before the time scale and the gold bonus. */
export const FALLBACK_GOLD_BASE = 40
