/**
 * The shape of one special skill (feature 027, contracts/special-skills.md "Skill classes").
 * `SpecialSkillSystem` owns the command, the cooldown and the time scale and builds only the
 * skill of the hero in the run.
 */
export interface SkillRunner {
  /** A cast. */
  start(): void
  /** Steps the skill's timeline by `deltaMs`. */
  update(deltaMs: number): void
  /** Back to idle: nothing pending, no damage, arrow or art after it. Safe to call more than once. */
  clear(): void
  /** `clear()`, then destroys what the skill built. */
  destroy(): void
}
