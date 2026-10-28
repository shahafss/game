const BASE_WAVE_SECONDS = 22
const WAVE_SECONDS_PER_STAGE = 0.2
const MAX_WAVE_SECONDS = 30

/**
 * Seconds one wave takes on the stage (feature 013 FR-014): 22 s on stage 1, 30 s from stage 41.
 * Shared by the pacing tests and the hero XP rule (feature 014).
 */
export const waveSeconds = (stageNumber: number): number =>
  Math.min(MAX_WAVE_SECONDS, BASE_WAVE_SECONDS + WAVE_SECONDS_PER_STAGE * (stageNumber - 1))

/** Wave length on stage 1; the reference of the hero XP wave length factor. */
export const BASE_WAVE_LENGTH_SECONDS = BASE_WAVE_SECONDS
