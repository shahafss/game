import { densityOf } from "@/data/spawnSchedule.rules"
import { bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { stageCountMultiplier } from "@/data/enemies.config"
import type { RegularArchetype } from "@/data/enemies.config"
import type { Difficulty } from "@/types/stages"

// Feature 015 T005 (research R4; FR-018..FR-021, FR-023): the timed events of a stage, generated
// by rule from the stage number and difficulty. Pure and deterministic, so the game and the
// server read the same timeline.

/** Open string union: feature 016 adds kinds through it (FR-019). */
export type TimelineEventKind = "rush" | "ring" | "swarm" | "miniBoss"

export interface TimelineEvent {
  kind: TimelineEventKind
  startMs: number
  /** Enemies of the event; 1 for a mini-boss. */
  count: number
  archetype: RegularArchetype | "elite" | "mix"
}

/** No event starts in the 20 s before a boss time, nor at it (FR-021). */
export const MINI_BOSS_QUIET_MS = 20_000
/**
 * Feature 041 (research R5, FR-015): the first mini-boss starts at 3:00 on every stage and
 * difficulty (it started at two thirds of the stage's interval, 1:00 on stage 1).
 */
export const FIRST_MINI_BOSS_MS = 180_000

const MS_PER_SECOND = 1_000
const SEGMENT_COUNT = 3
const MINI_BOSS_INTERVAL_STAGE_1_SEC = 90
const MINI_BOSS_INTERVAL_STAGE_50_SEC = 60
const LAST_STAGE = 50
/** A mini-boss that falls in a quiet window starts this long after the boss time. */
const MINI_BOSS_AFTER_BOSS_MS = 1_000
/** Segment k is this much bigger than segment 0 per step. */
const SEGMENT_SIZE_GROWTH = 0.5

interface EventPlacement {
  kind: Exclude<TimelineEventKind, "miniBoss">
  /** Position inside the 300 s segment, as a fraction. */
  fraction: number
  fromStage: number
  baseCount: number
  archetype: RegularArchetype | "mix"
}

const EVENT_PLACEMENTS: readonly EventPlacement[] = [
  { kind: "swarm", fraction: 0.25, fromStage: 1, baseCount: 24, archetype: "mix" },
  { kind: "rush", fraction: 0.45, fromStage: 1, baseCount: 16, archetype: "runner" },
  { kind: "ring", fraction: 0.75, fromStage: 1, baseCount: 20, archetype: "mix" },
  { kind: "swarm", fraction: 0.6, fromStage: 10, baseCount: 24, archetype: "mix" },
  { kind: "rush", fraction: 0.15, fromStage: 25, baseCount: 16, archetype: "runner" },
  { kind: "ring", fraction: 0.88, fromStage: 40, baseCount: 20, archetype: "mix" },
]

/** Seconds between mini-bosses: 90 on stage 1, 60 on stage 50. */
export const miniBossIntervalSec = (stageNumber: number): number =>
  Math.round(
    MINI_BOSS_INTERVAL_STAGE_1_SEC -
      ((MINI_BOSS_INTERVAL_STAGE_1_SEC - MINI_BOSS_INTERVAL_STAGE_50_SEC) * (stageNumber - 1)) /
        (LAST_STAGE - 1)
  )

const miniBossTimes = (stageNumber: number): number[] => {
  const intervalMs = miniBossIntervalSec(stageNumber) * MS_PER_SECOND
  const lastStartMs = stageLengthMs(stageNumber) - MINI_BOSS_QUIET_MS
  const bossTimes = bossTimesMs(stageNumber)
  const times: number[] = []
  let timeMs = FIRST_MINI_BOSS_MS
  while (timeMs < lastStartMs) {
    for (const bossTime of bossTimes) {
      if (timeMs >= bossTime - MINI_BOSS_QUIET_MS && timeMs <= bossTime) {
        timeMs = bossTime + MINI_BOSS_AFTER_BOSS_MS
        break
      }
    }
    if (timeMs >= lastStartMs) break
    times.push(timeMs)
    timeMs += intervalMs
  }
  return times
}

const buildTimeline = (stageNumber: number, difficulty: Difficulty): TimelineEvent[] => {
  const events: TimelineEvent[] = miniBossTimes(stageNumber).map((startMs) => ({
    kind: "miniBoss",
    startMs,
    count: 1,
    archetype: "elite",
  }))
  const segmentMs = stageLengthMs(stageNumber) / SEGMENT_COUNT
  const countMultiplier = stageCountMultiplier(stageNumber) * densityOf(difficulty)
  for (let segment = 0; segment < SEGMENT_COUNT; segment++) {
    for (const placement of EVENT_PLACEMENTS) {
      if (placement.fromStage > stageNumber) continue
      events.push({
        kind: placement.kind,
        startMs: Math.round(segment * segmentMs + placement.fraction * segmentMs),
        count: Math.round(
          placement.baseCount * countMultiplier * (1 + SEGMENT_SIZE_GROWTH * segment)
        ),
        archetype: placement.archetype,
      })
    }
  }
  return events.sort((first, second) => first.startMs - second.startMs)
}

// Keyed by number (stage * 2 + difficulty) to avoid a string allocation on every call.
const timelineCache = new Map<number, readonly TimelineEvent[]>()

/** The events of the stage sorted by start time. Memoized: the same array every call. */
export const stageTimeline = (
  stageNumber: number,
  difficulty: Difficulty
): readonly TimelineEvent[] => {
  const key = stageNumber * 2 + (difficulty === "hard" ? 1 : 0)
  const cached = timelineCache.get(key)
  if (cached) return cached
  const timeline = Object.freeze(
    buildTimeline(stageNumber, difficulty).map((event) => Object.freeze(event))
  )
  timelineCache.set(key, timeline)
  return timeline
}

/** Enemies of the non-mini-boss events that started at or before stage time `stageTimeMs`. */
export const eventEnemiesBy = (
  stageNumber: number,
  difficulty: Difficulty,
  stageTimeMs: number
): number => {
  let total = 0
  for (const event of stageTimeline(stageNumber, difficulty)) {
    if (event.startMs > stageTimeMs) break
    if (event.kind !== "miniBoss") total += event.count
  }
  return total
}

/** Mini-bosses that started at or before stage time `stageTimeMs`. */
export const miniBossesBy = (
  stageNumber: number,
  difficulty: Difficulty,
  stageTimeMs: number
): number => {
  let total = 0
  for (const event of stageTimeline(stageNumber, difficulty)) {
    if (event.startMs > stageTimeMs) break
    if (event.kind === "miniBoss") total += 1
  }
  return total
}
