import { CRIT_CHANCE_CAP, DEFENSE_K } from "@/data/heroCombat.config"

// Feature 036: pure hero-combat rules (damage taken and the crit cap), shared by the run and the
// lobby stats panel. No Phaser, Vue or DOM, so the Unity port can reuse them as written.

/**
 * Damage the hero takes from one hit of `raw` damage with `defense`. A hit of 0 or less does
 * nothing; any other hit is reduced by `K / (K + defense)`, rounded, and always costs at least 1.
 * Negative Defense counts as 0.
 */
export const damageTaken = (raw: number, defense: number): number => {
  if (raw <= 0) return 0
  const keptShare = DEFENSE_K / (DEFENSE_K + Math.max(0, defense))
  return Math.max(1, Math.round(raw * keptShare))
}

/** Share of damage that `defense` removes (0 to just under 1); shown in the stats panel. */
export const damageTakenReduction = (defense: number): number =>
  1 - DEFENSE_K / (DEFENSE_K + Math.max(0, defense))

/**
 * The chance every crit roll uses: the crit chance kept between 0 and the cap. Crit damage is not
 * changed and nothing compensates the cap (spec FR-012).
 */
export const critRollChance = (critChance: number): number =>
  Math.min(CRIT_CHANCE_CAP, Math.max(0, critChance))
