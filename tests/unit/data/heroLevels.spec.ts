import { describe, it, expect } from "vitest"
import {
  HERO_CONFIGS,
  MAX_HERO_LEVEL,
  XP_PER_HERO_LEVEL,
  HERO_XP_PER_WAVE,
  HERO_XP_VICTORY_BONUS,
  computeHeroLevelBonus,
  getHeroConfig,
  heroLevelBonusFromXp,
  heroLevelFromXp,
  heroLevelProgress,
  heroXpForRun,
} from "@/data/heroes.config"
import type { StatBlock } from "@/types/character"

describe("level constants and growth table (FR-002)", () => {
  it("uses 1000 XP per level and a cap of 50", () => {
    expect(XP_PER_HERO_LEVEL).toBe(1000)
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

describe("heroLevelFromXp", () => {
  it.each([
    [0, 1],
    [999, 1],
    [1000, 2],
    [2400, 3],
    [49000, 50],
    [1e9, 50],
    [-5, 1],
    [NaN, 1],
  ])("maps %s XP to level %s", (xp, level) => {
    expect(heroLevelFromXp(xp)).toBe(level)
  })
})

describe("heroLevelProgress", () => {
  it("reports the ratio towards the next level", () => {
    const progress = heroLevelProgress(2400)
    expect(progress.level).toBe(3)
    expect(progress.ratio).toBeCloseTo(0.4, 6)
    expect(progress.isMax).toBe(false)
  })

  it("is full and max at the cap", () => {
    expect(heroLevelProgress(49000)).toEqual({ level: 50, ratio: 1, isMax: true })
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

describe("heroLevelBonusFromXp", () => {
  it("derives the level from XP", () => {
    expect(heroLevelBonusFromXp("warrior", 3000)).toEqual({ hp: 24, def: 1.5 })
  })

  it("is empty with no XP", () => {
    expect(heroLevelBonusFromXp("warrior", 0)).toEqual({})
  })
})

describe("heroXpForRun", () => {
  it("locks the XP constants", () => {
    expect(HERO_XP_PER_WAVE).toBe(50)
    expect(HERO_XP_VICTORY_BONUS).toBe(500)
  })

  it("awards nothing for zero waves without a victory", () => {
    expect(heroXpForRun(0, false)).toBe(0)
  })

  it("awards 50 XP per wave survived", () => {
    expect(heroXpForRun(3, false)).toBe(150)
  })

  it("adds the victory bonus", () => {
    expect(heroXpForRun(3, true)).toBe(650)
    expect(heroXpForRun(20, true)).toBe(1500)
  })
})
