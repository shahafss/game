// Feature 015 T012 (research R9): the time-based frontier model shared by the gear scarcity check,
// the hero XP check and the pacing check (feature 013 T009/T015 built it on waves). Expected
// values, not random runs:
//   - 50% of the frontier runs are won; a lost run's death time is uniform over 0..L in 1-s steps
//     (the 900 steps k = 1..900, so the death at a boss time is a death in that boss fight),
//   - a won run is L of stage time plus 3 boss fights; a lost run counts the bosses passed before
//     death, and the fight it died in counts half (wall time and no chest),
//   - wall time = stage time + BOSS_FIGHT_MODEL_SECONDS per fight,
//   - kills = `maxRegularKillsBy` (every scheduled enemy dies, MODEL_KILL_SHARE) at the death
//     time, with half credit for the last 60 s,
//   - chests: the boss chests of the bosses killed and the small chests of the mini-bosses whose
//     start is before the death time - 30 s (a won run: all of them),
//   - 1 hour of play a day, normal difficulty unless stated,
//   - feature 026: a chest holds `expectedChestGear` gear pieces on average (1 + the gear slots),
//     rolled by its source's rarity odds; its materials are the expected slot materials.
import { gearRarityOdds } from "@/data/gearRarity.rules"
import { expectedChestGear, gearDropChance } from "@/data/loot.rules"
import { MAX_HERO_LEVEL, heroLevelFromXp, heroXpForRun } from "@/data/heroes.config"
import { BOSS_FIGHT_MODEL_SECONDS, MODEL_KILL_SHARE } from "@/data/pacing.config"
import { maxRegularKillsBy } from "@/data/runLimits"
import { compositionAt, scheduledSpawnsBy, slotsPerDraw } from "@/data/spawnSchedule.rules"
import { BOSS_COUNT, bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { stageTimeline } from "@/data/timeline.rules"
import type { KillMaterialArchetype, RegularArchetype } from "@/data/enemies.config"
import {
  chestSlotMaterialChances,
  expectedExtraSlots,
  materialDropChance,
  materialDropScales,
} from "@/data/materialDrops.rules"
import type { DropMaterialKind } from "@/types/material"
import { RARITIES } from "@/types/item"
import type { Rarity } from "@/types/item"
import type { Difficulty } from "@/types/stages"

export const WIN_RATE = 0.5
/**
 * Feature 016 T019 (spec clarification, Phase B): the win rate of the FR-024 hero level model. A
 * player is assumed to win a stage on the first try 80% of the time. The frontier model's own
 * WIN_RATE (material, gear and XP pacing) stays 0.5.
 */
export const FIRST_WIN_RATE = 0.8
export const HOURS_PER_DAY = 1

const MS_PER_SECOND = 1_000
const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 3_600
/** The last 60 s before a death earn half credit for kills. */
const HALF_CREDIT_WINDOW_MS = 60_000
/** A mini-boss must have started this long before the death to have been killed. */
const MINI_BOSS_KILL_DELAY_MS = 30_000
const KINDS: readonly DropMaterialKind[] = ["scroll", "stone", "purity"]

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
  /** Expected gear items by tier (kills, small chests and boss chests). */
  items: TierCounts
  minutes: number
}

/** How a frontier run ended, and the probability of that. */
export interface RunEnd {
  won: boolean
  /** Stage time at the end of the run, ms. */
  stageTimeMs: number
  bossesKilled: number
  /** True when the run died in a boss fight (the fight counts half of its wall time). */
  diedInFight: boolean
  /** Probability of this end among the frontier runs. */
  weight: number
}

/** The wall seconds of a run: the stage time plus its boss fights. */
export const wallSecondsOfEnd = (end: RunEnd): number =>
  end.stageTimeMs / MS_PER_SECOND +
  BOSS_FIGHT_MODEL_SECONDS * (end.bossesKilled + (end.diedInFight ? 0.5 : 0))

const endMemo = new Map<number, readonly RunEnd[]>()

/** The ends of the frontier runs of the stage: one won end and the lost ends at k = 1..L/1 s. */
export const runEnds = (stageNumber: number): readonly RunEnd[] => {
  const cached = endMemo.get(stageNumber)
  if (cached) return cached
  const length = stageLengthMs(stageNumber)
  const bossTimes = bossTimesMs(stageNumber)
  const ends: RunEnd[] = [
    {
      won: true,
      stageTimeMs: length,
      bossesKilled: BOSS_COUNT,
      diedInFight: false,
      weight: WIN_RATE,
    },
  ]
  const steps = length / MS_PER_SECOND
  for (let step = 1; step <= steps; step++) {
    const deathMs = step * MS_PER_SECOND
    const fightIndex = bossTimes.indexOf(deathMs)
    ends.push({
      won: false,
      stageTimeMs: deathMs,
      bossesKilled:
        fightIndex >= 0 ? fightIndex : bossTimes.filter((bossTime) => bossTime < deathMs).length,
      diedInFight: fightIndex >= 0,
      weight: (1 - WIN_RATE) / steps,
    })
  }
  endMemo.set(stageNumber, ends)
  return ends
}

