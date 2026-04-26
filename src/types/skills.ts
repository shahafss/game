import type { SkillCardId } from "@/types/ids";
import type { Rarity } from "@/types/item";
import type { StatBlock } from "@/types/character";

export interface PassiveSkillNode {
  id: string;
  name: string;
  description: string;
  /** Flat stat bonuses applied permanently when this node is unlocked. */
  effect: StatBlock;
  /** Cost in passivePoints to unlock. */
  cost: number;
  /** IDs of nodes that must already be unlocked before this one is available. */
  prerequisites: string[];
  tier: number;
  icon: string;
  /** Pixel-space center position in the tree canvas (for SVG line rendering). */
  pos: { x: number; y: number };
}

export type SkillEffectKind =
  | "stat-bonus"
  | "stat-multiplier"
  | "weapon-upgrade"
  | "new-weapon"
  | "passive";

export interface StatBonusEffect {
  kind: "stat-bonus";
  bonuses: StatBlock;
}

export interface StatMultiplierEffect {
  kind: "stat-multiplier";
  multipliers: StatBlock;
}

export interface WeaponUpgradeEffect {
  kind: "weapon-upgrade";
  weaponId: string;
  nextLevel: number;
}

export interface NewWeaponEffect {
  kind: "new-weapon";
  weaponId: string;
}

export interface PassiveEffect {
  kind: "passive";
  passiveId: string;
  level: number;
}

export type SkillEffect =
  | StatBonusEffect
  | StatMultiplierEffect
  | WeaponUpgradeEffect
  | NewWeaponEffect
  | PassiveEffect;

export interface SkillCard {
  id: SkillCardId;
  cardKey: string;
  title: string;
  description: string;
  rarity: Rarity;
  effect: SkillEffect;
  weight: number;
}

export const isWeaponEffect = (
  effect: SkillEffect,
): effect is WeaponUpgradeEffect | NewWeaponEffect =>
  effect.kind === "weapon-upgrade" || effect.kind === "new-weapon";
