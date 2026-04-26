import type { Rarity } from "@/types/item";
import type { SkillEffect } from "@/types/skills";

export interface SkillCardDefinition {
  cardKey: string;
  title: string;
  description: string;
  rarity: Rarity;
  weight: number;
  effect: SkillEffect;
}

export const SKILL_CATALOG: readonly SkillCardDefinition[] = [
  {
    cardKey: "sharper_strikes",
    title: "Sharper Strikes",
    description: "+150 attack.",
    rarity: "common",
    weight: 60,
    effect: { kind: "stat-bonus", bonuses: { atk: 150 } },
  },
  {
    cardKey: "swift_feet",
    title: "Swift Feet",
    description: "+150 move speed.",
    rarity: "common",
    weight: 55,
    effect: { kind: "stat-bonus", bonuses: { moveSpeed: 150 } },
  },
  {
    cardKey: "iron_skin",
    title: "Iron Skin",
    description: "+200 max HP, +20 defense.",
    rarity: "common",
    weight: 50,
    effect: { kind: "stat-bonus", bonuses: { hp: 200, def: 20 } },
  },
  // {
  //   cardKey: "wider_magnet",
  //   title: "Wider Magnet",
  //   description: "+25 pickup radius.",
  //   rarity: "uncommon",
  //   weight: 35,
  //   effect: { kind: "stat-bonus", bonuses: { pickupRadius: 25 } },
  // },
  {
    cardKey: "rapid_fire",
    title: "Rapid Fire",
    description: "+200% attack speed.",
    rarity: "uncommon",
    weight: 30,
    effect: { kind: "stat-multiplier", multipliers: { attackSpeed: 2 } },
  },
  {
    cardKey: "critical_eye",
    title: "Critical Eye",
    description: "+80% crit chance.",
    rarity: "rare",
    weight: 15,
    effect: { kind: "stat-bonus", bonuses: { critChance: 0.8 } },
  },
  {
    cardKey: "deadly_strikes",
    title: "Deadly Strikes",
    description: "+400% crit damage.",
    rarity: "rare",
    weight: 15,
    effect: { kind: "stat-bonus", bonuses: { critDmg: 4 } },
  },
  {
    cardKey: "twin_fang",
    title: "Twin Fang",
    description: "Gain a second dagger projectile.",
    rarity: "epic",
    weight: 6,
    effect: { kind: "new-weapon", weaponId: "twin_fang" },
  },
  {
    cardKey: "arcane_orb",
    title: "Arcane Orb",
    description: "A slow-orbiting orb damages enemies.",
    rarity: "epic",
    weight: 6,
    effect: { kind: "new-weapon", weaponId: "arcane_orb" },
  },
  {
    cardKey: "prismatic_surge",
    title: "Prismatic Surge",
    description: "+150 ATK, +150% attack speed, +400 max HP.",
    rarity: "legendary",
    weight: 2,
    effect: {
      kind: "stat-bonus",
      bonuses: { atk: 150, hp: 400 },
    },
  },
] as const;

export const getSkillDefinition = (
  cardKey: string,
): SkillCardDefinition | undefined =>
  SKILL_CATALOG.find((card) => card.cardKey === cardKey);