/** Kills of the run with half credit for the last minute before a death. */
const killCredit = (stageNumber: number, difficulty: Difficulty, end: RunEnd): number => {
  const kills = maxRegularKillsBy(stageNumber, difficulty, end.stageTimeMs)
  if (end.won) return kills * MODEL_KILL_SHARE
  const before = maxRegularKillsBy(
    stageNumber,
    difficulty,
    Math.max(0, end.stageTimeMs - HALF_CREDIT_WINDOW_MS)
  )
  return (before + 0.5 * (kills - before)) * MODEL_KILL_SHARE
}

/** The start times of the mini-bosses whose small chests the run opened. */
const miniChestStarts = (stageNumber: number, difficulty: Difficulty, end: RunEnd): number[] =>
  stageTimeline(stageNumber, difficulty)
    .filter(
      (event) =>
        event.kind === "miniBoss" &&
        (end.won || event.startMs < end.stageTimeMs - MINI_BOSS_KILL_DELAY_MS)
    )
    .map((event) => event.startMs)

/** Expected gear of one run end, by tier. */
const gearOfEnd = (stageNumber: number, difficulty: Difficulty, end: RunEnd): TierCounts => {
  const items = emptyTierCounts()
  const killOdds = gearRarityOdds("kill", stageNumber)
  const miniOdds = gearRarityOdds("mini", stageNumber)
  const bossOdds = gearRarityOdds("boss", stageNumber)
  const killItems =
    killCredit(stageNumber, difficulty, end) * gearDropChance(difficulty, stageNumber)
  // feature 026: the chests are the same on both difficulties (they read the normal scale)
  let miniItems = 0
  for (const startMs of miniChestStarts(stageNumber, difficulty, end)) {
    miniItems += expectedChestGear({ kind: "mini" }, stageNumber, startMs)
  }
  let chestItems = 0
  const bossTimes = bossTimesMs(stageNumber)
  for (let bossIndex = 1; bossIndex <= end.bossesKilled; bossIndex++) {
    chestItems += expectedChestGear(
      { kind: "boss", bossIndex },
      stageNumber,
      bossTimes[bossIndex - 1]
    )
  }
  for (const rarity of RARITIES) {
    items[rarity] =
      killItems * killOdds[rarity] + miniItems * miniOdds[rarity] + chestItems * bossOdds[rarity]
  }
  return items
}

const toExpectation = (
  stageNumber: number,
  difficulty: Difficulty,
  ends: readonly RunEnd[]
): RunExpectation => {
  const items = emptyTierCounts()
  let seconds = 0
  for (const end of ends) {
    const gear = gearOfEnd(stageNumber, difficulty, end)
    for (const rarity of RARITIES) items[rarity] += end.weight * gear[rarity]
    seconds += end.weight * wallSecondsOfEnd(end)
  }
  return { items, minutes: seconds / SECONDS_PER_MINUTE }
}

/** A run won to the end (weight 1): every kill, every small chest and every boss chest. */
export const wonRun = (stageNumber: number, difficulty: Difficulty = "normal"): RunExpectation =>
  toExpectation(stageNumber, difficulty, [{ ...runEnds(stageNumber)[0], weight: 1 }])

/** A run lost at stage time `deathTimeMs` (a whole second, 1..L), weight 1. */
export const lostRun = (
  stageNumber: number,
  deathTimeMs: number,
  difficulty: Difficulty = "normal"
): RunExpectation => {
  const end = runEnds(stageNumber).find(
    (candidate) => !candidate.won && candidate.stageTimeMs === deathTimeMs
  )
  if (!end) throw new Error(`No lost end at ${deathTimeMs} ms`)
  return toExpectation(stageNumber, difficulty, [{ ...end, weight: 1 }])
}

/** The expected run on the frontier: a win with WIN_RATE, else a lost run with a uniform death time. */
export const averageRun = (
  stageNumber: number,
  difficulty: Difficulty = "normal"
): RunExpectation => toExpectation(stageNumber, difficulty, runEnds(stageNumber))

/** Expected gear items per hour of frontier play, by tier. */
export const gearPerHour = (stageNumber: number): TierCounts => {
  const run = averageRun(stageNumber)
  const perHour = emptyTierCounts()
  for (const rarity of RARITIES)
    perHour[rarity] = (run.items[rarity] * SECONDS_PER_MINUTE) / run.minutes
  return perHour
}

