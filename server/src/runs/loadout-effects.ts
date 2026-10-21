import type { RunEffects } from "@/types/character"
import { NO_RUN_EFFECTS } from "@/types/character"
import type { StoredLoadout } from "../db/schema"

/**
 * The effects stored with a run. Rows written before feature 011 have none: they read as no
 * effects, so every server reader of a run's loadout goes through here (never `loadout.effects`).
 */
export const loadoutEffects = (run: { loadout: StoredLoadout }): RunEffects =>
  run.loadout.effects ?? NO_RUN_EFFECTS
