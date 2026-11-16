// Feature 036: pure readiness rule for the basic attacks. No Phaser, Vue or DOM, so the Unity port
// can reuse it as written.

/**
 * The cooldown accumulator after the system tried to attack with a ready weapon.
 * Attacked: one cooldown is spent and the carry is capped at one cooldown, so a long pause cannot
 * fire a burst. Not attacked: a ready attack with no target stays ready, at most one attack is held
 * (feature 036, FR-017, FR-019).
 */
export const cooldownAfterAttempt = (
  accMs: number,
  effectiveMs: number,
  attacked: boolean
): number => (attacked ? Math.min(accMs - effectiveMs, effectiveMs) : Math.min(accMs, effectiveMs))
