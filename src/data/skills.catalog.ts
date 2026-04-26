import type { Rarity } from "@/types/item";
import type { SkillEffect } from "@/types/skills";

export interface SkillCardDefinition {
  cardKey: string;
  title: string;
  description: string;
  rarity: Rarity;
  weight: number;
  effect: SkillEffect;
  /**
   * How many times this skill can be picked (levels 1..maxLevel).
   * Defaults to 1 for one-shot boosts. Weapons are 4 (Mega at level 4).
   * Stat-boost skills are 3 (each pick re-applies the same bonus).
   */
  maxLevel: number;
  /**
   * Per-level descriptions indexed by level-1.
   * Index 0 = level 1, index 1 = level 2, etc.
   * If shorter than maxLevel the last entry is reused.
   */
  levelDescriptions: string[];
}

export const SKILL_CATALOG: readonly SkillCardDefinition[] = [
  // ─── Stat-boost skills (maxLevel 3 — each pick stacks the same bonus) ─────

  {
    cardKey: "sharper_strikes",
    title: "Sharper Strikes",
    description: "+150 attack.",
    rarity: "common",
    weight: 60,
    effect: { kind: "stat-bonus", bonuses: { atk: 150 } },
    maxLevel: 3,
    levelDescriptions: [
      "+150 attack.",
      "+150 attack. (+300 total)",
      "+150 attack. (+450 total)",
    ],
  },
  {
    cardKey: "swift_feet",
    title: "Swift Feet",
    description: "+150 move speed.",
    rarity: "common",
    weight: 55,
    effect: { kind: "stat-bonus", bonuses: { moveSpeed: 150 } },
    maxLevel: 3,
    levelDescriptions: [
      "+150 move speed.",
      "+150 move speed. (+300 total)",
      "+150 move speed. (+450 total)",
    ],
  },
  {
    cardKey: "iron_skin",
    title: "Iron Skin",
    description: "+200 max HP, +20 defense.",
    rarity: "common",
    weight: 50,
    effect: { kind: "stat-bonus", bonuses: { hp: 200, def: 20 } },
    maxLevel: 3,
    levelDescriptions: [
      "+200 max HP, +20 defense.",
      "+200 max HP, +20 defense. (+400 HP, +40 DEF total)",
      "+200 max HP, +20 defense. (+600 HP, +60 DEF total)",
    ],
  },
  {
    cardKey: "rapid_fire",
    title: "Rapid Fire",
    description: "+200% attack speed.",
    rarity: "uncommon",
    weight: 30,
    effect: { kind: "stat-multiplier", multipliers: { attackSpeed: 2 } },
    maxLevel: 1,
    levelDescriptions: ["+200% attack speed."],
  },
  {
    cardKey: "critical_eye",
    title: "Critical Eye",
    description: "+80% crit chance.",
    rarity: "rare",
    weight: 15,
    effect: { kind: "stat-bonus", bonuses: { critChance: 0.8 } },
    maxLevel: 3,
    levelDescriptions: [
      "+80% crit chance.",
      "+80% crit chance. (+160% total)",
      "+80% crit chance. (+240% total)",
    ],
  },
  {
    cardKey: "deadly_strikes",
    title: "Deadly Strikes",
    description: "+400% crit damage.",
    rarity: "rare",
    weight: 15,
    effect: { kind: "stat-bonus", bonuses: { critDmg: 4 } },
    maxLevel: 3,
    levelDescriptions: [
      "+400% crit damage.",
      "+400% crit damage. (+800% total)",
      "+400% crit damage. (+1200% total)",
    ],
  },
  {
    cardKey: "prismatic_surge",
    title: "Prismatic Surge",
    description: "+150 ATK, +400 max HP.",
    rarity: "legendary",
    weight: 2,
    effect: { kind: "stat-bonus", bonuses: { atk: 150, hp: 400 } },
    maxLevel: 1,
    levelDescriptions: ["+150 ATK, +400 max HP."],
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
] as const;

export const getSkillDefinition = (
  cardKey: string,
): SkillCardDefinition | undefined =>
  SKILL_CATALOG.find((card) => card.cardKey === cardKey);
