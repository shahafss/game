import { describe, expect, it } from "vitest"
import {
  ENEMY_ARCHETYPE_STATS,
  ENEMY_HP_MULTIPLIER,
  ENEMY_START_STAGE,
  HARD_BOSS_DAMAGE_MULTIPLIER,
  HARD_BOSS_HP_MULTIPLIER,
  STAGE_COUNT_CAP,
  STAGE_COUNT_GROWTH,
  STAGE_DAMAGE_GROWTH,
  STAGE_HP_GROWTH,
  STAGE_SPEED_CAP,
  STAGE_SPEED_GROWTH,
  TIME_GOLD_RISE,
  TIME_HP_DAMAGE_RISE,
  TIME_SPEED_RISE,
  bossStats,
  goldTimeScale,
  scaleEnemyStats,
  stageCountMultiplier,
  stageDamageScale,
  stageFraction,
  stageHpScale,
  stageSpeedMultiplier,
} from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"
import { STAGE_COUNT, bossTimesMs, stageLengthMs } from "@/data/stages.config"

// Feature 015 T008 (research R2; FR-007, FR-009, FR-015, FR-016): feature 015: waves replaced by
// stage time. This file replaces tests/unit/data/waves.spec.ts (FR-049): the wave-definition,
// boss-wave, bossCount, company, spawn-interval and spawnBatchSize cases are gone with their
// subjects (their successors are spawnSchedule.spec.ts, timeline.spec.ts and stageClock.spec.ts);
// the per-stage scaling cases are kept and the per-wave scaleEnemyStats cases are rewritten on
// stage time.

const ARCHETYPES: readonly EnemyArchetype[] = [
  "grunt",
  "runner",
  "brute",
  "caster",
  "elite",
  "boss",
]
const LENGTH = stageLengthMs(1)

// Pinned from today's scaleEnemyStats(archetype, 1, stage) before the wave curve was removed.
const WAVE_1_STATS: Readonly<
  Record<EnemyArchetype, Readonly<Record<number, [number, number, number]>>>
> = {
  grunt: { 1: [88, 6, 70], 20: [176, 18, 77], 50: [527, 104, 84] },
  runner: { 1: [59, 4, 130], 20: [118, 12, 142], 50: [353, 70, 156] },
  brute: { 1: [293, 14, 55], 20: [586, 42, 60], 50: [1754, 243, 66] },
  caster: { 1: [147, 10, 65], 20: [294, 30, 71], 50: [880, 174, 78] },
  elite: { 1: [880, 22, 75], 20: [1761, 67, 82], 50: [5269, 382, 90] },
  boss: { 1: [8800, 35, 60], 20: [17615, 106, 66], 50: [52692, 608, 72] },
}

describe("stage scaling constants (kept from research R2 of feature 013/014)", () => {
  it("has the per-stage constants", () => {
    expect(STAGE_COUNT_GROWTH).toBe(0.04)
    expect(STAGE_COUNT_CAP).toBe(2.5)
    expect(STAGE_HP_GROWTH).toBe(1.0372)
    expect(STAGE_DAMAGE_GROWTH).toBe(1.06)
    expect(ENEMY_HP_MULTIPLIER).toBe(88 / 12)
    expect(STAGE_SPEED_GROWTH).toBe(0.005)
    expect(STAGE_SPEED_CAP).toBe(1.2)
  })

  it("has the time rise constants of research R2", () => {
    expect(TIME_HP_DAMAGE_RISE).toBeCloseTo(3.518, 3)
    expect(TIME_HP_DAMAGE_RISE).toBe(1.15 ** 9)
    expect(TIME_SPEED_RISE).toBe(1.05 ** 9)
    expect(TIME_GOLD_RISE).toBe(1.08 ** 9)
    expect(HARD_BOSS_HP_MULTIPLIER).toBe(2.0)
    expect(HARD_BOSS_DAMAGE_MULTIPLIER).toBe(1.5)
  })
})

