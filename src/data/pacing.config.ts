// Pacing model constants (feature 015, research R9). Used by the pacing tests only; the game does
// not read them.

/** Wall seconds one boss fight takes in the pacing model (stage time stops during a fight). */
export const BOSS_FIGHT_MODEL_SECONDS = 45

/**
 * Share of the scheduled enemies the pacing model assumes die (research R9, plan review round 2).
 * In play, enemies alive at a boss minute vanish and spawns are skipped while the cap is full, so
 * real kills can come out below the model; the Phase D play-test compares and adjusts if needed.
 */
export const MODEL_KILL_SHARE = 1
