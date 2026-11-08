import { describe, it, expect } from "vitest"
import {
  HERO_CONFIGS,
  MAX_HERO_LEVEL,
  HERO_XP_PER_STAGE_MINUTE,
  HERO_XP_TABLE,
  computeHeroLevelBonus,
  getHeroConfig,
  heroLevelBonusFromXp,
  heroLevelFromXp,
  heroLevelProgress,
  heroXpFactor,
  heroXpForRun,
  xpForLevel,
  xpToNextLevel,
} from "@/data/heroes.config"
import { PACING_BASELINE } from "./fixtures/pacingBaseline"
import {
  FIRST_WIN_RATE,
  WIN_RATE,
  bandGearedLevel,
  hoursOnStage,
  heroXpPerHour,
  runEnds,
  wallSecondsOfEnd,
} from "./helpers/frontierModel"
import type { StatBlock } from "@/types/character"

describe("level constants and growth table (FR-002)", () => {
  it("has a cap of 50", () => {
    expect(MAX_HERO_LEVEL).toBe(50)
  })

  it("has no unread startingWeaponId field (feature 028)", () => {
    for (const hero of HERO_CONFIGS) {
      expect("startingWeaponId" in hero).toBe(false)
    }
  })

  it("locks the per-hero levelGrowth values", () => {
    expect(getHeroConfig("warrior")?.levelGrowth).toEqual({ hp: 8, def: 0.5 })
    expect(getHeroConfig("mage")?.levelGrowth).toEqual({
      hp: 2,
      atk: 1,
      critChance: 0.01,
      critDmg: 0.05,
    })
    expect(getHeroConfig("archer")?.levelGrowth).toEqual({
      hp: 2,
      moveSpeed: 3,
      attackSpeed: 0.05,
    })
  })
})

// feature 014: rising XP curve
describe("xpToNextLevel and HERO_XP_TABLE", () => {
  it("pins the cost of a level", () => {
    expect(xpToNextLevel(1)).toBe(110)
    expect(xpToNextLevel(9)).toBe(2720)
    expect(xpToNextLevel(24)).toBe(17180)
    expect(xpToNextLevel(49)).toBe(30640)
  })

  it("rises strictly for levels 1..49", () => {
    for (let level = 1; level < 49; level++) {
      expect(xpToNextLevel(level + 1)).toBeGreaterThan(xpToNextLevel(level))
    }
  })

  it("has a cumulative table indexed by level", () => {
    expect(HERO_XP_TABLE[1]).toBe(0)
    expect(HERO_XP_TABLE[50]).toBe(818310)
    for (let level = 1; level < 50; level++) {
      expect(HERO_XP_TABLE[level + 1] - HERO_XP_TABLE[level]).toBe(xpToNextLevel(level))
    }
    for (let level = 1; level <= 50; level++) expect(xpForLevel(level)).toBe(HERO_XP_TABLE[level])
  })
})

describe("heroLevelFromXp", () => {
  it("maps each table boundary and one XP below it", () => {
    for (let level = 1; level <= 50; level++) {
      expect(heroLevelFromXp(HERO_XP_TABLE[level])).toBe(level)
      if (level > 1) expect(heroLevelFromXp(HERO_XP_TABLE[level] - 1)).toBe(level - 1)
    }
  })

  it.each([
    [0, 1],
    [109, 1],
    [110, 2],
    [1e9, 50],
    [-5, 1],
    [NaN, 1],
  ])("maps %s XP to level %s", (xp, level) => {
    expect(heroLevelFromXp(xp)).toBe(level)
  })

  it("stays at level 50 past the table", () => {
    expect(heroLevelFromXp(HERO_XP_TABLE[50] + 1_000_000)).toBe(50)
  })
})

describe("heroLevelProgress", () => {
  it("reports the ratio towards the next level", () => {
    const halfway = HERO_XP_TABLE[10] + xpToNextLevel(10) / 2
    const progress = heroLevelProgress(halfway)
    expect(progress.level).toBe(10)
    expect(progress.ratio).toBeCloseTo(0.5, 6)
    expect(progress.isMax).toBe(false)
  })

  it("is full and max at the cap", () => {
    expect(heroLevelProgress(HERO_XP_TABLE[50])).toEqual({ level: 50, ratio: 1, isMax: true })
    expect(heroLevelProgress(1e9)).toEqual({ level: 50, ratio: 1, isMax: true })
  })

  it("has ratio 0 at 0 XP", () => {
    expect(heroLevelProgress(0).ratio).toBe(0)
  })

  it("treats bad XP as 0", () => {
    expect(heroLevelProgress(NaN)).toEqual({ level: 1, ratio: 0, isMax: false })
    expect(heroLevelProgress(-5)).toEqual({ level: 1, ratio: 0, isMax: false })
  })
})

