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
// Feature 041 T002 (research R3; FR-012, FR-013): the rate is piecewise linear between knots (a calm
// 0.7 a second for the first 30 s, 2 a second at 2:00) with today's full-stage total.

/** Hard difficulty spawns this many times as many regular enemies as normal (FR-017). */
export const HARD_DENSITY = 2.5
/** The most enemies the director spawns in one frame. */
export const MAX_BATCH = 5

const MS_PER_SECOND = 1_000
/** Guards `floor` against a product that lands a hair below an integer. */
const FLOOR_EPSILON = 1e-6

/**
 * Regular enemies over a full normal stage 1 (feature 041, FR-013): feature 015's
 * `1.2 x (900 + 2 x 900^2 / (2 x 900))`, kept so kill gold, the kill limits and gear per kill stay.
 */
export const FULL_STAGE_SPAWNS_STAGE_1 = 2160

/** Feature 041 (data-model "Arrival-rate knot"): the rate of stage 1 normal at a share of the stage. */
export interface SpawnRateKnot {
  /** Share of the stage length, 0 to 1. */
  fraction: number
  /** Regular enemies a second on stage 1 normal at that time. */
  rate: number
}

/** The knots before the last one; the last one's rate is derived from the stage total. */
const LEADING_KNOTS: readonly SpawnRateKnot[] = [
  { fraction: 0, rate: 0.7 },
  { fraction: 1 / 30, rate: 0.7 },
  { fraction: 2 / 15, rate: 2 },
]

/** Trapezoid area of the segment between two knots, in enemies a second x stage share. */
const segmentArea = (from: SpawnRateKnot, to: SpawnRateKnot): number =>
  ((from.rate + to.rate) / 2) * (to.fraction - from.fraction)

/**
 * The end rate (about 3.173): the rate at the stage length for which the three segments over
 * stage 1's length add up to `FULL_STAGE_SPAWNS_STAGE_1`. Computed once at module load.
 */
const endRate = (): number => {
  const lengthSeconds = stageLengthMs(1) / MS_PER_SECOND
  let leadingArea = 0
  for (let index = 1; index < LEADING_KNOTS.length; index++) {
    leadingArea += segmentArea(LEADING_KNOTS[index - 1], LEADING_KNOTS[index])
  }
  const last = LEADING_KNOTS[LEADING_KNOTS.length - 1]
  const lastShare = 1 - last.fraction
  return (2 * (FULL_STAGE_SPAWNS_STAGE_1 / lengthSeconds - leadingArea)) / lastShare - last.rate
}

/**
 * Feature 041 (research R3): the arrival rate of stage 1 normal, linear between knots: 0.7 a
 * second from 0:00 to 0:30, 2.0 at 2:00 and the derived end rate at the stage length. The knots
 * fall on whole seconds of a 900 s stage. Sorted by `fraction`, frozen.
 */
export const SPAWN_RATE_KNOTS: readonly SpawnRateKnot[] = Object.freeze(
  [...LEADING_KNOTS, { fraction: 1, rate: endRate() }].map((knot) => Object.freeze({ ...knot }))
)

const LAST_KNOT = SPAWN_RATE_KNOTS[SPAWN_RATE_KNOTS.length - 1]

/** The area under the knot rate from 0 to each knot, in enemies a second x stage share. */
const KNOT_AREAS: readonly number[] = Object.freeze(
  SPAWN_RATE_KNOTS.map((_, index) => {
    let area = 0
    for (let segment = 1; segment <= index; segment++) {
      area += segmentArea(SPAWN_RATE_KNOTS[segment - 1], SPAWN_RATE_KNOTS[segment])
    }
    return area
  })
)

export interface CompositionEntry {
  archetype: RegularArchetype
  weight: number
}

export const densityOf = (difficulty: Difficulty): number =>
  difficulty === "hard" ? HARD_DENSITY : 1

/** Index of the knot that starts the segment holding `fraction` (0 to the second-to-last). */
const segmentIndexOf = (fraction: number): number => {
  let index = 0
  while (index + 2 < SPAWN_RATE_KNOTS.length && fraction >= SPAWN_RATE_KNOTS[index + 1].fraction) {
    index += 1
  }
  return index
}

/** The knot rate at `fraction` of the stage, inside the segment that starts at knot `index`. */
const knotRateAt = (index: number, fraction: number): number => {
  const from = SPAWN_RATE_KNOTS[index]
  const to = SPAWN_RATE_KNOTS[index + 1]
  return (
    from.rate + ((to.rate - from.rate) * (fraction - from.fraction)) / (to.fraction - from.fraction)
  )
}

/**
 * Enemies a second at stage time `stageTimeMs` (feature 041, research R3): the knot rate (linear
 * between knots) x `stageCountMultiplier` x `densityOf`. Never falls as stage time grows; at and
 * past the stage length it is the end rate, before 0 the start rate. No allocation.
 */
export const spawnRateAt = (
  stageNumber: number,
  difficulty: Difficulty,
  stageTimeMs: number
): number => {
  const fraction = Math.max(0, stageTimeMs / stageLengthMs(stageNumber))
  const rate = fraction >= 1 ? LAST_KNOT.rate : knotRateAt(segmentIndexOf(fraction), fraction)
  return rate * stageCountMultiplier(stageNumber) * densityOf(difficulty)
}

/**
 * The area under the knot rate from 0 to `fraction` (0 or more), in enemies a second x stage
 * share: the knot areas before the segment plus the segment's trapezoid; past the stage length
 * the end rate goes on.
 */
const knotAreaTo = (fraction: number): number => {
  if (fraction >= 1) return KNOT_AREAS[KNOT_AREAS.length - 1] + LAST_KNOT.rate * (fraction - 1)
  const index = segmentIndexOf(fraction)
  const from = SPAWN_RATE_KNOTS[index]
  return (
    KNOT_AREAS[index] + ((from.rate + knotRateAt(index, fraction)) / 2) * (fraction - from.fraction)
  )
}

/**
 * Regular enemies scheduled up to stage time `stageTimeMs`; an integer that never falls with time
 * (feature 041, research R3): the floor of the closed-form integral of `spawnRateAt` from 0. Past
 * the stage length it keeps growing at the end rate; before 0 it is 0. No loop over seconds and no
 * allocation.
 */
export const scheduledSpawnsBy = (
  stageNumber: number,
  difficulty: Difficulty,
  stageTimeMs: number
): number => {
  const lengthMs = stageLengthMs(stageNumber)
  const area = knotAreaTo(Math.max(0, stageTimeMs / lengthMs))
  return Math.floor(
    stageCountMultiplier(stageNumber) * densityOf(difficulty) * (lengthMs / MS_PER_SECOND) * area +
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
