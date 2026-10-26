// Feature 013 T009: the frontier model shared by the gear scarcity check (T009) and the pacing
// check (T015). Expected values, not random runs (see the "Simulation model" in tasks.md):
//   - wave length per stage min(30, 22 + 0.2 x (s - 1)) seconds (FR-014),
//   - 50% of the frontier runs are won, a lost run's death wave is uniform over 1..waveCount, the
//     death wave's kills count half and its boss chests not at all,
//   - 1 hour of play a day, normal difficulty unless stated,
//   - quantities exactly as `stageWaveTable` returns them (already rounded); an archetype's share
//     of a wave is its composition weight / the sum of weights (unrounded),
//   - a boss chest holds `chestGearChance(wave)` items on average, one chest per boss,
//   - a hard wave takes the same time as a normal one on that stage.
import { chestGearChance, gearRarityOdds } from "@/data/gearRarity.rules"
import { gearDropChance } from "@/data/loot.rules"
import {
  chestMaterialChance,
  materialDropChance,
  materialDropScales,
  stageWaveTable,
} from "@/data/materialDrops.rules"
import { RARITIES } from "@/types/item"
import type { Rarity } from "@/types/item"
import type { Difficulty } from "@/types/stages"

export const WIN_RATE = 0.5
export const HOURS_PER_DAY = 1
const BASE_WAVE_SECONDS = 22
const WAVE_SECONDS_PER_STAGE = 0.2
const MAX_WAVE_SECONDS = 30

/** Seconds one wave takes on the stage (FR-014): 22 s on stage 1, 30 s from stage 41. */
export const waveSeconds = (stageNumber: number): number =>
  Math.min(MAX_WAVE_SECONDS, BASE_WAVE_SECONDS + WAVE_SECONDS_PER_STAGE * (stageNumber - 1))

export type TierCounts = Record<Rarity, number>

export const emptyTierCounts = (): TierCounts => ({
  common: 0,
  uncommon: 0,
  rare: 0,
  epic: 0,
  legendary: 0,
})

export const totalOf = (counts: TierCounts): number =>
  RARITIES.reduce((sum, rarity) => sum + counts[rarity], 0)

export interface RunExpectation {
  /** Expected gear items by tier (kills and boss chests). */
  items: TierCounts
  minutes: number
}

/**
 * Expected gear of the first `fullWaves` waves of a run of the stage, plus half of the kills of
 * wave `deathWave` when it is not null (the death wave; its chests never count).
 */
const gearOfWaves = (
  stageNumber: number,
  difficulty: Difficulty,
  fullWaves: number,
  deathWave: number | null
): TierCounts => {
  const items = emptyTierCounts()
  const chestOdds = gearRarityOdds("chest", stageNumber)
  for (const definition of stageWaveTable(`stage_${stageNumber}`, difficulty)) {
    const isDeathWave = deathWave !== null && definition.wave === deathWave
    if (definition.wave > fullWaves && !isDeathWave) continue
    const killShare = isDeathWave ? 0.5 : 1
    const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of definition.composition) {
      const isElite = entry.archetype === "elite"
      const odds = gearRarityOdds(isElite ? "elite" : "regular", stageNumber)
      const itemsOfEntry =
        definition.quantity *
        (entry.weight / totalWeight) *
        killShare *
        gearDropChance(isElite, difficulty, stageNumber)
      for (const rarity of RARITIES) items[rarity] += itemsOfEntry * odds[rarity]
    }
    if (!isDeathWave) {
      const chestItems = definition.bossCount * chestGearChance(definition.wave)
      for (const rarity of RARITIES) items[rarity] += chestItems * chestOdds[rarity]
    }
  }
  return items
}

/** A run won to the end: every kill and every boss chest. */
export const wonRun = (stageNumber: number, difficulty: Difficulty = "normal"): RunExpectation => {
  const waveCount = stageWaveTable(`stage_${stageNumber}`, difficulty).length
  return {
    items: gearOfWaves(stageNumber, difficulty, waveCount, null),
    minutes: (waveCount * waveSeconds(stageNumber)) / 60,
  }
}

/** A run lost in `deathWave`: the waves before it in full, the death wave's kills counted half. */
export const lostRun = (
  stageNumber: number,
  deathWave: number,
  difficulty: Difficulty = "normal"
): RunExpectation => ({
  items: gearOfWaves(stageNumber, difficulty, deathWave - 1, deathWave),
  minutes: ((deathWave - 0.5) * waveSeconds(stageNumber)) / 60,
})

/** The expected run on the frontier: a win with WIN_RATE, else a lost run with a uniform death wave. */
export const averageRun = (
  stageNumber: number,
  difficulty: Difficulty = "normal"
): RunExpectation => {
  const waveCount = stageWaveTable(`stage_${stageNumber}`, difficulty).length
  const won = wonRun(stageNumber, difficulty)
  const items = emptyTierCounts()
  let minutes = WIN_RATE * won.minutes
  for (const rarity of RARITIES) items[rarity] = WIN_RATE * won.items[rarity]
  for (let deathWave = 1; deathWave <= waveCount; deathWave++) {
    const lost = lostRun(stageNumber, deathWave, difficulty)
    const weight = (1 - WIN_RATE) / waveCount
    minutes += weight * lost.minutes
    for (const rarity of RARITIES) items[rarity] += weight * lost.items[rarity]
  }
  return { items, minutes }
}

/** Expected gear items per hour of frontier play, by tier. */
export const gearPerHour = (stageNumber: number): TierCounts => {
  const run = averageRun(stageNumber)
  const perHour = emptyTierCounts()
  for (const rarity of RARITIES) perHour[rarity] = (run.items[rarity] * 60) / run.minutes
  return perHour
}

/**
 * Expected scrolls (all ranks) of the first `fullWaves` waves of a normal run at full rate, plus
 * half of the kills of `deathWave` (its chests never count). T015: the pacing check.
 */
const scrollsOfWaves = (
  stageNumber: number,
  fullWaves: number,
  deathWave: number | null
): number => {
  const table = stageWaveTable(`stage_${stageNumber}`, "normal")
  const scales = materialDropScales(stageNumber, table, "normal", 1)
  let scrolls = 0
  for (const definition of table) {
    const isDeathWave = deathWave !== null && definition.wave === deathWave
    if (definition.wave > fullWaves && !isDeathWave) continue
    const killShare = isDeathWave ? 0.5 : 1
    const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of definition.composition) {
      scrolls +=
        definition.quantity *
        (entry.weight / totalWeight) *
        killShare *
        materialDropChance(scales, "scroll", entry.archetype, definition.wave)
    }
    if (!isDeathWave) {
      scrolls +=
        definition.bossCount *
        chestMaterialChance(scales, "scroll", definition.wave, definition.bossCount)
    }
  }
  return scrolls
}

/** Scrolls (all ranks) of a normal run won to the end. */
export const wonScrolls = (stageNumber: number): number =>
  scrollsOfWaves(stageNumber, stageWaveTable(`stage_${stageNumber}`, "normal").length, null)

/** Expected scrolls (all ranks) per hour of frontier play on a normal stage at full rate. */
export const scrollsPerHour = (stageNumber: number): number => {
  const waveCount = stageWaveTable(`stage_${stageNumber}`, "normal").length
  let scrolls = WIN_RATE * wonScrolls(stageNumber)
  for (let deathWave = 1; deathWave <= waveCount; deathWave++) {
    scrolls += ((1 - WIN_RATE) / waveCount) * scrollsOfWaves(stageNumber, deathWave - 1, deathWave)
  }
  return (scrolls * 60) / averageRun(stageNumber).minutes
}
