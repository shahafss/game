import { describe, it, expect, vi } from "vitest"
import {
  RUN_XP_BASE,
  RUN_XP_EARLY_LEVELS,
  RUN_XP_EARLY_STEP,
  RUN_XP_STEP,
  baseXpRequired,
  carriedXp,
  isLevelUpDue,
  runXpRequired,
  stageXpScale,
} from "@/data/runLevel.rules"
import { ENEMY_ARCHETYPE_STATS } from "@/data/enemies.config"
import { compositionAt, scheduledSpawnsBy, slotsPerDraw } from "@/data/spawnSchedule.rules"
import type * as SpawnScheduleModule from "@/data/spawnSchedule.rules"

// The real schedule, wrapped in a spy so a test can see whether a rule did the work again.
vi.mock("@/data/spawnSchedule.rules", async (importOriginal) => {
  const actual = await importOriginal<typeof SpawnScheduleModule>()
  return { ...actual, scheduledSpawnsBy: vi.fn(actual.scheduledSpawnsBy) }
})
import { bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { stageTimeline } from "@/data/timeline.rules"
import type { Difficulty } from "@/types/stages"

// Feature 028 (T002; FR-018, FR-019; research R8): the level curve and its pace.

// Test-only: the share of scheduled regular and event enemies the model kills (not exported by the rules)
const PACE_KILL_SHARE = 0.9

// feature 041 T004 (research R4, FR-011): the two-part curve (6 + 8 a level up to level 6, then 27
// a level) replaces feature 028's single line (30 + 15 a level), so the first level-up comes at
// about 9 s and level 6 or 7 by 2:00
describe("level curve", () => {
  it("has the agreed base and steps", () => {
    expect(RUN_XP_BASE).toBe(6)
    expect(RUN_XP_EARLY_STEP).toBe(8)
    expect(RUN_XP_EARLY_LEVELS).toBe(6)
    expect(RUN_XP_STEP).toBe(27)
  })

  it("needs 6, 14, 22, 30, 38, 46, 73, 100 for levels 1 to 8", () => {
    const needs = [1, 2, 3, 4, 5, 6, 7, 8].map((level) => baseXpRequired(level))
    expect(needs).toEqual([6, 14, 22, 30, 38, 46, 73, 100])
  })

  it("rises strictly from level 1 to 60", () => {
    for (let level = 2; level <= 60; level++) {
      expect(baseXpRequired(level), `level ${level}`).toBeGreaterThan(baseXpRequired(level - 1))
    }
  })

  it("runXpRequired multiplies by the stage scale and rounds", () => {
    expect(runXpRequired(1, 1)).toBe(baseXpRequired(1))
    expect(runXpRequired(5, 1)).toBe(baseXpRequired(5))
    expect(runXpRequired(3, 2)).toBe(44)
    expect(runXpRequired(2, 1.1)).toBe(Math.round(14 * 1.1))
  })
})

// Feature 036 (T004; FR-006; research R6): XP above the need is kept for the next level.
describe("XP carry-over", () => {
  it("carriedXp keeps the XP above the level's need, and nothing below or at it", () => {
    expect(carriedXp(35, 30)).toBe(5)
    expect(carriedXp(29, 30)).toBe(0)
    expect(carriedXp(30, 30)).toBe(0)
  })

  it("isLevelUpDue is true once the XP reaches the need, and never for a need of 0", () => {
    expect(isLevelUpDue(30, 30)).toBe(true)
    expect(isLevelUpDue(29, 30)).toBe(false)
    expect(isLevelUpDue(5, 0)).toBe(false)
  })
})

describe("stageXpScale", () => {
  it("is 1 for stage 1 normal and grows with the stage", () => {
    expect(stageXpScale(1, "normal")).toBe(1)
    expect(stageXpScale(10, "normal")).toBeGreaterThan(stageXpScale(1, "normal"))
    expect(stageXpScale(30, "normal")).toBeGreaterThan(stageXpScale(10, "normal"))
  })

  it("is about 2.5 times larger on hard", () => {
    for (const stage of [1, 10, 30, 50]) {
      const ratio = stageXpScale(stage, "hard") / stageXpScale(stage, "normal")
      expect(ratio).toBeGreaterThan(2.5 * 0.95)
      expect(ratio).toBeLessThan(2.5 * 1.05)
    }
  })

  // A fresh copy of the rules: the setup file already loaded one bound to the real schedule
  // (PhaserBridge -> RunScene -> LevelUpDirector -> runLevel.rules) before this file's mock.
  it("does no work on a second call (the schedule is not read again)", async () => {
    vi.resetModules()
    const rules = await import("@/data/runLevel.rules")
    const schedule = await import("@/data/spawnSchedule.rules")
    const spy = vi.mocked(schedule.scheduledSpawnsBy)
    spy.mockClear()
    const first = rules.expectedStageXp(44, "hard")
    const callsAfterFirst = spy.mock.calls.length
    expect(callsAfterFirst).toBeGreaterThan(0) // the first call did the work
    expect(rules.expectedStageXp(44, "hard")).toBe(first)
    expect(spy.mock.calls.length).toBe(callsAfterFirst)
    // stageXpScale reads expectedStageXp(44, "hard") and (1, "normal"): both cached or computed once.
    const scale = rules.stageXpScale(44, "hard")
    const callsAfterScale = spy.mock.calls.length
    expect(rules.stageXpScale(44, "hard")).toBe(scale)
    expect(spy.mock.calls.length).toBe(callsAfterScale)
  })
})

// Mean XP of one scheduled slot at stage time t (a swarmer draw fills several slots)
function meanSlotXp(stage: number, timeMs: number): number {
  let weighted = 0
  let slots = 0
  for (const entry of compositionAt(stage, timeMs)) {
    const slotWeight = entry.weight * slotsPerDraw(entry.archetype)
    weighted += slotWeight * ENEMY_ARCHETYPE_STATS[entry.archetype].xpValue
    slots += slotWeight
  }
  return weighted / slots
}

// Simulates a run second by second; returns the stage time of each level-up in seconds.
function simulate(stage: number, difficulty: Difficulty): number[] {
  const scale = stageXpScale(stage, difficulty)
  const lengthSeconds = stageLengthMs(stage) / 1000
  const timeline = stageTimeline(stage, difficulty)
  const bossTimes = bossTimesMs(stage)
  const levelUps: number[] = []
  let level = 1
  let xp = 0
  let previousSpawns = 0
  for (let second = 1; second <= lengthSeconds; second++) {
    const startMs = (second - 1) * 1000
    const endMs = second * 1000
    const spawns = scheduledSpawnsBy(stage, difficulty, endMs)
    xp += PACE_KILL_SHARE * (spawns - previousSpawns) * meanSlotXp(stage, endMs)
    previousSpawns = spawns
    for (const event of timeline) {
      if (event.startMs <= startMs || event.startMs > endMs) continue
      if (event.kind === "miniBoss") xp += ENEMY_ARCHETYPE_STATS.elite.xpValue
      else {
        const perEnemy =
          event.archetype === "mix" || event.archetype === "elite"
            ? meanSlotXp(stage, event.startMs)
            : ENEMY_ARCHETYPE_STATS[event.archetype].xpValue
        xp += PACE_KILL_SHARE * event.count * perEnemy
      }
    }
    for (const bossTime of bossTimes) {
      if (bossTime > startMs && bossTime <= endMs) xp += ENEMY_ARCHETYPE_STATS.boss.xpValue
    }
    while (xp >= runXpRequired(level, scale)) {
      xp -= runXpRequired(level, scale)
      level += 1
      levelUps.push(second)
    }
  }
  return levelUps
}

describe("pace model (SC-001, SC-002)", () => {
  const stages = [1, 10, 30, 50]
  const results = new Map<number, number[]>()
  for (const stage of stages) results.set(stage, simulate(stage, "normal"))

  // feature 041 T004 (research R4, FR-011): feature 028's "first level-up at 25 to 35 s" check is
  // replaced by the FR-011 checks below (first level-up at 7 to 13 s, kill-everything model)

  it("gives 17 to 20 level-ups by 15:00 on every stage", () => {
    for (const stage of stages) {
      const count = results.get(stage)?.length ?? 0
      expect(count, `stage ${stage}`).toBeGreaterThanOrEqual(17)
      expect(count, `stage ${stage}`).toBeLessThanOrEqual(20)
    }
  })

  it("keeps the stages within 2 levels of each other", () => {
    const counts = stages.map((stage) => results.get(stage)?.length ?? 0)
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(2)
  })
})

// Feature 041 T004 (research R4; FR-011, SC-004, US3): the level-up pace of a hero that kills every
// scheduled regular enemy and every event enemy at its start time and collects all the XP. Regular
// XP uses the mix of each second, as expectedStageXp does; mini-bosses and bosses are not counted.
const PACE_TICK_MS = 100
const STAGE_NUMBERS = Array.from({ length: 50 }, (_, index) => index + 1)
const PACE_DIFFICULTIES: Difficulty[] = ["normal", "hard"]
const levelUpTimesCache = new Map<number, readonly number[]>()

// Stage time (ms) of every level-up over the full stage, at PACE_TICK_MS resolution. Cached.
function levelUpTimesMs(stage: number, difficulty: Difficulty): readonly number[] {
  const key = stage * 2 + (difficulty === "hard" ? 1 : 0)
  const cached = levelUpTimesCache.get(key)
  if (cached) return cached
  const scale = stageXpScale(stage, difficulty)
  const events = stageTimeline(stage, difficulty).filter((event) => event.kind !== "miniBoss")
  const times: number[] = []
  let nextEvent = 0
  let level = 1
  let xp = 0
  let previousSpawns = 0
  for (let timeMs = 0; timeMs <= stageLengthMs(stage); timeMs += PACE_TICK_MS) {
    const spawns = scheduledSpawnsBy(stage, difficulty, timeMs)
    if (spawns > previousSpawns) {
      // the mix of the second the tick ends, as expectedStageXp samples it
      const secondEndMs = Math.ceil(timeMs / 1000) * 1000
      xp += (spawns - previousSpawns) * meanSlotXp(stage, secondEndMs)
      previousSpawns = spawns
    }
    while (nextEvent < events.length && events[nextEvent].startMs <= timeMs) {
      const event = events[nextEvent]
      const perEnemy =
        event.archetype === "mix" || event.archetype === "elite"
          ? meanSlotXp(stage, event.startMs)
          : ENEMY_ARCHETYPE_STATS[event.archetype].xpValue
      xp += event.count * perEnemy
      nextEvent += 1
    }
    while (xp >= runXpRequired(level, scale)) {
      xp -= runXpRequired(level, scale)
      level += 1
      times.push(timeMs)
    }
  }
  levelUpTimesCache.set(key, times)
  return times
}

// The run level at stage time `timeMs` (up to the stage length) of the kill-everything hero.
function runLevelAt(stage: number, difficulty: Difficulty, timeMs: number): number {
  return 1 + levelUpTimesMs(stage, difficulty).filter((levelUpMs) => levelUpMs <= timeMs).length
}

describe("feature 041 FR-011: level-up pace of a hero that kills everything", () => {
  const configs = STAGE_NUMBERS.flatMap((stage) =>
    PACE_DIFFICULTIES.map((difficulty) => ({ stage, difficulty }))
  )

  it("gives the first level-up at 7 to 13 s on every stage, normal and hard", () => {
    for (const { stage, difficulty } of configs) {
      const first = levelUpTimesMs(stage, difficulty)[0] ?? Number.POSITIVE_INFINITY
      expect(first, `stage ${stage} ${difficulty}`).toBeGreaterThanOrEqual(7_000)
      expect(first, `stage ${stage} ${difficulty}`).toBeLessThanOrEqual(13_000)
    }
  })

  it("gives the first level-up at 8 to 9.5 s on stage 1 normal (about 9 s)", () => {
    const first = levelUpTimesMs(1, "normal")[0] ?? Number.POSITIVE_INFINITY
    expect(first).toBeGreaterThanOrEqual(8_000)
    expect(first).toBeLessThanOrEqual(9_500)
  })

  it("reaches run level 6 or 7 at 2:00 on every stage, normal and hard", () => {
    for (const { stage, difficulty } of configs) {
      const level = runLevelAt(stage, difficulty, 120_000)
      expect(level, `stage ${stage} ${difficulty}`).toBeGreaterThanOrEqual(6)
      expect(level, `stage ${stage} ${difficulty}`).toBeLessThanOrEqual(7)
    }
  })

  // today (feature 028's curve with the old schedule) the same run ends at level 20; within 10%
  it("ends the stage at run level 18 to 22 on every stage, normal and hard", () => {
    for (const { stage, difficulty } of configs) {
      const level = runLevelAt(stage, difficulty, stageLengthMs(stage))
      expect(level, `stage ${stage} ${difficulty}`).toBeGreaterThanOrEqual(18)
      expect(level, `stage ${stage} ${difficulty}`).toBeLessThanOrEqual(22)
    }
  })

  // US3 scenario 4: every stage keeps stage 1's pace (worst expected 25 s, stage 22)
  it("keeps each of the first six level-ups within 26 s of stage 1 normal", () => {
    const reference = levelUpTimesMs(1, "normal")
    expect(reference.length).toBeGreaterThanOrEqual(6)
    for (const { stage, difficulty } of configs) {
      const times = levelUpTimesMs(stage, difficulty)
      for (let levelUp = 0; levelUp < 6; levelUp++) {
        const timeMs = times[levelUp] ?? Number.POSITIVE_INFINITY
        expect(
          Math.abs(timeMs - reference[levelUp]),
          `stage ${stage} ${difficulty}, level-up ${levelUp + 1}`
        ).toBeLessThanOrEqual(26_000)
      }
    }
  })
})
