import { describe, it, expect, vi } from "vitest"
import {
  RUN_XP_BASE,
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

describe("level curve", () => {
  it("has the agreed base and step", () => {
    expect(RUN_XP_BASE).toBe(30)
    expect(RUN_XP_STEP).toBe(15)
  })

  it("baseXpRequired grows by 15 a level from 30", () => {
    expect(baseXpRequired(1)).toBe(30)
    expect(baseXpRequired(2)).toBe(45)
    expect(baseXpRequired(10)).toBe(165)
  })

  it("runXpRequired multiplies by the stage scale and rounds", () => {
    expect(runXpRequired(1, 1)).toBe(baseXpRequired(1))
    expect(runXpRequired(5, 1)).toBe(baseXpRequired(5))
    expect(runXpRequired(3, 2)).toBe(120)
    expect(runXpRequired(2, 1.1)).toBe(Math.round(45 * 1.1))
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

  it("lands the first level-up at 25 to 35 s on every stage", () => {
    for (const stage of stages) {
      const first = results.get(stage)?.[0] ?? Number.POSITIVE_INFINITY
      expect(first, `stage ${stage}`).toBeGreaterThanOrEqual(25)
      expect(first, `stage ${stage}`).toBeLessThanOrEqual(35)
    }
  })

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
