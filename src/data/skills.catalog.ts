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
    description: "+6 attack.",
    rarity: "common",
    weight: 60,
    effect: { kind: "stat-bonus", bonuses: { atk: 6 } },
  },
  {
    cardKey: "swift_feet",
    title: "Swift Feet",
    description: "+15 move speed.",
    rarity: "common",
    weight: 55,
    effect: { kind: "stat-bonus", bonuses: { moveSpeed: 15 } },
  },
  {
    cardKey: "iron_skin",
    title: "Iron Skin",
    description: "+20 max HP, +2 defense.",
    rarity: "common",
    weight: 50,
    effect: { kind: "stat-bonus", bonuses: { hp: 20, def: 2 } },
  },
  {
    cardKey: "wider_magnet",
    title: "Wider Magnet",
    description: "+25 pickup radius.",
    rarity: "uncommon",
    weight: 35,
    effect: { kind: "stat-bonus", bonuses: { pickupRadius: 25 } },
  },
  {
    cardKey: "rapid_fire",
    title: "Rapid Fire",
    description: "+20% attack speed.",
    rarity: "uncommon",
    weight: 30,
    effect: { kind: "stat-multiplier", multipliers: { attackSpeed: 0.2 } },
  },
  {
    cardKey: "critical_eye",
    title: "Critical Eye",
    description: "+8% crit chance.",
    rarity: "rare",
    weight: 15,
    effect: { kind: "stat-bonus", bonuses: { critChance: 0.08 } },
  },
  {
    cardKey: "deadly_strikes",
    title: "Deadly Strikes",
    description: "+40% crit damage.",
    rarity: "rare",
    weight: 15,
    effect: { kind: "stat-bonus", bonuses: { critDmg: 0.4 } },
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
    description: "+15 ATK, +15% attack speed, +40 max HP.",
    rarity: "legendary",
    weight: 2,
    effect: {
      kind: "stat-bonus",
      bonuses: { atk: 15, hp: 40 },
    },
  },
] as const;

export const getSkillDefinition = (
  cardKey: string,
): SkillCardDefinition | undefined =>
  SKILL_CATALOG.find((card) => card.cardKey === cardKey);
