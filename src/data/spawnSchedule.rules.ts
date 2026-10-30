import type { Rng } from "@/data/rng"
import { stageLengthMs } from "@/data/stages.config"
import { stageCountMultiplier } from "@/data/enemies.config"
import type { RegularArchetype } from "@/data/enemies.config"
import {
  FEATURED_SLOTS,
  FEATURED_WEIGHT,
  MEAN_SWARMER_GROUP,
  SWARMER_GROUP_MAX,
  SWARMER_GROUP_MIN,
} from "@/data/enemyTypes.config"
import { featuredTypes } from "@/data/featuredTypes.rules"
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

/**
 * Upper bound of the segments of one stage: the band starts and the entry minutes, merged. It sizes
 * the cache key, so a stage with more segments would collide with the next stage's keys.
 */
export const SEGMENTS = COMPOSITION_BANDS.length + FEATURED_SLOTS

// Sorted start times of the segments of a stage, built once per stage.
const segmentStartsCache = new Map<number, readonly number[]>()

const segmentStartsOf = (stageNumber: number): readonly number[] => {
  const cached = segmentStartsCache.get(stageNumber)
  if (cached) return cached
  const starts = new Set<number>(COMPOSITION_BANDS.map((band) => band.fromMs))
  for (const entry of featuredTypes(stageNumber)) starts.add(entry.entryMs)
  const sorted = Object.freeze([...starts].sort((first, second) => first - second))
  segmentStartsCache.set(stageNumber, sorted)
  return sorted
}

// Built once per (stage, segment), so the hot path returns a shared frozen array. Keyed by number
// to avoid a string allocation on every call.
const compositionCache = new Map<number, readonly CompositionEntry[]>()

/**
 * The mix at stage time `stageTimeMs` (research R4): the base band (grunt, runner, brute) plus every
 * featured type whose entry minute has come, with `FEATURED_WEIGHT`. Never holds an elite or a boss
 * (FR-008). Returns a shared frozen array: callers must not change it. No allocation on a hit.
 */
export const compositionAt = (
  stageNumber: number,
  stageTimeMs: number
): readonly CompositionEntry[] => {
  const segmentStarts = segmentStartsOf(stageNumber)
  let segment = 0
  while (segment + 1 < segmentStarts.length && stageTimeMs >= segmentStarts[segment + 1]) {
    segment += 1
  }
  const key = stageNumber * SEGMENTS + segment
  const cached = compositionCache.get(key)
  if (cached) return cached
  const segmentStart = segmentStarts[segment]
  const entries: CompositionEntry[] = COMPOSITION_BANDS[bandIndexAt(segmentStart)].entries.map(
    (entry) => ({ ...entry })
  )
  for (const featured of featuredTypes(stageNumber)) {
    if (featured.entryMs <= segmentStart) {
      entries.push({ archetype: featured.archetype, weight: FEATURED_WEIGHT[featured.archetype] })
    }
  }
  const frozen = Object.freeze(entries)
  compositionCache.set(key, frozen)
  return frozen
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

/** A swarmer group: 8 + floor(rng() * 5) enemies, exactly one draw (research R5). */
export const swarmerGroupSize = (rng: Rng): number =>
  SWARMER_GROUP_MIN + Math.floor(rng() * (SWARMER_GROUP_MAX - SWARMER_GROUP_MIN + 1))

/** Scheduled slots one stream draw fills: the mean group for a swarmer, else 1 (material budget only). */
export const slotsPerDraw = (archetype: RegularArchetype): number =>
  archetype === "swarmer" ? MEAN_SWARMER_GROUP : 1
