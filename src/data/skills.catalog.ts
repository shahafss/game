import type { Rarity } from "@/types/item"
import type { SkillEffect } from "@/types/skills"

export interface SkillCardDefinition {
  cardKey: string
  title: string
  description: string
  rarity: Rarity
  weight: number
  effect: SkillEffect
  /**
   * How many times this skill can be picked (levels 1..maxLevel).
   * Defaults to 1 for one-shot boosts. Weapons are 4 (Mega at level 4).
   * Stat-boost skills are 3 (each pick re-applies the same bonus).
   */
  maxLevel: number
  /**
   * Per-level descriptions indexed by level-1.
   * Index 0 = level 1, index 1 = level 2, etc.
   * If shorter than maxLevel the last entry is reused.
   */
  levelDescriptions: string[]
}

export const SKILL_CATALOG: readonly SkillCardDefinition[] = [
  // ─── Stat-boost skills (maxLevel 3 — each pick stacks the same bonus) ─────

  {
    cardKey: "sharper_strikes",
    title: "Sharper Strikes",
    description: "+3 attack.",
    rarity: "common",
    weight: 60,
    effect: { kind: "stat-bonus", bonuses: { atk: 3 } },
    maxLevel: 3,
    levelDescriptions: ["+3 attack.", "+3 attack (+6 total).", "+3 attack (+9 total)."],
  },
  {
    cardKey: "swift_feet",
    title: "Swift Feet",
    description: "+45 move speed.",
    rarity: "common",
    weight: 55,
    effect: { kind: "stat-bonus", bonuses: { moveSpeed: 45 } },
    maxLevel: 3,
    levelDescriptions: [
      "+45 move speed.",
      "+45 move speed (+90 total).",
      "+45 move speed (+135 total).",
    ],
  },
  {
    cardKey: "iron_skin",
    title: "Iron Skin",
    description: "+25 max HP, +2 defense.",
    rarity: "common",
    weight: 50,
    effect: { kind: "stat-bonus", bonuses: { hp: 25, def: 2 } },
    maxLevel: 3,
    levelDescriptions: [
      "+25 max HP, +2 defense.",
      "+25 max HP, +2 defense (+50 max HP, +4 defense total).",
      "+25 max HP, +2 defense (+75 max HP, +6 defense total).",
    ],
  },
  {
    cardKey: "rapid_fire",
    title: "Rapid Fire",
    description: "+25% attack speed.",
    rarity: "uncommon",
    weight: 30,
    // Applied as a multiplier: attackSpeed *= 1 + 0.25 (see Player.addRunMultiplier)
    effect: { kind: "stat-multiplier", multipliers: { attackSpeed: 0.25 } },
    maxLevel: 1,
    levelDescriptions: ["+25% attack speed."],
  },
  {
    cardKey: "critical_eye",
    title: "Critical Eye",
    description: "+5% crit chance.",
    rarity: "rare",
    weight: 15,
    effect: { kind: "stat-bonus", bonuses: { critChance: 0.05 } },
    maxLevel: 3,
    levelDescriptions: [
      "+5% crit chance.",
      "+5% crit chance (+10% total).",
      "+5% crit chance (+15% total).",
    ],
  },
  {
    cardKey: "deadly_strikes",
    title: "Deadly Strikes",
    description: "+0.4× crit damage.",
    rarity: "rare",
    weight: 15,
    effect: { kind: "stat-bonus", bonuses: { critDmg: 0.4 } },
    maxLevel: 3,
    levelDescriptions: [
      "+0.4× crit damage.",
      "+0.4× crit damage (+0.8× total).",
      "+0.4× crit damage (+1.2× total).",
    ],
  },
  {
    cardKey: "prismatic_surge",
    title: "Prismatic Surge",
    description: "+5 attack, +50 max HP.",
    rarity: "legendary",
    weight: 2,
    effect: { kind: "stat-bonus", bonuses: { atk: 5, hp: 50 } },
    maxLevel: 1,
    levelDescriptions: ["+5 attack, +50 max HP."],
  },

  // ─── Weapon skills (maxLevel 4 — level 4 triggers Mega Evolution) ─────────

  {
    cardKey: "twin_fang",
    title: "Twin Fang",
    description: "Gain a quick dagger burst — 3 daggers in a spread.",
    rarity: "epic",
    weight: 6,
    effect: { kind: "new-weapon", weaponId: "twin_fang" },
    maxLevel: 4,
    levelDescriptions: [
      "Gain a quick dagger burst — 3 daggers in a spread.",
      "Daggers grow sharper — faster cooldown, more damage.",
      "4 daggers per burst — wider spread, higher velocity.",
      "MEGA: 8-dagger 360° storm. Absolute carnage.",
    ],
  },
  {
    cardKey: "arcane_orb",
    title: "Arcane Orb",
    description: "Summon a slow, piercing orb that shreds through all enemies.",
    rarity: "epic",
    weight: 6,
    effect: { kind: "new-weapon", weaponId: "arcane_orb" },
    maxLevel: 4,
    levelDescriptions: [
      "Summon a slow, piercing orb that shreds through all enemies.",
      "Orb grows larger and deals more damage.",
      "Two orbs — dual-lane annihilation.",
      "MEGA: Three massive orbs erupt with arcane fury.",
    ],
  },
  {
    cardKey: "shuriken",
    title: "Shuriken",
    description: "A spinning blade that ricochets between enemies.",
    rarity: "rare",
    weight: 8,
    effect: { kind: "new-weapon", weaponId: "shuriken" },
    maxLevel: 4,
    levelDescriptions: [
      "A spinning blade that ricochets between enemies.",
      "Blade bounces faster, pierces one extra enemy.",
      "Two shuriken fly per throw.",
      "MEGA: Four shuriken burst in a cardinal cross.",
    ],
  },
] as const

export const getSkillDefinition = (cardKey: string): SkillCardDefinition | undefined =>
  SKILL_CATALOG.find((card) => card.cardKey === cardKey)