describe("stage count multiplier", () => {
  it("is 1 on stage 1, +4% per stage and capped at 2.5", () => {
    expect(stageCountMultiplier(1)).toBe(1)
    expect(stageCountMultiplier(2)).toBeCloseTo(1.04, 10)
    expect(stageCountMultiplier(38)).toBeCloseTo(2.48, 10)
    expect(stageCountMultiplier(39)).toBe(2.5)
    expect(stageCountMultiplier(50)).toBe(2.5)
  })
})

describe("stageFraction", () => {
  it("is t / L clamped to 0..1", () => {
    expect(stageFraction(1, 0)).toBe(0)
    expect(stageFraction(1, LENGTH / 2)).toBe(0.5)
    expect(stageFraction(50, LENGTH)).toBe(1)
    expect(stageFraction(1, LENGTH * 2)).toBe(1)
    expect(stageFraction(1, -5)).toBe(0)
  })
})

describe("scaleEnemyStats", () => {
  it.each(ARCHETYPES)(
    "at stage time 0 equals today's wave 1 for %s on stages 1, 20 and 50",
    (archetype) => {
      for (const stageNumber of [1, 20, 50]) {
        const [hp, damage, moveSpeed] = WAVE_1_STATS[archetype][stageNumber]
        const stats = scaleEnemyStats(archetype, 0, stageNumber)
        expect([stats.hp, stats.damage, stats.moveSpeed]).toEqual([hp, damage, moveSpeed])
        expect(stats.xpValue).toBe(ENEMY_ARCHETYPE_STATS[archetype].xpValue)
        expect(stats.goldValue).toBe(ENEMY_ARCHETYPE_STATS[archetype].goldValue)
      }
    }
  )

  it("has the base HP of feature 014 (x 88 / 12, rounded per archetype)", () => {
    expect(Object.fromEntries(ARCHETYPES.map((a) => [a, ENEMY_ARCHETYPE_STATS[a].hp]))).toEqual({
      grunt: 88,
      runner: 59,
      brute: 293,
      caster: 147,
      elite: 880,
      boss: 8800,
    })
  })

  it("rises HP and damage x1.15^9 and speed x1.05^9 over the stage, the same on stages 1 and 50", () => {
    for (const stageNumber of [1, 50]) {
      const start = scaleEnemyStats("grunt", 0, stageNumber)
      const end = scaleEnemyStats("grunt", LENGTH, stageNumber)
      expect(Math.abs(end.hp - Math.round(start.hp * 1.15 ** 9))).toBeLessThanOrEqual(1)
      expect(Math.abs(end.damage - Math.round(start.damage * 1.15 ** 9))).toBeLessThanOrEqual(1)
      expect(Math.abs(end.moveSpeed - Math.round(start.moveSpeed * 1.05 ** 9))).toBeLessThanOrEqual(
        1
      )
    }
    const ratio = (stageNumber: number): number =>
      scaleEnemyStats("brute", LENGTH, stageNumber).hp / scaleEnemyStats("brute", 0, stageNumber).hp
    expect(ratio(1)).toBeCloseTo(ratio(50), 2)
    expect(ratio(1)).toBeCloseTo(TIME_HP_DAMAGE_RISE, 2)
  })

  it("rises exponentially in the stage fraction (half way is the square root)", () => {
    const half = scaleEnemyStats("brute", LENGTH / 2, 1)
    expect(half.hp).toBe(Math.round(293 * Math.sqrt(1.15 ** 9)))
  })

  it("does not rise past the end of the stage", () => {
    expect(scaleEnemyStats("grunt", LENGTH * 3, 1)).toEqual(scaleEnemyStats("grunt", LENGTH, 1))
  })

  it("raises HP by 1.0372 per stage (stage 20 = 2x stage 1) and damage by 1.06", () => {
    expect(stageHpScale(1)).toBe(1)
    expect(stageDamageScale(1)).toBe(1)
    expect(stageHpScale(20) / stageHpScale(1)).toBeCloseTo(2.0, 2)
    for (let stageNumber = 1; stageNumber < STAGE_COUNT; stageNumber++) {
      expect(stageHpScale(stageNumber + 1) / stageHpScale(stageNumber)).toBeCloseTo(1.0372, 10)
      expect(stageDamageScale(stageNumber + 1) / stageDamageScale(stageNumber)).toBeCloseTo(
        1.06,
        10
      )
      for (const archetype of ARCHETYPES) {
        const current = scaleEnemyStats(archetype, 450_000, stageNumber)
        const next = scaleEnemyStats(archetype, 450_000, stageNumber + 1)
        // After Math.round small values (runner damage 4) do not rise every stage.
        expect(next.hp).toBeGreaterThanOrEqual(current.hp)
        expect(next.damage).toBeGreaterThanOrEqual(current.damage)
      }
    }
  })

  it("raises speed by 0.5% per stage up to x1.2 at stage 41", () => {
    expect(stageSpeedMultiplier(1)).toBe(1)
    expect(scaleEnemyStats("runner", 0, 21).moveSpeed).toBe(Math.round(130 * 1.1))
    expect(scaleEnemyStats("runner", 0, 41).moveSpeed).toBe(Math.round(130 * 1.2))
    expect(scaleEnemyStats("runner", 0, 50).moveSpeed).toBe(Math.round(130 * 1.2))
  })
})

