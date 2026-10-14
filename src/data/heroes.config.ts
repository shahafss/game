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

/** Hero XP needed for each level. */
export const XP_PER_HERO_LEVEL = 1000
/** Highest reachable hero level; XP keeps accumulating past it. */
export const MAX_HERO_LEVEL = 50
/** Hero XP awarded for every wave survived in a run. */
export const HERO_XP_PER_WAVE = 50
/** Extra hero XP awarded for winning a run. */
export const HERO_XP_VICTORY_BONUS = 500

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

/** Hero level from accumulated XP: min(50, 1 + floor(xp / 1000)), 1..50. Bad XP counts as 0. */
export const heroLevelFromXp = (xp: number): number =>
  Math.min(MAX_HERO_LEVEL, 1 + Math.floor(sanitizeXp(xp) / XP_PER_HERO_LEVEL))

export const heroLevelProgress = (xp: number): HeroLevelProgress => {
  const safeXp = sanitizeXp(xp)
  const level = heroLevelFromXp(safeXp)
  const isMax = level === MAX_HERO_LEVEL
  return {
    level,
    ratio: isMax ? 1 : (safeXp % XP_PER_HERO_LEVEL) / XP_PER_HERO_LEVEL,
    isMax,
  }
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

/** Hero XP awarded for a run; the surrender path passes victory = false. */
export const heroXpForRun = (wavesSurvived: number, victory: boolean): number =>
  wavesSurvived * HERO_XP_PER_WAVE + (victory ? HERO_XP_VICTORY_BONUS : 0)