// ─── Materials ───────────────────────────────────────────────────────────────────────────────

const cumulativeCache = new Map<string, Float64Array>()

/**
 * `cumulative[j]` = the expected drops of a kind from the kills of the first j seconds of a
 * normal run at full rate: the stream (at the middle of each second) and the events that start
 * in the second.
 */
const cumulativeKillDrops = (kind: DropMaterialKind, stageNumber: number): Float64Array => {
  const key = `${kind}:${stageNumber}`
  const cached = cumulativeCache.get(key)
  if (cached) return cached
  const scales = materialDropScales(stageNumber, "normal", 1)
  const seconds = stageLengthMs(stageNumber) / MS_PER_SECOND
  const cumulative = new Float64Array(seconds + 1)
  const timeline = stageTimeline(stageNumber, "normal").filter((event) => event.kind !== "miniBoss")
  // Feature 016 T014 (research R5): a stream draw fills `slotsPerDraw` scheduled slots, so the
  // stream weighs each type by weight x slots; an event enemy is one draw (factor 1).
  const dropsOf = (
    composition: readonly { archetype: KillMaterialArchetype; weight: number }[],
    t: number,
    isStream: boolean
  ): number => {
    const slotWeightOf = (entry: { archetype: KillMaterialArchetype; weight: number }): number =>
      isStream ? entry.weight * slotsPerDraw(entry.archetype as RegularArchetype) : entry.weight
    const totalWeight = composition.reduce((sum, entry) => sum + slotWeightOf(entry), 0)
    let perEnemy = 0
    for (const entry of composition) {
      perEnemy +=
        (slotWeightOf(entry) / totalWeight) *
        materialDropChance(scales, kind, entry.archetype, t, stageNumber)
    }
    return perEnemy
  }
  for (let second = 0; second < seconds; second++) {
    const from = second * MS_PER_SECOND
    const to = from + MS_PER_SECOND
    const spawned =
      scheduledSpawnsBy(stageNumber, "normal", to) - scheduledSpawnsBy(stageNumber, "normal", from)
    let drops =
      spawned *
      dropsOf(compositionAt(stageNumber, from + MS_PER_SECOND / 2), from + MS_PER_SECOND / 2, true)
    for (const event of timeline) {
      if (event.startMs < from || event.startMs >= to) continue
      const mix =
        event.archetype === "mix"
          ? compositionAt(stageNumber, event.startMs)
          : [{ archetype: event.archetype as KillMaterialArchetype, weight: 1 }]
      drops += event.count * dropsOf(mix, event.startMs, false)
    }
    cumulative[second + 1] = cumulative[second] + drops
  }
  cumulativeCache.set(key, cumulative)
  return cumulative
}

/** Expected drops of a kind of one normal run end at full rate (kills, small chests, boss chests). */
const materialsOfEnd = (kind: DropMaterialKind, stageNumber: number, end: RunEnd): number => {
  const cumulative = cumulativeKillDrops(kind, stageNumber)
  const endSecond = end.stageTimeMs / MS_PER_SECOND
  let total: number
  if (end.won) {
    total = cumulative[endSecond] * MODEL_KILL_SHARE
  } else {
    const windowStart = Math.max(0, endSecond - HALF_CREDIT_WINDOW_MS / MS_PER_SECOND)
    total =
      (cumulative[windowStart] + 0.5 * (cumulative[endSecond] - cumulative[windowStart])) *
      MODEL_KILL_SHARE
  }
  // feature 026: a chest's extra slots (expected 0.38 / 0.65 / 0.95 / 1.25) each hold the kind at
  // the slot chance, at full rate
  for (const startMs of miniChestStarts(stageNumber, "normal", end)) {
    total +=
      expectedExtraSlots({ kind: "mini" }) *
      chestSlotMaterialChances("mini", stageNumber, startMs)[kind]
  }
  const bossTimes = bossTimesMs(stageNumber)
  for (let bossIndex = 1; bossIndex <= end.bossesKilled; bossIndex++) {
    total +=
      expectedExtraSlots({ kind: "boss", bossIndex }) *
      chestSlotMaterialChances("boss", stageNumber, bossTimes[bossIndex - 1])[kind]
  }
  return total
}

/** Drops of a kind of a normal run won to the end. */
export const wonMaterials = (kind: DropMaterialKind, stageNumber: number): number =>
  materialsOfEnd(kind, stageNumber, runEnds(stageNumber)[0])

/** Scrolls (all ranks) of a normal run won to the end. */
export const wonScrolls = (stageNumber: number): number => wonMaterials("scroll", stageNumber)

