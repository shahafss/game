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
  startingWeaponId: string
  portrait: string
  specialSkill: SpecialSkillConfig
}

export const DEFAULT_HERO_ID = "warrior"

export const HERO_CONFIGS: readonly HeroConfig[] = [
  {
    id: "warrior",
    name: "Warrior",
    description: "An armored behemoth who absorbs punishment and obliterates foes up close.",
    baseStats: { hp: 60, def: 5 },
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
