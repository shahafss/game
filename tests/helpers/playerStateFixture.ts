import { applyServerState, clearState } from "@/composables/useGameState"
import { DEFAULT_HERO_ID, heroLevelFromXp } from "@/data/heroes.config"
import { DEFAULT_DIFFICULTY, DEFAULT_STAGE_ID } from "@/types/save"
import type { PlayerStateDto } from "@/types/api"

// Feature 007 T023: the one way specs put the player's state into the game. The state is
// server-owned, so a spec builds the DTO the server would answer with and applies it, the same
// way the game does after any response.

export interface PlayerStateOverrides extends Partial<Omit<PlayerStateDto, "heroProgression">> {
  /** XP per hero. The level is derived, as the server derives it. */
  heroXp?: Record<string, number>
  /** Full progression entries, for a spec that needs a level that doesn't match the XP. */
  heroProgression?: PlayerStateDto["heroProgression"]
}

// The client applies a state only when its version is higher than the last applied one (T069).
// Specs build and seed many states in a row, so each built state gets the next version unless a
// spec sets one: the state built last is the newest.
let lastBuiltVersion = 0

/** The starting state of a new account, with the given fields replaced. */
export const buildPlayerStateDto = (overrides: PlayerStateOverrides = {}): PlayerStateDto => {
  const { heroXp, heroProgression, ...rest } = overrides
  const derivedProgression: PlayerStateDto["heroProgression"] = {}
  for (const [heroId, xp] of Object.entries(heroXp ?? {})) {
    derivedProgression[heroId] = { xp, level: heroLevelFromXp(xp) }
  }
  return {
    gold: 0,
    diamonds: 0,
    rareScrolls: 0,
    // Feature 011 T005: PlayerStateDto gained the two stone balances.
    enhancementStones: 0,
    purityStones: 0,
    passivePoints: 0,
    highestWave: 0,
    selectedHeroId: DEFAULT_HERO_ID,
    selectedStageId: DEFAULT_STAGE_ID,
    selectedDifficulty: DEFAULT_DIFFICULTY,
    unlockedStages: [DEFAULT_STAGE_ID],
    heroProgression: heroProgression ?? derivedProgression,
    skillTree: {},
    inventory: [],
    heroEquipment: {},
    activeRunRef: null,
    hasProgress: false,
    version: ++lastBuiltVersion,
    ...rest,
  }
}

/** Builds the DTO, applies it as the game's state and returns it. */
export const seedPlayerState = (overrides: PlayerStateOverrides = {}): PlayerStateDto => {
  const dto = buildPlayerStateDto(overrides)
  applyServerState(dto)
  return dto
}

/**
 * Puts the game back to a new account's state (and drops any in-memory run snapshot). Specs call
 * it in `beforeEach`, because the game state is shared by every test in a file.
 */
export const resetPlayerState = (overrides: PlayerStateOverrides = {}): PlayerStateDto => {
  clearState()
  // Version 0, so a spec can seed or answer with any explicit version above it.
  return seedPlayerState({ version: 0, ...overrides })
}