describe("goldTimeScale", () => {
  it("is 1 at the start and about 1.999 at the end of the stage, on every stage", () => {
    expect(goldTimeScale(1, 0)).toBe(1)
    expect(goldTimeScale(1, 900_000)).toBeCloseTo(1.999, 3)
    expect(goldTimeScale(50, 900_000)).toBeCloseTo(1.999, 3)
    expect(goldTimeScale(1, 450_000)).toBeCloseTo(Math.sqrt(1.08 ** 9), 10)
  })
})

describe("bossStats", () => {
  const baseHp = ENEMY_ARCHETYPE_STATS.boss.hp

  it("scales a boss with the stage time of its boss minute (FR-015)", () => {
    expect(bossStats(1, 1, "normal").hp).toBe(Math.round(baseHp * TIME_HP_DAMAGE_RISE ** (1 / 3)))
    expect(bossStats(2, 1, "normal").hp).toBe(Math.round(baseHp * TIME_HP_DAMAGE_RISE ** (2 / 3)))
    expect(bossStats(3, 1, "normal").hp).toBe(Math.round(baseHp * TIME_HP_DAMAGE_RISE))
    expect(bossStats(1, 1, "normal")).toEqual(scaleEnemyStats("boss", bossTimesMs(1)[0], 1))
    expect(bossStats(3, 30, "normal")).toEqual(scaleEnemyStats("boss", bossTimesMs(30)[2], 30))
  })

  it("is about x1.52 the base for boss 1 and x3.52 for boss 3", () => {
    expect(bossStats(1, 1, "normal").hp / baseHp).toBeCloseTo(1.52, 2)
    expect(bossStats(3, 1, "normal").hp / baseHp).toBeCloseTo(3.52, 2)
  })

  it("has double HP and 1.5x damage on hard, speed and rewards unchanged (FR-016)", () => {
    for (const bossIndex of [1, 2, 3] as const) {
      for (const stageNumber of [1, 25, 50]) {
        const normal = bossStats(bossIndex, stageNumber, "normal")
        const hard = bossStats(bossIndex, stageNumber, "hard")
        expect(hard.hp).toBe(Math.round(normal.hp * 2))
        expect(hard.damage).toBe(Math.round(normal.damage * 1.5))
        expect(hard.moveSpeed).toBe(normal.moveSpeed)
        expect(hard.xpValue).toBe(normal.xpValue)
        expect(hard.goldValue).toBe(normal.goldValue)
      }
    }
  })
})

describe("ENEMY_START_STAGE", () => {
  it("has grunt, runner, brute and caster at stage 1", () => {
    expect(ENEMY_START_STAGE).toEqual({ grunt: 1, runner: 1, brute: 1, caster: 1 })
  })
})
