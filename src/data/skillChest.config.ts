// Feature 028 (FR-020-FR-022; research R9): the boss skill chest. Start values for the play test.

/** The bosses that drop a skill chest (1 = the first boss, 2 = the second; the third drops none). */
export const SKILL_CHEST_BOSS_PHASES: readonly number[] = [1, 2]
/** How far from the boss's death spot the chest lands, in game px. */
export const SKILL_CHEST_OFFSET_PX = 48
/** The tint of the chest sprite. */
export const SKILL_CHEST_TINT = 0x7fe3ff
/** Chest sprites pooled for a run. */
export const SKILL_CHEST_POOL_SIZE = 2
