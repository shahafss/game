import {
  MATERIAL_FACTOR_FLOOR,
  MATERIAL_FACTOR_FULL_STAGES,
  MATERIAL_FACTOR_STEP,
} from "@/data/materialDrops.config"
import type { StatBlock } from "@/types/character"

export interface SpecialSkillConfig {
  id: string
  name: string
  cooldownMs: number
}

export interface HeroConfig {
  id: string
  name: string
  description: string
  /** Stat bonuses applied on top of BASE_CHARACTER_STATS for this archetype. */
  baseStats: StatBlock
  /** Stat gain per hero level above 1 (10% of baseStats + 2 HP). */
  levelGrowth: StatBlock
  startingWeaponId: string
  portrait: string
  specialSkill: SpecialSkillConfig
}

export const DEFAULT_HERO_ID = "warrior"

/** Highest reachable hero level; XP keeps accumulating past it. */
export const MAX_HERO_LEVEL = 50
/**
 * Hero XP awarded for every minute of stage time played, on every stage (feature 015, research
 * R8). Fitted by bisection so the time-based frontier model gives feature 014's XP per hour
 * (about 13,640) and its level anchors; see heroLevels.spec.ts.
 */
export const HERO_XP_PER_STAGE_MINUTE = 154.6
const MS_PER_MINUTE = 60_000

/** Cheapest level: the floor stops the first levels from costing a few XP (R5). */
export const XP_LEVEL_FLOOR = 100
/** Fit constants of the cost of a level, XP_CURVE_SCALE x L^POWER x e^(-L / DECAY) (R5). */
export const XP_CURVE_SCALE = 10.05
export const XP_CURVE_POWER = 2.76
export const XP_CURVE_DECAY_LEVELS = 18
/** The fitted part of a level's cost is rounded to this many XP. */
const XP_ROUNDING = 10

/** XP to go from `level` to `level + 1`, for level 1..49; rises with every level. */
export const xpToNextLevel = (level: number): number =>
  XP_LEVEL_FLOOR +
  XP_ROUNDING *
    Math.round(
      (XP_CURVE_SCALE * Math.pow(level, XP_CURVE_POWER) * Math.exp(-level / XP_CURVE_DECAY_LEVELS)) /
        XP_ROUNDING
    )

const buildXpTable = (): readonly number[] => {
  // Index 0 is unused so that the table is indexed by level.
  const table: number[] = [0, 0]
  for (let level = 1; level < MAX_HERO_LEVEL; level++) {
    table.push(table[level] + xpToNextLevel(level))
  }
  return table
}

/** Cumulative XP needed to reach each level; index = level (1..50), index 1 is 0. */
export const HERO_XP_TABLE: readonly number[] = buildXpTable()

export const HERO_CONFIGS: readonly HeroConfig[] = [
  {
    id: "warrior",
    name: "Warrior",
    description: "An armored behemoth who absorbs punishment and obliterates foes up close.",
    baseStats: { hp: 60, def: 5 },
    levelGrowth: { hp: 8, def: 0.5 },
    startingWeaponId: "sword",
    portrait: "portrait_warrior",
    specialSkill: {
      id: "titans_cleave",
      name: "Titan's Cleave",
      cooldownMs: 5000,
    },
  },
  {
    id: "mage",
    name: "Mage",
    description:
      "A glass cannon who tears through enemies with raw arcane power and critical strikes.",
    baseStats: { atk: 10, critChance: 0.1, critDmg: 0.5 },
    levelGrowth: { hp: 2, atk: 1, critChance: 0.01, critDmg: 0.05 },
    startingWeaponId: "arcane_orb",
    portrait: "portrait_mage",
    specialSkill: {
      id: "void_blink",
      name: "Void Blink",
      cooldownMs: 5000,
    },
  },
  {
    id: "archer",
    name: "Archer",
    description: "A swift hunter who overwhelms enemies with relentless speed and attack rate.",
    baseStats: { moveSpeed: 30, attackSpeed: 0.5 },
    levelGrowth: { hp: 2, moveSpeed: 3, attackSpeed: 0.05 },
    startingWeaponId: "base_arrow",
    portrait: "portrait_archer",
    specialSkill: {
      id: "arrow_storm",
      name: "Arrow Storm",
      cooldownMs: 5000,
    },
  },
]

