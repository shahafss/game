import { ENEMY_START_STAGE, SPECIAL_ARCHETYPES } from "@/data/enemies.config"
import type { RegularArchetype, SpecialArchetype } from "@/data/enemies.config"
import { ENTRY_MINUTE_DEBUT, ENTRY_MINUTE_FLOOR, FEATURED_SLOTS } from "@/data/enemyTypes.config"

// Feature 016 T011 (research R4; FR-011-FR-013, FR-015): which special types a stage features and
// from which minute. Pure and memoized: the stage number alone decides (FR-012), so the game and
// the server read the same mix.

const MS_PER_MINUTE = 60_000

export interface FeaturedType {
  archetype: SpecialArchetype
  entryMs: number
}

const featuredCache = new Map<number, readonly FeaturedType[]>()
const entriesCache = new Map<number, readonly FeaturedType[]>()

const entryMsOf = (stageNumber: number, archetype: SpecialArchetype): number =>
  MS_PER_MINUTE *
  Math.max(
    ENTRY_MINUTE_FLOOR,
    ENTRY_MINUTE_DEBUT - (stageNumber - ENEMY_START_STAGE[archetype])
  )

const buildFeatured = (stageNumber: number): readonly FeaturedType[] => {
  const unlocked = SPECIAL_ARCHETYPES.filter(
    (archetype) => ENEMY_START_STAGE[archetype] <= stageNumber
  )
  let chosen: SpecialArchetype[]
  if (unlocked.length <= FEATURED_SLOTS) {
    chosen = unlocked
  } else {
    const debut = unlocked.find((archetype) => ENEMY_START_STAGE[archetype] === stageNumber)
    const others = unlocked.filter((archetype) => archetype !== debut)
    const picked = new Set<SpecialArchetype>()
    if (debut) picked.add(debut)
    for (
      let offset = 0;
      picked.size < FEATURED_SLOTS && offset < others.length;
      offset++
    ) {
      picked.add(others[(stageNumber + offset) % others.length])
    }
    // Back to start-stage order.
    chosen = unlocked.filter((archetype) => picked.has(archetype))
  }
  return Object.freeze(
    chosen.map((archetype) =>
      Object.freeze({ archetype, entryMs: entryMsOf(stageNumber, archetype) })
    )
  )
}

/** At most FEATURED_SLOTS types, in start-stage order; the same frozen array per stage. */
export const featuredTypes = (stageNumber: number): readonly FeaturedType[] => {
  const cached = featuredCache.get(stageNumber)
  if (cached) return cached
  const built = buildFeatured(stageNumber)
  featuredCache.set(stageNumber, built)
  return built
}

/** The featured types sorted by entry minute, ties in start-stage order. Memoized. */
export const featuredEntries = (stageNumber: number): readonly FeaturedType[] => {
  const cached = entriesCache.get(stageNumber)
  if (cached) return cached
  // Array.prototype.sort is stable, so ties keep the start-stage order of `featuredTypes`.
  const sorted = Object.freeze(
    [...featuredTypes(stageNumber)].sort((first, second) => first.entryMs - second.entryMs)
  )
  entriesCache.set(stageNumber, sorted)
  return sorted
}

/** grunt, runner and brute: always true; a special type: featured on the stage and `t >= entryMs`. */
export const isTypeActive = (
  stageNumber: number,
  archetype: RegularArchetype,
  stageTimeMs: number
): boolean => {
  if (ENEMY_START_STAGE[archetype] === 1) return true
  const featured = featuredTypes(stageNumber)
  for (let index = 0; index < featured.length; index++) {
    if (featured[index].archetype === archetype) return stageTimeMs >= featured[index].entryMs
  }
  return false
}

/**
 * The type the next stream draw must be when `forcedCount` entries were forced so far, or null
 * (FR-013: the first spawn of a featured type is guaranteed).
 */
export const forcedTypeAt = (
  stageNumber: number,
  stageTimeMs: number,
  forcedCount: number
): SpecialArchetype | null => {
  const entries = featuredEntries(stageNumber)
  if (forcedCount >= entries.length) return null
  const entry = entries[forcedCount]
  return stageTimeMs >= entry.entryMs ? entry.archetype : null
}
