import { describe, expect, it } from "vitest"
import {
  ENEMY_ARCHETYPES,
  ENEMY_ARCHETYPE_STATS,
  BAND_HP_GROWTH,
  BAND_HP_STEP,
  BOSS_HP_FACTOR,
  ELITE_BOSS_HP_SHARE,
  ENEMY_HP_MULTIPLIER,
  ENEMY_START_STAGE,
  ELITE_TINT,
  ENEMY_TRAITS,
  REGULAR_ARCHETYPES,
  REGULAR_STRENGTH_STEPS,
  SPECIAL_ARCHETYPES,
  HARD_BOSS_DAMAGE_MULTIPLIER,
  HARD_BOSS_HP_MULTIPLIER,
  STAGE_COUNT_CAP,
  STAGE_COUNT_GROWTH,
  STAGE_DAMAGE_GROWTH,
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
  BALANCE_TIER_ENTRY_STAGE,
  balanceTier,
  regularStrengthAt,
  restoredEnemyStats,
} from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"
import { STAGE_COUNT, bossTimesMs, stageLengthMs } from "@/data/stages.config"
import type { EnemySnapshot } from "@/types/save"
import { smoothRiseStats } from "./helpers/smoothRiseStats"

// Feature 015 T008 (research R2; FR-007, FR-009, FR-015, FR-016): feature 015: waves replaced by
// stage time. This file replaces tests/unit/data/waves.spec.ts (FR-049): the wave-definition,
// boss-wave, bossCount, company, spawn-interval and spawnBatchSize cases are gone with their
// subjects (their successors are spawnSchedule.spec.ts, timeline.spec.ts and stageClock.spec.ts);
// the per-stage scaling cases are kept and the per-wave scaleEnemyStats cases are rewritten on
// stage time.

// Feature 016: the types that existed before it (the caster became the Shaman, see the reason
// line in WAVE_1_STATS). The new types are pinned in their own describe blocks below.
type PinnedArchetype = "grunt" | "runner" | "brute" | "shaman" | "elite" | "boss"
const ARCHETYPES: readonly PinnedArchetype[] = [
  "grunt",
  "runner",
  "brute",
  "shaman",
  "elite",
  "boss",
]
const LENGTH = stageLengthMs(1)

// Pinned from today's scaleEnemyStats(archetype, 1, stage) before the wave curve was removed.
// Rewritten (old HP pins: grunt 88 / 176 / 527 ... boss 8,800 / 17,615 / 52,692, the feature 014
// rule). Reason: feature 016 T022: HP rule refit for time to kill (FR-024, research R2). Damage and
// speed are unchanged; HP is the band rule times ENEMY_HP_MULTIPLIER, the boss with BOSS_HP_FACTOR.
// HP pins re-recorded (old multiplier 24.08: grunt 289 / 771 / 1,286, boss 2,731 / 7,289 / 12,147).
// Reason: feature 031 re-fit (set bonus removed), multiplier 19.45.
// HP pins of the regular types re-recorded (old: grunt 233 / 622 / 1,036, runner 156 / 416 / 694,
// brute 778 / 2,077 / 3,461, shaman 389 / 1,038 / 1,730). Reason: feature 041, research R2: a
// regular enemy's opening HP is 0.08 of the stage's start HP (the one-hit opening, FR-001). Damage
// and speed are unchanged at stage time 0 (FR-004); the elite and the boss keep their pins (FR-009).
const WAVE_1_STATS: Readonly<
  Record<PinnedArchetype, Readonly<Record<number, [number, number, number]>>>
> = {
  grunt: { 1: [19, 6, 70], 20: [50, 18, 77], 50: [83, 104, 84] },
  runner: { 1: [12, 4, 130], 20: [33, 12, 142], 50: [56, 70, 156] },
  brute: { 1: [62, 14, 55], 20: [166, 42, 60], 50: [277, 243, 66] },
  // feature 016: the caster is replaced by the Shaman (same HP, damage and speed, so the same pins)
  shaman: { 1: [31, 10, 65], 20: [83, 30, 71], 50: [138, 174, 78] },
  // feature 016 T034, user decision 2026-10-30: mini-boss = 50% of boss HP (was 2890 / 7714 / 12856)
  elite: { 1: [1103, 22, 75], 20: [2944, 67, 82], 50: [4906, 382, 90] },
  boss: { 1: [2206, 35, 60], 20: [5887, 106, 66], 50: [9811, 608, 72] },
}