export const getHeroConfig = (heroId: string): HeroConfig | undefined =>
  HERO_CONFIGS.find((h) => h.id === heroId)

export interface HeroLevelProgress {
  level: number
  /** Progress towards the next level, 0 <= ratio < 1; exactly 1 at the cap. */
  ratio: number
  isMax: boolean
}

const sanitizeXp = (xp: number): number => (Number.isFinite(xp) && xp > 0 ? xp : 0)

/** Cumulative XP needed to reach `level` (level 1 needs 0); the level is clamped to 1..50. */
export const xpForLevel = (level: number): number =>
  HERO_XP_TABLE[Math.min(MAX_HERO_LEVEL, Math.max(1, Math.floor(level)))]

/** Hero level from accumulated XP, 1..50 (XP past the table changes nothing). Bad XP counts as 0. */
export const heroLevelFromXp = (xp: number): number => {
  const safeXp = sanitizeXp(xp)
  let level = 1
  while (level < MAX_HERO_LEVEL && safeXp >= HERO_XP_TABLE[level + 1]) level++
  return level
}

export const heroLevelProgress = (xp: number): HeroLevelProgress => {
  const safeXp = sanitizeXp(xp)
  const level = heroLevelFromXp(safeXp)
  const isMax = level === MAX_HERO_LEVEL
  if (isMax) return { level, ratio: 1, isMax }
  const floorXp = HERO_XP_TABLE[level]
  return { level, ratio: (safeXp - floorXp) / (HERO_XP_TABLE[level + 1] - floorXp), isMax }
}

/** Stat bonus for a hero level: (level - 1) * levelGrowth, rounded to 2 decimals, zeros omitted. */
export const computeHeroLevelBonus = (heroId: string, level: number): StatBlock => {
  const growth = getHeroConfig(heroId)?.levelGrowth
  if (!growth) return {}
  const safeLevel = Number.isFinite(level) ? level : 1
  const levelsGained = Math.min(MAX_HERO_LEVEL, Math.max(1, safeLevel)) - 1
  const bonus: StatBlock = {}
  for (const key of Object.keys(growth) as Array<keyof StatBlock>) {
    const value = Math.round(levelsGained * (growth[key] ?? 0) * 100) / 100
    if (value !== 0) bonus[key] = value
  }
  return bonus
}

/** Level bonus from raw XP; the single entry point for both stat context builders. */
export const heroLevelBonusFromXp = (heroId: string, xp: number): StatBlock =>
  computeHeroLevelBonus(heroId, heroLevelFromXp(xp))

/**
 * Hero XP awarded for a run (feature 015, research R8): XP per stage minute played, so XP per
 * hour is the same on every stage; a win doubles it. The surrender path passes victory = false.
 */
export const heroXpForRun = (stageTimeMs: number, victory: boolean): number =>
  Math.round((HERO_XP_PER_STAGE_MINUTE * stageTimeMs) / MS_PER_MINUTE) * (victory ? 2 : 1)

/**
 * Share of the run's hero XP the hero keeps (feature 014 R6): full on the best-cleared stage, the 2 below it
 * and everything above, then x0.75 per stage, never below 0.1. A hero that cleared nothing gets 1.
 */
export const heroXpFactor = (stageNumber: number, heroHighestCleared: number): number =>
  heroHighestCleared <= 0
    ? 1
    : Math.max(
        MATERIAL_FACTOR_FLOOR,
        Math.pow(
          MATERIAL_FACTOR_STEP,
          Math.max(0, heroHighestCleared - stageNumber - MATERIAL_FACTOR_FULL_STAGES)
        )
      )