describe("computeHeroLevelBonus", () => {
  it("is empty at level 1", () => {
    expect(computeHeroLevelBonus("warrior", 1)).toEqual({})
  })

  it("scales the warrior growth", () => {
    expect(computeHeroLevelBonus("warrior", 4)).toEqual({ hp: 24, def: 1.5 })
  })

  it("has no float noise for the archer", () => {
    expect(computeHeroLevelBonus("archer", 4)).toEqual({ hp: 6, moveSpeed: 9, attackSpeed: 0.15 })
  })

  it("gives the mage level-50 bonus", () => {
    expect(computeHeroLevelBonus("mage", 50)).toEqual({
      hp: 98,
      atk: 49,
      critChance: 0.49,
      critDmg: 2.45,
    })
  })

  it("clamps levels above the cap", () => {
    expect(computeHeroLevelBonus("mage", 99)).toEqual(computeHeroLevelBonus("mage", 50))
  })

  it("clamps level 0 to level 1", () => {
    expect(computeHeroLevelBonus("warrior", 0)).toEqual(computeHeroLevelBonus("warrior", 1))
  })

  it("returns an empty block for an unknown hero", () => {
    expect(computeHeroLevelBonus("unknown", 10)).toEqual({})
  })

  it("matches (level - 1) * gain with at most 2 decimals for every hero and level", () => {
    expect(HERO_CONFIGS).toHaveLength(3)
    let checkedValues = 0
    for (const hero of HERO_CONFIGS) {
      const growth = hero.levelGrowth
      // Literal cap: the constant itself is locked in the first describe block.
      for (let level = 1; level <= 50; level++) {
        const bonus = computeHeroLevelBonus(hero.id, level)
        for (const key of Object.keys(growth) as Array<keyof StatBlock>) {
          const gain = growth[key] ?? 0
          const expected = Number(((level - 1) * gain).toFixed(2))
          const actual = bonus[key] ?? 0
          expect(actual).toBe(expected)
          expect(Number(actual.toFixed(2))).toBe(actual)
          checkedValues++
        }
      }
    }
    // Warrior 2 keys + Mage 4 keys + Archer 3 keys, 50 levels each
    expect(checkedValues).toBe(9 * 50)
  })
})

describe("xpForLevel (feature 014: cumulative XP to reach a level)", () => {
  it("is 0 at level 1 and matches heroLevelFromXp at each boundary", () => {
    expect(xpForLevel(1)).toBe(0)
    for (let level = 1; level <= MAX_HERO_LEVEL; level++) {
      expect(heroLevelFromXp(xpForLevel(level))).toBe(level)
      if (level > 1) expect(heroLevelFromXp(xpForLevel(level) - 1)).toBe(level - 1)
    }
  })

  it("clamps the level to 1..50", () => {
    expect(xpForLevel(0)).toBe(0)
    expect(xpForLevel(99)).toBe(xpForLevel(MAX_HERO_LEVEL))
  })
})

describe("heroLevelBonusFromXp", () => {
  it("derives the level from XP", () => {
    expect(heroLevelBonusFromXp("warrior", xpForLevel(4))).toEqual({ hp: 24, def: 1.5 })
  })

  it("is empty with no XP", () => {
    expect(heroLevelBonusFromXp("warrior", 0)).toEqual({})
  })
})

// Feature 015 T012 (research R8; FR-043): "feature 015: waves replaced by stage time". The per-wave
// cases (50 XP per wave scaled by the wave length, `heroXpForRun(stage, waves, victory)`) are
// rewritten on stage time: XP per stage minute, a win doubles, and the stage no longer matters.
describe("heroXpForRun (feature 015: XP per stage minute, win doubles)", () => {
  it("pins the XP per stage minute (fitted in T012 by bisection, 1 decimal)", () => {
    expect(HERO_XP_PER_STAGE_MINUTE).toBe(154.6)
  })

  it("is the XP per minute times the minutes, rounded", () => {
    expect(heroXpForRun(0, false)).toBe(0)
    expect(heroXpForRun(60_000, false)).toBe(Math.round(HERO_XP_PER_STAGE_MINUTE))
    expect(heroXpForRun(900_000, false)).toBe(Math.round(HERO_XP_PER_STAGE_MINUTE * 15))
  })

  it("gives half the XP for half the stage time", () => {
    const half = heroXpForRun(450_000, false)
    const whole = heroXpForRun(900_000, false)
    expect(Math.abs(whole - 2 * half)).toBeLessThanOrEqual(1)
  })

  it("doubles it for a victory", () => {
    expect(heroXpForRun(900_000, true)).toBe(2 * heroXpForRun(900_000, false))
    expect(heroXpForRun(123_456, true)).toBe(2 * heroXpForRun(123_456, false))
  })

  it("does not depend on the stage (it takes none, US2 AS6)", () => {
    expect(heroXpForRun.length).toBe(2)
  })
})

