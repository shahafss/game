import type { SkillCardId } from "@/types/ids"
import type { Rarity } from "@/types/item"
import type { StatBlock } from "@/types/character"

export interface PassiveSkillNode {
  id: string
  name: string
  /** Short text of what one rank does, e.g. "+2 Attack". */
  description: string
  /** Flat stat bonuses added by each rank (feature 014); every rank costs 1 passive point. */
  effectPerRank: StatBlock
  /** Highest rank, 1 to 10. */
  maxRank: number
  /** The node that must be at max rank before this one opens; null for the root. */
  parent: string | null
  /** Display label of the branch or specialization this node belongs to ("Might", "Berserker"). */
  branch: string
  tier: number
  icon: string
  /** Pixel-space center position in the tree canvas (for SVG line rendering). */
  pos: { x: number; y: number }
}

export type SkillEffectKind =
  | "stat-bonus"
  | "stat-multiplier"
  | "weapon-upgrade"
  | "new-weapon"
  | "passive"

export interface StatBonusEffect {
  kind: "stat-bonus"
  bonuses: StatBlock
}

export interface StatMultiplierEffect {
  kind: "stat-multiplier"
  multipliers: StatBlock
}

export interface WeaponUpgradeEffect {
  kind: "weapon-upgrade"
  weaponId: string
  nextLevel: number
}

export interface NewWeaponEffect {
  kind: "new-weapon"
  weaponId: string
}

export interface PassiveEffect {
  kind: "passive"
  passiveId: string
  level: number
}

export type SkillEffect =
  | StatBonusEffect
  | StatMultiplierEffect
  | WeaponUpgradeEffect
  | NewWeaponEffect
  | PassiveEffect

export interface SkillCard {
  id: SkillCardId
  cardKey: string
  title: string
  description: string
  rarity: Rarity
  effect: SkillEffect
  weight: number
  /** Current level this offer represents (1 = new, 2-4 = upgrade). */
  level: number
  /** Max level this skill can reach (4 for weapons, 3 for stat-boosts, 1 for one-shots). */
  maxLevel: number
  /** True when this card represents a Level 4 Mega Evolution for a weapon. */
  isMega: boolean
}

/**
 * Per-level visual and mechanical config for a weapon emitter.
 * Lives in CombatSystem; this interface is the contract.
 */
export interface WeaponLevelConfig {
  /** Base cooldown in ms (divided by player.attackSpeed for effective rate). */
  baseCooldownMs: number
  /** Damage = player.atk × damageMultiplier × critMultiplier. */
  damageMultiplier: number
  /** Number of projectiles fired per burst. */
  count: number
  /** Total arc of spread in degrees (0 = straight, 360 = full circle burst). */
  spreadDeg: number
  speed: number
  scale: number
  rangeMs: number
  /**
   * How many additional enemies a projectile can pierce after the first hit.
   * -1 = unlimited (orb), 0 = no pierce (arrow/dagger).
   */
  piercesRemaining: number
  /** Phaser tint colour (0xRRGGBB). */
  tint: number
  isMega: boolean
}

export const isWeaponEffect = (
  effect: SkillEffect
): effect is WeaponUpgradeEffect | NewWeaponEffect =>
  effect.kind === "weapon-upgrade" || effect.kind === "new-weapon"