/** Expected drops of a material kind per hour of frontier play on a normal stage at full rate. */
export const materialsPerHour = (kind: DropMaterialKind, stageNumber: number): number => {
  let total = 0
  let seconds = 0
  for (const end of runEnds(stageNumber)) {
    total += end.weight * materialsOfEnd(kind, stageNumber, end)
    seconds += end.weight * wallSecondsOfEnd(end)
  }
  return (total * SECONDS_PER_HOUR) / seconds
}

/** Expected scrolls (all ranks) per hour of frontier play on a normal stage at full rate. */
export const scrollsPerHour = (stageNumber: number): number =>
  materialsPerHour("scroll", stageNumber)

export const MATERIAL_KINDS = KINDS

/** Hero XP per hour of frontier play: XP of the stage time played, a win doubled, per wall hour. */
export const heroXpPerHour = (stageNumber: number): number => {
  let xp = 0
  let seconds = 0
  for (const end of runEnds(stageNumber)) {
    xp += end.weight * heroXpForRun(end.stageTimeMs, end.won)
    seconds += end.weight * wallSecondsOfEnd(end)
  }
  return (xp * SECONDS_PER_HOUR) / seconds
}

// ─── Band-geared hero level (feature 016, FR-024) ───────────────────────────────────────────

const hoursMemo = new Map<number, number>()

/**
 * Expected wall hours a player spends on a stage up to its first win at `FIRST_WIN_RATE`:
 * (1 / rate - 1) lost runs of mean wall time, then the won run.
 */
export const hoursOnStage = (stageNumber: number): number => {
  const cached = hoursMemo.get(stageNumber)
  if (cached !== undefined) return cached
  const ends = runEnds(stageNumber)
  let lostSeconds = 0
  let lostCount = 0
  let wonSeconds = 0
  for (const end of ends) {
    if (end.won) {
      wonSeconds = wallSecondsOfEnd(end)
    } else {
      lostSeconds += wallSecondsOfEnd(end)
      lostCount++
    }
  }
  const meanLostSeconds = lostCount > 0 ? lostSeconds / lostCount : 0
  const hours = ((1 / FIRST_WIN_RATE - 1) * meanLostSeconds + wonSeconds) / SECONDS_PER_HOUR
  hoursMemo.set(stageNumber, hours)
  return hours
}

/**
 * The hero level a player has on first reaching a stage: the hero XP of the hours on the earlier
 * stages (at that stage's XP per hour), as a level, capped at the maximum.
 */
export const bandGearedLevel = (stageNumber: number): number => {
  let xp = 0
  for (let earlier = 1; earlier < stageNumber; earlier++) {
    xp += hoursOnStage(earlier) * heroXpPerHour(earlier)
  }
  return Math.min(MAX_HERO_LEVEL, heroLevelFromXp(xp))
}

// ─── Boss chest gold and diamonds ────────────────────────────────────────────────────────────

/** Mean of max(1, floor(0.5 x tier + 3 u)) for u uniform in [0, 1): a boss chest's diamonds. */
const meanChestDiamonds = (chestTier: number): number => {
  const steps = 3000
  let sum = 0
  for (let step = 0; step < steps; step++) {
    sum += Math.max(1, Math.floor(chestTier * 0.5 + (3 * (step + 0.5)) / steps))
  }
  return sum / steps
}

/** Mean chest gold: round(3 x (20 + 8 x tier + 20 u)) with u uniform has mean 3 x (30 + 8 x tier). */
const meanChestGold = (chestTier: number): number => 3 * (30 + 8 * chestTier)

/** Boss k's chest scales like the old chest of wave 10k (BOSS_CHEST_TIER_STEP). */
const CHEST_TIER_STEP = 10

/**
 * Boss-chest gold and diamonds per hour of frontier play (information only, plan review W5):
 * the chest of every boss killed, on the frontier model's run ends.
 */
export const chestRewardsPerHour = (
  stageNumber: number,
  _difficulty: Difficulty = "normal"
): { gold: number; diamonds: number } => {
  let gold = 0
  let diamonds = 0
  let seconds = 0
  for (const end of runEnds(stageNumber)) {
    for (let bossIndex = 1; bossIndex <= end.bossesKilled; bossIndex++) {
      gold += end.weight * meanChestGold(CHEST_TIER_STEP * bossIndex)
      diamonds += end.weight * meanChestDiamonds(CHEST_TIER_STEP * bossIndex)
    }
    seconds += end.weight * wallSecondsOfEnd(end)
  }
  return {
    gold: (gold * SECONDS_PER_HOUR) / seconds,
    diamonds: (diamonds * SECONDS_PER_HOUR) / seconds,
  }
}
