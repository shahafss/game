import type { Rng } from "@/data/rng"
import { stageLengthMs } from "@/data/stages.config"
import { ENEMY_START_STAGE, stageCountMultiplier } from "@/data/enemies.config"
import type { RegularArchetype } from "@/data/enemies.config"
import type { Difficulty } from "@/types/stages"

// Feature 015 T004 (research R3; FR-005, FR-006, FR-008, FR-017): the regular enemy stream as a
// closed-form schedule of stage time. Pure, so the game and the server share the same counts.

/** Regular enemies a second at the start of stage 1 on normal. */
export const BASE_SPAWN_RATE = 1.2
/** The rate grows linearly by this fraction of the base across the stage (x3 at the end). */
export const SPAWN_RATE_GROWTH = 2
/** Hard difficulty spawns this many times as many regular enemies as normal (FR-017). */
export const HARD_DENSITY = 2.5
/** The most enemies the director spawns in one frame. */
export const MAX_BATCH = 5

const MS_PER_SECOND = 1_000
/** Guards `floor` against a product that lands a hair below an integer. */
const FLOOR_EPSILON = 1e-6

export interface CompositionEntry {
  archetype: RegularArchetype
  weight: number
}

export const densityOf = (difficulty: Difficulty): number =>
  difficulty === "hard" ? HARD_DENSITY : 1

/** Enemies a second at stage time `stageTimeMs`. */
export const spawnRateAt = (
  stageNumber: number,
  difficulty: Difficulty,
  stageTimeMs: number
): number =>
  BASE_SPAWN_RATE *
  stageCountMultiplier(stageNumber) *
  densityOf(difficulty) *
  (1 + (SPAWN_RATE_GROWTH * stageTimeMs) / stageLengthMs(stageNumber))

/** Regular enemies scheduled up to stage time `stageTimeMs`; an integer that never falls with time. */
export const scheduledSpawnsBy = (
  stageNumber: number,
  difficulty: Difficulty,
  stageTimeMs: number
): number => {
  const seconds = stageTimeMs / MS_PER_SECOND
  const lengthSeconds = stageLengthMs(stageNumber) / MS_PER_SECOND
  const cumulative = seconds + (SPAWN_RATE_GROWTH * seconds * seconds) / (2 * lengthSeconds)
  return Math.floor(
    BASE_SPAWN_RATE * stageCountMultiplier(stageNumber) * densityOf(difficulty) * cumulative +
      FLOOR_EPSILON
  )
}

interface CompositionBand {
  fromMs: number
  entries: readonly CompositionEntry[]
}

/** Time bands of the mix: each band replaces the one before it (research R3). */
const COMPOSITION_BANDS: readonly CompositionBand[] = [
  { fromMs: 0, entries: [{ archetype: "grunt", weight: 100 }] },
  {
    fromMs: 60_000,
    entries: [
      { archetype: "grunt", weight: 70 },
      { archetype: "runner", weight: 30 },
    ],
  },
  {
    fromMs: 180_000,
    entries: [
      { archetype: "grunt", weight: 55 },
      { archetype: "runner", weight: 30 },
      { archetype: "brute", weight: 15 },
    ],
  },
  {
    fromMs: 360_000,
    entries: [
      { archetype: "grunt", weight: 40 },
      { archetype: "runner", weight: 30 },
      { archetype: "brute", weight: 20 },
      { archetype: "caster", weight: 10 },
    ],
  },
]

const bandIndexAt = (stageTimeMs: number): number => {
  let index = 0
  while (
    index + 1 < COMPOSITION_BANDS.length &&
    stageTimeMs >= COMPOSITION_BANDS[index + 1].fromMs
  ) {
    index += 1
  }
  return index
}

// Built once per (stage, band), so the hot path returns a shared frozen array. Keyed by number to
// avoid a string allocation on every call.
const compositionCache = new Map<number, readonly CompositionEntry[]>()

/**
 * The mix at stage time `stageTimeMs`, without the types that have not started on the stage. Never
 * holds an elite or a boss (FR-008). Returns a shared frozen array: callers must not change it.
 * `startStage` is the table of first stages by type; tests pass their own to check a type that
 * starts later (feature 016 adds real ones). A result for the default table is cached; one for
 * another table is built on each call.
 */
export const compositionAt = (
  stageNumber: number,
  stageTimeMs: number,
  startStage: Readonly<Record<RegularArchetype, number>> = ENEMY_START_STAGE
): readonly CompositionEntry[] => {
  const bandIndex = bandIndexAt(stageTimeMs)
  const isDefaultTable = startStage === ENEMY_START_STAGE
  const key = stageNumber * COMPOSITION_BANDS.length + bandIndex
  const cached = isDefaultTable ? compositionCache.get(key) : undefined
  if (cached) return cached
  const entries = Object.freeze(
    COMPOSITION_BANDS[bandIndex].entries.filter(
      (entry) => startStage[entry.archetype] <= stageNumber
    )
  )
  if (isDefaultTable) compositionCache.set(key, entries)
  return entries
}

/** Picks a type by weight with exactly one draw from `rng`. */
export const pickArchetype = (
  composition: readonly CompositionEntry[],
  rng: Rng
): RegularArchetype => {
  let totalWeight = 0
  for (let index = 0; index < composition.length; index++) totalWeight += composition[index].weight
  const draw = rng() * totalWeight
  let cumulative = 0
  for (let index = 0; index < composition.length; index++) {
    cumulative += composition[index].weight
    if (draw < cumulative) return composition[index].archetype
  }
  return composition[composition.length - 1].archetype
}