describe("heroXpFactor (SC-005)", () => {
  it("is 1 on the three stages below the best clear and above", () => {
    for (const stage of [10, 11, 12, 13, 30, 50]) expect(heroXpFactor(stage, 12)).toBe(1)
  })

  it("drops by 0.75 per further stage", () => {
    expect(heroXpFactor(9, 12)).toBe(0.75)
    expect(heroXpFactor(8, 12)).toBe(0.5625)
    expect(heroXpFactor(7, 12)).toBe(0.421875)
  })

  it("never goes below 0.1", () => {
    expect(heroXpFactor(1, 50)).toBe(0.1)
  })

  it("is 1 on every stage for a hero that cleared nothing", () => {
    for (let stage = 1; stage <= 50; stage++) expect(heroXpFactor(stage, 0)).toBe(1)
  })
})

// Feature 015 T012 (research R8, R9; SC-007): "feature 015: waves replaced by stage time". The old
// model (a lost run earns and lasts half the waves) is the time-based frontier model now; the
// target is the T002 baseline (13,640 XP an hour on every stage).
describe("hero XP pacing (SC-004, SC-007)", () => {
  it.each([1, 10, 20, 30, 40, 50])("earns the baseline XP per hour on stage %s (10%%)", (stage) => {
    const baseline = PACING_BASELINE[stage].heroXpPerHour
    expect(Math.abs(heroXpPerHour(stage) / baseline - 1)).toBeLessThan(0.1)
  })

  it.each([
    [10, 40 / 60],
    [25, 12],
    [50, 60],
  ])("reaches level %s in about %s hours (10%%)", (level, hours) => {
    const reached = HERO_XP_TABLE[level] / heroXpPerHour(20)
    expect(Math.abs(reached / hours - 1)).toBeLessThan(0.1)
  })
})

// Feature 016 T019 (research R3; spec clarification Phase B; FR-024): the hero level the balance
// check gives a hero that first reaches a stage, at an 80% first-win rate.
describe("bandGearedLevel (feature 016, FR-024)", () => {
  it("uses an 80% first-win rate while the frontier model keeps 50%", () => {
    expect(FIRST_WIN_RATE).toBe(0.8)
    expect(WIN_RATE).toBe(0.5)
  })

  it("is level 1 on stage 1 and never falls with the stage", () => {
    expect(bandGearedLevel(1)).toBe(1)
    for (let stageNumber = 2; stageNumber <= 50; stageNumber++) {
      expect(bandGearedLevel(stageNumber)).toBeGreaterThanOrEqual(bandGearedLevel(stageNumber - 1))
    }
  })

  it("is capped at 50", () => {
    for (let stageNumber = 1; stageNumber <= 50; stageNumber++) {
      expect(bandGearedLevel(stageNumber)).toBeLessThanOrEqual(50)
    }
  })

  it.each([1, 8, 15, 30, 50])(
    "hours on stage %i are (1/0.8 - 1) x mean lost wall time + won wall time",
    (stageNumber) => {
      const ends = runEnds(stageNumber)
      const lostEnds = ends.filter((end) => !end.won)
      const meanLostSeconds =
        lostEnds.reduce((sum, end) => sum + wallSecondsOfEnd(end), 0) / lostEnds.length
      const wonEnd = ends.find((end) => end.won)
      if (!wonEnd) throw new Error("No won end")
      const wonSeconds = wallSecondsOfEnd(wonEnd)
      const expectedHours = ((1 / FIRST_WIN_RATE - 1) * meanLostSeconds + wonSeconds) / 3600
      expect(hoursOnStage(stageNumber)).toBeCloseTo(expectedHours, 9)
    }
  )

  it("sums the XP of the earlier stages into the level", () => {
    let xp = 0
    for (let stageNumber = 1; stageNumber < 8; stageNumber++) {
      xp += hoursOnStage(stageNumber) * heroXpPerHour(stageNumber)
    }
    expect(bandGearedLevel(8)).toBe(heroLevelFromXp(xp))
  })

  it("reports the levels of stages 1, 8, 15, 30 and 50", () => {
    const levels = [1, 8, 15, 30, 50].map(
      (stageNumber) => `${stageNumber}:${bandGearedLevel(stageNumber)}`
    )
    console.log(`Band-geared hero levels (80% first-win rate): ${levels.join("  ")}`)
    expect(levels).toHaveLength(5)
  })
})