describe("stage scaling constants (kept from research R2 of feature 013/014)", () => {
  it("has the per-stage constants", () => {
    expect(STAGE_COUNT_GROWTH).toBe(0.04)
    expect(STAGE_COUNT_CAP).toBe(2.5)
    // Rewritten (old: STAGE_HP_GROWTH 1.0372). Reason: feature 016 T022: HP rule refit for time
    // to kill; one growth and one entry step per rarity band (research R2).
    expect(BAND_HP_GROWTH).toEqual({ common: 1.0835, uncommon: 1.011, rare: 1.008, epic: 1.0049 })
    expect(BAND_HP_STEP).toEqual({ common: 1, uncommon: 1.851, rare: 2.565, epic: 4.034 })
    expect(STAGE_DAMAGE_GROWTH).toBe(1.06)
    // Rewritten (old: 88 / 12). Reason: feature 016 T022: HP rule refit for time to kill.
    // Re-recorded (old: 24.08). Reason: feature 031 re-fit (set bonus removed).
    expect(ENEMY_HP_MULTIPLIER).toBe(19.45)
    expect(BOSS_HP_FACTOR).toBe(0.0945)
    expect(STAGE_SPEED_GROWTH).toBe(0.005)
    expect(STAGE_SPEED_CAP).toBe(1.2)
  })

  it("has the time rise constants of research R2", () => {
    // Rewritten (old: 1.15 ** 9 = 3.518). Reason: feature 016 T023: raised so the reference card
    // build does not make 06:00, 09:00 and 12:00 easier than 03:00 (FR-025, FR-026).
    expect(TIME_HP_DAMAGE_RISE).toBe(6.9)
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

  // Rewritten (old: base HP x 88 / 12, grunt 88 ... boss 8,800). Reason: feature 016 T022: HP
  // rule refit for time to kill. The table HP is the feature 013 value x 19.45 (was 24.08; re-recorded
  // by feature 031, reason: feature 031 re-fit, set bonus removed); the boss's
  // BOSS_HP_FACTOR is applied in scaleEnemyStats, not in the table.
  it("has the base HP of feature 016 (x 19.45, rounded per archetype)", () => {
    expect(Object.fromEntries(ARCHETYPES.map((a) => [a, ENEMY_ARCHETYPE_STATS[a].hp]))).toEqual({
      grunt: 233,
      runner: 156,
      brute: 778,
      shaman: 389,
      // table value only: the elite's real HP is ELITE_BOSS_HP_SHARE x the boss HP (scaleEnemyStats)
      elite: 2334,
      boss: 23340,
    })
  })

  it("has the base HP of the new types through withBaseHp (FR-010, research R1)", () => {
    const hp = (archetype: EnemyArchetype): number => ENEMY_ARCHETYPE_STATS[archetype].hp
    const withBaseHp = (oldHp: number): number => Math.round(oldHp * ENEMY_HP_MULTIPLIER)
    expect(hp("swarmer")).toBe(withBaseHp(3))
    expect(hp("swarmer")).toBe(58)
    expect(hp("swarmer")).toBe(Math.round(hp("grunt") / 4))
    expect(hp("shaman")).toBe(withBaseHp(20))
    expect(hp("bomber")).toBe(withBaseHp(16))
    expect(hp("shieldbearer")).toBe(withBaseHp(50))
    expect(hp("splitter")).toBe(withBaseHp(40))
    expect(hp("splitterCopy")).toBe(Math.round(0.3 * hp("splitter")))
  })

  it("makes a splitter copy's HP 30% of the splitter's at any stage time and stage", () => {
    for (const stageNumber of [16, 30, 50]) {
      for (const stageTimeMs of [0, LENGTH / 2, LENGTH]) {
        const copyHp = scaleEnemyStats("splitterCopy", stageTimeMs, stageNumber).hp
        const splitterHp = scaleEnemyStats("splitter", stageTimeMs, stageNumber).hp
        // The table HP is rounded before the stage scale, so the gap is rounding scaled up.
        expect(Math.abs(copyHp - 0.3 * splitterHp) / splitterHp).toBeLessThan(0.01)
      }
    }
  })

  it("has the damage, speed, XP and gold of FR-010", () => {
    const stat = (archetype: EnemyArchetype) => {
      const { damage, moveSpeed, xpValue, goldValue } = ENEMY_ARCHETYPE_STATS[archetype]
      return { damage, moveSpeed, xpValue, goldValue }
    }
    expect(stat("swarmer")).toEqual({ damage: 3, moveSpeed: 160, xpValue: 1, goldValue: 0 })
    expect(stat("shaman")).toEqual({ damage: 10, moveSpeed: 65, xpValue: 3, goldValue: 4 })
    expect(stat("bomber")).toEqual({ damage: 30, moveSpeed: 110, xpValue: 3, goldValue: 4 })
    expect(stat("shieldbearer")).toEqual({ damage: 12, moveSpeed: 50, xpValue: 5, goldValue: 6 })
    expect(stat("splitter")).toEqual({ damage: 10, moveSpeed: 60, xpValue: 5, goldValue: 6 })
    // The copy's table XP and gold are splitShare(., 3, 0): 1 XP and 2 gold. Only DEV spawns use
    // them; real copies take their share of the parent.
    expect(stat("splitterCopy")).toEqual({ damage: 5, moveSpeed: 100, xpValue: 1, goldValue: 2 })
  })

  it("makes the swarmer faster than the runner", () => {
    expect(ENEMY_ARCHETYPE_STATS.swarmer.moveSpeed).toBeGreaterThan(
      ENEMY_ARCHETYPE_STATS.runner.moveSpeed
    )
  })

  // Rewritten (old: the grunt and the brute rose x6.9 in HP and damage over the stage). Reason:
  // feature 041, research R2: regular enemies rise in steps (REGULAR_STRENGTH_STEPS, tested
  // below); the boss and the elite keep the smooth x6.9 rise (FR-009). Speed still rises x1.05^9
  // for every type.
  it("rises boss HP and damage x6.9 and every type's speed x1.05^9 over the stage, the same on stages 1 and 50", () => {
    for (const stageNumber of [1, 50]) {
      for (const archetype of ["grunt", "boss"] as const) {
        const start = scaleEnemyStats(archetype, 0, stageNumber)
        const end = scaleEnemyStats(archetype, LENGTH, stageNumber)
        expect(
          Math.abs(end.moveSpeed - Math.round(start.moveSpeed * 1.05 ** 9))
        ).toBeLessThanOrEqual(1)
      }
      const start = scaleEnemyStats("boss", 0, stageNumber)
      const end = scaleEnemyStats("boss", LENGTH, stageNumber)
      // Two roundings around a x6.9 factor differ by at most floor(6.9 / 2 + 1) points at any
      // value (the boss's damage is large enough to show it, unlike the grunt's this test used).
      const roundingGap = Math.floor(TIME_HP_DAMAGE_RISE / 2 + 1)
      expect(Math.abs(end.hp - Math.round(start.hp * TIME_HP_DAMAGE_RISE))).toBeLessThanOrEqual(
        roundingGap
      )
      expect(
        Math.abs(end.damage - Math.round(start.damage * TIME_HP_DAMAGE_RISE))
      ).toBeLessThanOrEqual(roundingGap)
    }
    const ratio = (stageNumber: number): number =>
      scaleEnemyStats("boss", LENGTH, stageNumber).hp / scaleEnemyStats("boss", 0, stageNumber).hp
    expect(ratio(1)).toBeCloseTo(ratio(50), 2)
    expect(ratio(1)).toBeCloseTo(TIME_HP_DAMAGE_RISE, 2)
  })

  // Rewritten (old: the brute's HP half way was x sqrt(6.9)). Reason: feature 041, research R2:
  // the brute is a regular enemy and takes the 7:30 step (x2.6); the boss keeps the smooth rise.
  it("rises the boss exponentially in the stage fraction (half way is the square root)", () => {
    const half = scaleEnemyStats("boss", LENGTH / 2, 1)
    expect(half.hp).toBe(
      Math.round(ENEMY_ARCHETYPE_STATS.boss.hp * Math.sqrt(TIME_HP_DAMAGE_RISE) * BOSS_HP_FACTOR)
    )
    expect(scaleEnemyStats("brute", LENGTH / 2, 1).hp).toBe(
      Math.round(ENEMY_ARCHETYPE_STATS.brute.hp * 2.6)
    )
  })

  it("does not rise past the end of the stage", () => {
    expect(scaleEnemyStats("grunt", LENGTH * 3, 1)).toEqual(scaleEnemyStats("grunt", LENGTH, 1))
  })

  // Rewritten (old: "raises HP by 1.0372 per stage (stage 20 = 2x stage 1) and damage by 1.06").
  // Reason: feature 016 T022: HP rule refit for time to kill (research R2, FR-024). HP follows
  // the band rule and no longer doubles by stage 20; damage keeps its 1.06 per stage.
  it("raises damage by 1.06 per stage and never lowers a type's HP from one stage to the next", () => {
    expect(stageHpScale(1)).toBe(1)
    expect(stageDamageScale(1)).toBe(1)
    for (let stageNumber = 1; stageNumber < STAGE_COUNT; stageNumber++) {
      expect(stageHpScale(stageNumber + 1)).toBeGreaterThanOrEqual(stageHpScale(stageNumber))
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

  // Feature 026 T002 (FR-019, research R2): the balance tier table is split from the drop bands.
  it("pins the balance tier table and balanceTier by stage", () => {
    expect(BALANCE_TIER_ENTRY_STAGE).toEqual({ common: 1, uncommon: 8, rare: 15, epic: 30 })
    for (let stageNumber = 1; stageNumber <= STAGE_COUNT; stageNumber++) {
      const expected =
        stageNumber < 8
          ? "common"
          : stageNumber < 15
            ? "uncommon"
            : stageNumber < 30
              ? "rare"
              : "epic"
      expect(balanceTier(stageNumber)).toBe(expected)
    }
  })

  it("follows BAND_HP_STEP x BAND_HP_GROWTH^(stage - entry) of the balance tier (research R2)", () => {
    for (let stageNumber = 1; stageNumber <= STAGE_COUNT; stageNumber++) {
      const tier = balanceTier(stageNumber)
      expect(stageHpScale(stageNumber)).toBeCloseTo(
        BAND_HP_STEP[tier] *
          Math.pow(BAND_HP_GROWTH[tier], stageNumber - BALANCE_TIER_ENTRY_STAGE[tier]),
        10
      )
    }
    expect(BAND_HP_STEP.common).toBe(1)
    // HP never falls at a band entry.
    for (const tier of ["uncommon", "rare", "epic"] as const) {
      const entry = BALANCE_TIER_ENTRY_STAGE[tier]
      expect(stageHpScale(entry)).toBeGreaterThanOrEqual(stageHpScale(entry - 1))
    }
  })

  it("gives the boss BOSS_HP_FACTOR on top of the shared rule, so bossStats follows", () => {
    const unfactored = Math.round(
      ENEMY_ARCHETYPE_STATS.boss.hp * stageHpScale(20) * TIME_HP_DAMAGE_RISE ** (1 / 3)
    )
    expect(bossStats(1, 20, "normal").hp).toBe(Math.round(unfactored * BOSS_HP_FACTOR))
    // Rewritten (old: the elite is x10 grunt HP). Reason: user decision 2026-10-30: mini-boss = 50% of boss HP.
    expect(scaleEnemyStats("elite", 0, 20).hp).toBe(
      Math.round(0.5 * scaleEnemyStats("boss", 0, 20).hp)
    )
  })

  it("raises speed by 0.5% per stage up to x1.2 at stage 41", () => {
    expect(stageSpeedMultiplier(1)).toBe(1)
    expect(scaleEnemyStats("runner", 0, 21).moveSpeed).toBe(Math.round(130 * 1.1))
    expect(scaleEnemyStats("runner", 0, 41).moveSpeed).toBe(Math.round(130 * 1.2))
    expect(scaleEnemyStats("runner", 0, 50).moveSpeed).toBe(Math.round(130 * 1.2))
  })
})

// Feature 041 T001 (US1, US2; FR-001 to FR-010; research R2, data-model "Strength step"):
// regular enemies (every type except the boss and the elite) take their HP and damage from a
// step table over stage time; the boss and the elite keep the smooth rise of feature 016.
describe("regular strength steps (feature 041)", () => {
  const STEPPED_ARCHETYPES = ENEMY_ARCHETYPES.filter(
    (archetype) => archetype !== "boss" && archetype !== "elite"
  )
  const stepStartMs = (stageNumber: number, stepIndex: number): number =>
    Math.round(REGULAR_STRENGTH_STEPS[stepIndex].fromFraction * stageLengthMs(stageNumber))

  it("has the six rows of research R2, frozen", () => {
    expect(REGULAR_STRENGTH_STEPS).toEqual([
      { fromFraction: 0, hp: 0.08, damage: 1 },
      { fromFraction: 2 / 15, hp: 0.6, damage: 1.3 },
      { fromFraction: 1 / 3, hp: 1.5, damage: 1.9 },
      { fromFraction: 1 / 2, hp: 2.6, damage: 2.7 },
      { fromFraction: 2 / 3, hp: 3.8, damage: 3.9 },
      { fromFraction: 5 / 6, hp: 6.5, damage: 6.5 },
    ])
    expect(Object.isFrozen(REGULAR_STRENGTH_STEPS)).toBe(true)
    for (const step of REGULAR_STRENGTH_STEPS) expect(Object.isFrozen(step)).toBe(true)
  })

  it("starts the steps at 0:00, 2:00, 5:00, 7:30, 10:00 and 12:30 on stages 1 and 50 (FR-005)", () => {
    for (const stageNumber of [1, 50]) {
      expect(REGULAR_STRENGTH_STEPS.map((_, index) => stepStartMs(stageNumber, index))).toEqual([
        0, 120_000, 300_000, 450_000, 600_000, 750_000,
      ])
    }
  })

  it("rises strictly in HP and damage from row to row (FR-006)", () => {
    for (let index = 1; index < REGULAR_STRENGTH_STEPS.length; index++) {
      const before = REGULAR_STRENGTH_STEPS[index - 1]
      const step = REGULAR_STRENGTH_STEPS[index]
      expect(step.fromFraction).toBeGreaterThan(before.fromFraction)
      expect(step.hp).toBeGreaterThan(before.hp)
      expect(step.damage).toBeGreaterThan(before.damage)
    }
  })

  it("ends within 10% of TIME_HP_DAMAGE_RISE (FR-007)", () => {
    const last = REGULAR_STRENGTH_STEPS[REGULAR_STRENGTH_STEPS.length - 1]
    expect(Math.abs(last.hp - TIME_HP_DAMAGE_RISE) / TIME_HP_DAMAGE_RISE).toBeLessThanOrEqual(0.1)
    expect(Math.abs(last.damage - TIME_HP_DAMAGE_RISE) / TIME_HP_DAMAGE_RISE).toBeLessThanOrEqual(
      0.1
    )
  })

  it("regularStrengthAt returns the shared row: the first below 0, the last at and past the stage length", () => {
    const first = REGULAR_STRENGTH_STEPS[0]
    const last = REGULAR_STRENGTH_STEPS[REGULAR_STRENGTH_STEPS.length - 1]
    expect(regularStrengthAt(1, -5)).toBe(first)
    expect(regularStrengthAt(1, 0)).toBe(first)
    expect(regularStrengthAt(1, LENGTH)).toBe(last)
    expect(regularStrengthAt(50, LENGTH * 3)).toBe(last)
  })

  it("changes exactly at each step time, in whole ms, on stages 1 and 50 (FR-005)", () => {
    for (const stageNumber of [1, 50]) {
      for (let index = 1; index < REGULAR_STRENGTH_STEPS.length; index++) {
        const startMs = stepStartMs(stageNumber, index)
        expect(regularStrengthAt(stageNumber, startMs - 1), `${stageNumber} ${startMs - 1}`).toBe(
          REGULAR_STRENGTH_STEPS[index - 1]
        )
        expect(regularStrengthAt(stageNumber, startMs), `${stageNumber} ${startMs}`).toBe(
          REGULAR_STRENGTH_STEPS[index]
        )
        for (const archetype of ["grunt", "runner"] as const) {
          const before = scaleEnemyStats(archetype, startMs - 1, stageNumber)
          const after = scaleEnemyStats(archetype, startMs, stageNumber)
          expect(after.hp, `${archetype} ${stageNumber} ${startMs}`).toBeGreaterThan(before.hp)
          expect(after.damage, `${archetype} ${stageNumber} ${startMs}`).toBeGreaterThan(
            before.damage
          )
        }
      }
      expect(regularStrengthAt(stageNumber, 119_999)).toBe(REGULAR_STRENGTH_STEPS[0])
      expect(regularStrengthAt(stageNumber, 120_000)).toBe(REGULAR_STRENGTH_STEPS[1])
    }
  })

  it("keeps HP and damage constant between two step times on stages 1 and 50 (US2 scenario 2)", () => {
    for (const stageNumber of [1, 50]) {
      for (let index = 0; index < REGULAR_STRENGTH_STEPS.length; index++) {
        const startMs = stepStartMs(stageNumber, index)
        const endMs =
          index + 1 < REGULAR_STRENGTH_STEPS.length
            ? stepStartMs(stageNumber, index + 1) - 1
            : LENGTH
        for (const archetype of STEPPED_ARCHETYPES) {
          const atStart = scaleEnemyStats(archetype, startMs, stageNumber)
          for (const stageTimeMs of [startMs + 1, Math.round((startMs + endMs) / 2), endMs]) {
            const stats = scaleEnemyStats(archetype, stageTimeMs, stageNumber)
            expect([stats.hp, stats.damage], `${archetype} ${stageNumber} ${stageTimeMs}`).toEqual([
              atStart.hp,
              atStart.damage,
            ])
          }
        }
      }
    }
  })

  it("scales every type but the boss and the elite by the step (splitter copy included)", () => {
    expect(STEPPED_ARCHETYPES).toContain("splitterCopy")
    expect(STEPPED_ARCHETYPES).toHaveLength(ENEMY_ARCHETYPES.length - 2)
    for (let stageNumber = 1; stageNumber <= STAGE_COUNT; stageNumber++) {
      for (const stageTimeMs of [0, 119_999, 120_000, 300_000, 450_000, 600_000, 750_000, LENGTH]) {
        const step = regularStrengthAt(stageNumber, stageTimeMs)
        for (const archetype of STEPPED_ARCHETYPES) {
          const base = ENEMY_ARCHETYPE_STATS[archetype]
          const stats = scaleEnemyStats(archetype, stageTimeMs, stageNumber)
          expect(stats.hp, `${archetype} ${stageNumber} ${stageTimeMs}`).toBe(
            Math.max(1, Math.round(base.hp * step.hp * stageHpScale(stageNumber)))
          )
          expect(stats.damage, `${archetype} ${stageNumber} ${stageTimeMs}`).toBe(
            Math.round(base.damage * step.damage * stageDamageScale(stageNumber))
          )
        }
      }
    }
  })

  it("gives the stage-1 grunt 19 HP in the opening and 140 HP from 2:00", () => {
    expect(scaleEnemyStats("grunt", 0, 1).hp).toBe(19)
    expect(scaleEnemyStats("grunt", 119_999, 1).hp).toBe(19)
    expect(scaleEnemyStats("grunt", 120_000, 1).hp).toBe(140)
    expect(scaleEnemyStats("grunt", 299_999, 1).hp).toBe(140)
  })

  it("keeps the opening damage of today at 00:00, round(base x stage damage scale) (FR-004)", () => {
    for (let stageNumber = 1; stageNumber <= STAGE_COUNT; stageNumber++) {
      for (const archetype of STEPPED_ARCHETYPES) {
        const expected = Math.round(
          ENEMY_ARCHETYPE_STATS[archetype].damage * stageDamageScale(stageNumber)
        )
        for (const stageTimeMs of [0, 60_000, 119_999]) {
          expect(
            scaleEnemyStats(archetype, stageTimeMs, stageNumber).damage,
            `${archetype} ${stageNumber} ${stageTimeMs}`
          ).toBe(expected)
        }
        expect(scaleEnemyStats(archetype, 0, stageNumber).damage).toBe(
          smoothRiseStats(archetype, 0, stageNumber).damage
        )
      }
    }
  })

  it("keeps the boss's and the elite's HP and damage of the smooth rise (FR-009)", () => {
    for (const stageNumber of [1, 20, 50]) {
      for (const stageTimeMs of [0, 180_000, 300_000, 600_000, 900_000]) {
        for (const archetype of ["boss", "elite"] as const) {
          const stats = scaleEnemyStats(archetype, stageTimeMs, stageNumber)
          const smooth = smoothRiseStats(archetype, stageTimeMs, stageNumber)
          expect([stats.hp, stats.damage], `${archetype} ${stageNumber} ${stageTimeMs}`).toEqual([
            smooth.hp,
            smooth.damage,
          ])
        }
      }
    }
  })

  it("keeps bossStats of the smooth rise on both difficulties (FR-009)", () => {
    for (let stageNumber = 1; stageNumber <= STAGE_COUNT; stageNumber++) {
      for (const bossIndex of [1, 2, 3] as const) {
        const smooth = smoothRiseStats("boss", bossTimesMs(stageNumber)[bossIndex - 1], stageNumber)
        expect(bossStats(bossIndex, stageNumber, "normal")).toEqual(smooth)
        expect(bossStats(bossIndex, stageNumber, "hard")).toEqual({
          ...smooth,
          hp: Math.round(smooth.hp * HARD_BOSS_HP_MULTIPLIER),
          damage: Math.round(smooth.damage * HARD_BOSS_DAMAGE_MULTIPLIER),
        })
      }
    }
  })

  it("gives every type at least 1 HP at stage time 0 on stages 1 to 50", () => {
    for (let stageNumber = 1; stageNumber <= STAGE_COUNT; stageNumber++) {
      for (const archetype of ENEMY_ARCHETYPES) {
        expect(scaleEnemyStats(archetype, 0, stageNumber).hp).toBeGreaterThanOrEqual(1)
      }
    }
  })

  it("keeps speed, XP and gold of every type as before (FR-009)", () => {
    for (const stageNumber of [1, 20, 50]) {
      for (const stageTimeMs of [0, 119_999, 120_000, 450_000, 750_000, LENGTH, LENGTH * 2]) {
        for (const archetype of ENEMY_ARCHETYPES) {
          const stats = scaleEnemyStats(archetype, stageTimeMs, stageNumber)
          const smooth = smoothRiseStats(archetype, stageTimeMs, stageNumber)
          expect(
            [stats.moveSpeed, stats.xpValue, stats.goldValue],
            `${archetype} ${stageNumber} ${stageTimeMs}`
          ).toEqual([smooth.moveSpeed, smooth.xpValue, smooth.goldValue])
        }
      }
    }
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
  // The boss's HP carries BOSS_HP_FACTOR (feature 016 T022); stage 1 has stageHpScale 1.
  const baseHp = ENEMY_ARCHETYPE_STATS.boss.hp * BOSS_HP_FACTOR

  it("scales a boss with the stage time of its boss minute (FR-015)", () => {
    expect(bossStats(1, 1, "normal").hp).toBe(Math.round(baseHp * TIME_HP_DAMAGE_RISE ** (1 / 3)))
    expect(bossStats(2, 1, "normal").hp).toBe(Math.round(baseHp * TIME_HP_DAMAGE_RISE ** (2 / 3)))
    expect(bossStats(3, 1, "normal").hp).toBe(Math.round(baseHp * TIME_HP_DAMAGE_RISE))
    expect(bossStats(1, 1, "normal")).toEqual(scaleEnemyStats("boss", bossTimesMs(1)[0], 1))
    expect(bossStats(3, 30, "normal")).toEqual(scaleEnemyStats("boss", bossTimesMs(30)[2], 30))
  })

  // Rewritten (old: about x1.52 for boss 1 and x3.52 for boss 3, from 1.15 ** 9). Reason:
  // feature 016 T023: TIME_HP_DAMAGE_RISE is 6.9, so x1.90 and x6.9.
  it("is about x1.90 the base for boss 1 and x6.9 for boss 3", () => {
    expect(bossStats(1, 1, "normal").hp / baseHp).toBeCloseTo(6.9 ** (1 / 3), 2)
    expect(bossStats(3, 1, "normal").hp / baseHp).toBeCloseTo(6.9, 2)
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
  // feature 016: the table now holds the five special types; the caster is gone (FR-002, FR-011)
  it("has grunt, runner and brute at stage 1 and the special types at 3, 6, 9, 13 and 16", () => {
    expect(ENEMY_START_STAGE).toEqual({
      grunt: 1,
      runner: 1,
      brute: 1,
      swarmer: 3,
      shaman: 6,
      bomber: 9,
      shieldbearer: 13,
      splitter: 16,
    })
    expect(REGULAR_ARCHETYPES.map((archetype) => ENEMY_START_STAGE[archetype])).toEqual([
      1, 1, 1, 3, 6, 9, 13, 16,
    ])
  })
})

describe("archetype lists (feature 016, research R1)", () => {
  it("lists the special types in start-stage order", () => {
    expect(SPECIAL_ARCHETYPES).toEqual(["swarmer", "shaman", "bomber", "shieldbearer", "splitter"])
  })

  it("lists the regular types as grunt, runner, brute and the special types", () => {
    expect(REGULAR_ARCHETYPES).toEqual(["grunt", "runner", "brute", ...SPECIAL_ARCHETYPES])
  })

  it("holds all 11 types and no caster", () => {
    expect(ENEMY_ARCHETYPES).toHaveLength(11)
    expect([...ENEMY_ARCHETYPES].sort()).toEqual(
      [
        "grunt",
        "runner",
        "brute",
        "swarmer",
        "shaman",
        "bomber",
        "shieldbearer",
        "splitter",
        "splitterCopy",
        "elite",
        "boss",
      ].sort()
    )
    expect(ENEMY_ARCHETYPES as readonly string[]).not.toContain("caster")
    expect(Object.keys(ENEMY_ARCHETYPE_STATS).sort()).toEqual([...ENEMY_ARCHETYPES].sort())
    expect(Object.keys(ENEMY_TRAITS).sort()).toEqual([...ENEMY_ARCHETYPES].sort())
  })
})

describe("ENEMY_TRAITS (research R1, R14)", () => {
  it("is melee for every type except the shaman and the bomber", () => {
    const notMelee = ENEMY_ARCHETYPES.filter((archetype) => !ENEMY_TRAITS[archetype].melee)
    expect(notMelee).toEqual(expect.arrayContaining(["shaman", "bomber"]))
    expect(notMelee).toHaveLength(2)
  })

  it("has the behaviour of each type", () => {
    expect(ENEMY_TRAITS.shaman.behaviour).toBe("ranged")
    expect(ENEMY_TRAITS.bomber.behaviour).toBe("bomber")
    expect(ENEMY_TRAITS.shieldbearer.behaviour).toBe("shield")
    expect(ENEMY_TRAITS.splitter.behaviour).toBe("splitter")
    for (const archetype of [
      "grunt",
      "runner",
      "brute",
      "swarmer",
      "splitterCopy",
      "elite",
      "boss",
    ] as const) {
      expect(ENEMY_TRAITS[archetype].behaviour, archetype).toBe("chase")
    }
  })

  it("has the looks of research R14", () => {
    const look = (archetype: EnemyArchetype) => ENEMY_TRAITS[archetype].look
    expect(look("swarmer").scale).toBe(0.6)
    expect(look("shaman").scale).toBe(1.0)
    expect(look("bomber").scale).toBe(0.9)
    expect(look("shieldbearer").scale).toBe(1.2)
    expect(look("splitter").scale).toBe(1.3)
    expect(look("splitterCopy").scale).toBe(0.7)
    // Rewritten (old: elite look scale 1.5). Reason: feature 016 T007 / plan review round 2: the
    // x1.5 is applied once by the stage director, the scene and the isElite radius factor, so
    // the table scale is 1 and the elite is not scaled twice.
    expect(look("elite")).toEqual({ tint: ELITE_TINT, scale: 1 })
    for (const archetype of ["grunt", "runner", "brute", "boss"] as const) {
      expect(look(archetype), archetype).toEqual({ tint: null, scale: 1 })
    }
    // Every new type has its own tint; the copy shares the splitter's.
    const tints = SPECIAL_ARCHETYPES.map((archetype) => look(archetype).tint)
    expect(tints.every((tint) => tint !== null)).toBe(true)
    expect(new Set(tints).size).toBe(SPECIAL_ARCHETYPES.length)
    expect(look("splitterCopy").tint).toBe(look("splitter").tint)
    expect(look("elite").tint).not.toBeNull()
  })
})

// Feature 016 T034 (user decision 2026-10-30: mini-boss = 50% of boss HP). Rewritten (old: the elite
// is clamped to the boss HP, min(10 x grunt HP, boss HP)). Reason: user decision 2026-10-30:
// mini-boss = 50% of boss HP. Neither StageDirector.spawnMiniBoss nor RunScene.hydrateEnemies
// applies a difficulty or HP factor to the elite (its x1.5 is the sprite scale only), so the spawned
// HP is `scaleEnemyStats("elite", t, s).hp`; the boss path adds HARD_BOSS_HP_MULTIPLIER on hard.
describe("elite HP is 50% of the boss (T034)", () => {
  it("ELITE_BOSS_HP_SHARE is 0.5", () => {
    expect(ELITE_BOSS_HP_SHARE).toBe(0.5)
  })

  it("equals round(0.5 x boss HP) on every stage and every whole minute 0..15, below the boss on both difficulties", () => {
    for (let stageNumber = 1; stageNumber <= STAGE_COUNT; stageNumber++) {
      for (let minute = 0; minute <= 15; minute++) {
        const stageTimeMs = minute * 60_000
        const elite = scaleEnemyStats("elite", stageTimeMs, stageNumber).hp
        const boss = scaleEnemyStats("boss", stageTimeMs, stageNumber).hp
        expect(elite, `stage ${stageNumber} minute ${minute}`).toBe(Math.round(0.5 * boss))
        expect(elite).toBeLessThan(boss)
        expect(elite).toBeLessThan(Math.round(boss * HARD_BOSS_HP_MULTIPLIER))
      }
    }
  })

  it("holds on stage 1 just after boss 1 (05:01), and bossStats still equals the boss path", () => {
    const stageTimeMs = 5 * 60_000 + 1_000
    expect(scaleEnemyStats("elite", stageTimeMs, 1).hp).toBe(
      Math.round(0.5 * scaleEnemyStats("boss", stageTimeMs, 1).hp)
    )
    expect(bossStats(1, 1, "normal").hp).toBe(scaleEnemyStats("boss", bossTimesMs(1)[0], 1).hp)
  })
})

// Feature 038 T009 (US4, FR-010; research R8; data-model section 3): a saved enemy comes back with
// the strength it spawned with, not re-scaled to the save time. An entry without it (a save made
// before 038) or with a broken one (the record check does not look at it, research R2) re-scales
// all three to the save time, as before.
describe("restoredEnemyStats (feature 038)", () => {
  const STAGE = 1
  const ONE_MINUTE_MS = 60_000
  const FIVE_MINUTES_MS = 5 * 60_000
  const spawnedAtOneMinute = scaleEnemyStats("grunt", ONE_MINUTE_MS, STAGE)
  const scaledAtSaveTime = scaleEnemyStats("grunt", FIVE_MINUTES_MS, STAGE)

  /** US4 scenario 1: a grunt from 1:00 with 40 max HP and 20 HP left, saved at 5:00. */
  const savedGrunt = (overrides: Partial<Record<keyof EnemySnapshot, unknown>> = {}) =>
    ({
      archetypeId: "grunt",
      isElite: false,
      x: 0,
      y: 0,
      hp: 20,
      maxHp: 40,
      damage: spawnedAtOneMinute.damage,
      moveSpeed: spawnedAtOneMinute.moveSpeed,
      ...overrides,
    }) as EnemySnapshot

  it("returns the saved max HP (as hp), damage and speed, with the type's XP and gold", () => {
    expect(restoredEnemyStats(savedGrunt(), FIVE_MINUTES_MS, STAGE)).toEqual({
      hp: 40,
      damage: spawnedAtOneMinute.damage,
      moveSpeed: spawnedAtOneMinute.moveSpeed,
      xpValue: scaledAtSaveTime.xpValue,
      goldValue: scaledAtSaveTime.goldValue,
    })
  })

  it("differs from the save-time strength, so a re-scale would show", () => {
    expect(scaledAtSaveTime.damage).not.toBe(spawnedAtOneMinute.damage)
    expect(scaledAtSaveTime.moveSpeed).not.toBe(spawnedAtOneMinute.moveSpeed)
  })

  it("re-scales all three to the save time for an entry saved before 038", () => {
    const before038: EnemySnapshot = { archetypeId: "grunt", isElite: false, x: 0, y: 0, hp: 20 }

    expect(restoredEnemyStats(before038, FIVE_MINUTES_MS, STAGE)).toEqual(scaledAtSaveTime)
  })

  it.each([
    ["maxHp", undefined],
    ["maxHp", null],
    ["maxHp", 0],
    ["damage", -3],
    ["damage", Number.NaN],
    ["moveSpeed", Number.POSITIVE_INFINITY],
    ["moveSpeed", "72"],
  ])("re-scales all three, never a mix, when %s is %s", (field, value) => {
    const saved = savedGrunt({ [field]: value })

    expect(restoredEnemyStats(saved, FIVE_MINUTES_MS, STAGE)).toEqual(scaledAtSaveTime)
  })

  it("keeps an elite's saved strength", () => {
    const spawned = scaleEnemyStats("elite", 2 * ONE_MINUTE_MS, 4)
    const saved: EnemySnapshot = {
      archetypeId: "elite",
      isElite: true,
      x: 0,
      y: 0,
      hp: 10,
      maxHp: spawned.hp,
      damage: spawned.damage,
      moveSpeed: spawned.moveSpeed,
    }

    expect(restoredEnemyStats(saved, 11 * ONE_MINUTE_MS, 4)).toEqual(spawned)
  })

  it("keeps a splitter copy's saved strength and its share of the parent's XP and gold", () => {
    const saved: EnemySnapshot = {
      archetypeId: "splitterCopy",
      isElite: false,
      x: 0,
      y: 0,
      hp: 5,
      xpValue: 2,
      goldValue: 3,
      maxHp: 70,
      damage: 9,
      moveSpeed: 101,
    }

    expect(restoredEnemyStats(saved, FIVE_MINUTES_MS, STAGE)).toEqual({
      hp: 70,
      damage: 9,
      moveSpeed: 101,
      xpValue: 2,
      goldValue: 3,
    })
  })

  it("takes a copy's XP and gold from the table when the entry has none", () => {
    const saved: EnemySnapshot = { archetypeId: "splitterCopy", isElite: false, x: 0, y: 0, hp: 5 }

    expect(restoredEnemyStats(saved, FIVE_MINUTES_MS, STAGE)).toEqual(
      scaleEnemyStats("splitterCopy", FIVE_MINUTES_MS, STAGE)
    )
  })

  it("ignores XP and gold on an entry that is not a splitter copy", () => {
    const stats = restoredEnemyStats(
      savedGrunt({ xpValue: 99, goldValue: 99 }),
      FIVE_MINUTES_MS,
      STAGE
    )

    expect(stats.xpValue).toBe(ENEMY_ARCHETYPE_STATS.grunt.xpValue)
    expect(stats.goldValue).toBe(ENEMY_ARCHETYPE_STATS.grunt.goldValue)
  })
})
