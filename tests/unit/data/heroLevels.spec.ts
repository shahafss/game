import { describe, it, expect } from "vitest"
import {
  HERO_CONFIGS,
  MAX_HERO_LEVEL,
  HERO_XP_PER_WAVE,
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
import { waveSeconds } from "@/data/pacing.config"
import { waveCountForStage } from "@/data/stages.config"
import type { StatBlock } from "@/types/character"

describe("level constants and growth table (FR-002)", () => {
  it("has a cap of 50", () => {
    expect(MAX_HERO_LEVEL).toBe(50)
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

describe("heroXpForRun (feature 014: XP per wave by wave length, win doubles)", () => {
  it("locks the XP per wave", () => {
    expect(HERO_XP_PER_WAVE).toBe(50)
  })

  it("keeps the stage-1 values", () => {
    expect(heroXpForRun(1, 10, true)).toBe(1000)
    expect(heroXpForRun(1, 10, false)).toBe(500)
    expect(heroXpForRun(1, 0, false)).toBe(0)
  })

  it("scales the XP per wave by the wave length", () => {
    expect(heroXpForRun(41, 30, true)).toBe(Math.round(((50 * 30) / 22) * 30) * 2)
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

describe("hero XP pacing (SC-004)", () => {
  // 50% wins; a lost run earns and lasts exactly half the stage's waves, a won run earns the
  // doubled XP of all waves and lasts all of them.
  const xpPerHour = (stage: number): number => {
    const waves = waveCountForStage(stage)
    const seconds = waveSeconds(stage)
    const xp = 0.5 * heroXpForRun(stage, waves / 2, false) + 0.5 * heroXpForRun(stage, waves, true)
    const runSeconds = 0.5 * (waves / 2) * seconds + 0.5 * waves * seconds
    return (xp / runSeconds) * 3600
  }

  it.each([1, 5, 20, 41, 50])("earns 13,636 XP per hour on stage %s (1%%)", (stage) => {
    expect(Math.abs(xpPerHour(stage) / 13636 - 1)).toBeLessThan(0.01)
  })

  it.each([
    [10, 0.667],
    [25, 12],
    [50, 60],
  ])("reaches level %s in about %s hours (15%%)", (level, hours) => {
    const reached = HERO_XP_TABLE[level] / xpPerHour(20)
    expect(Math.abs(reached / hours - 1)).toBeLessThan(0.15)
  })
})
