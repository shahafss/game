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

/**
 * What a picked card does (feature 028): raise an active, raise a passive, or a fallback reward.
 * Feature 040 adds the basic-attack card.
 */
export type SkillEffect =
  | ActiveSkillEffect
  | PassiveSkillEffect
  | BasicAttackEffect
  | FallbackEffect

export interface SkillCard {
  id: SkillCardId
  cardKey: string
  title: string
  description: string
  rarity: Rarity
  effect: SkillEffect
  weight: number
  /** The level this offer brings the skill to (1 = new, 2-5 = upgrade); 1 for a fallback. */
  level: number
  /** Max level this skill can reach (5 for an active or a passive, 1 for a fallback). */
  maxLevel: number
  /** True when this card is the level 5 Mega form of an active skill. */
  isMega: boolean
  /** What kind of card this is (an active skill, a passive, or a fallback reward). */
  skillKind: "active" | "passive" | "fallback"
}

/** One owned skill in the run build (feature 030). */
export interface RunBuildSlot {
  cardKey: ActiveSkillId | BasicCardId | PassiveSkillId
  /** Current level, 1..5 (5 on an active = its Mega form). */
  level: number
}

/** The player's owned actives and passives in this run, each in first-pick order (feature 030). */
export interface RunBuild {
  /** Normal actives and the owned basic-attack card, at most 6. */
  actives: ReadonlyArray<RunBuildSlot>
  /** At most 6. */
  passives: ReadonlyArray<RunBuildSlot>
  /** The run's basic-attack card, owned or not (feature 040); null when the run has none. */
  basicCardKey: BasicCardId | null
}

// Feature 028: the effects of the reworked cards.

/** A pick that adds an active skill or raises its level. */
export interface ActiveSkillEffect {
  kind: "active-skill"
  skillId: ActiveSkillId
  /** The level the pick brings the skill to (5 = its Mega form). */
  level: number
}

/** A pick that raises a passive. */
export interface PassiveSkillEffect {
  kind: "passive-skill"
  skillId: PassiveSkillId
  level: number
}

/** A pick that raises the hero's basic attack (feature 040). */
export interface BasicAttackEffect {
  kind: "basic-attack"
  cardKey: BasicCardId
  /** The level the pick brings the card to (5 = its Mega form). */
  level: number
}

/** A reward card that stands in when nothing else can be offered. */
export interface FallbackEffect {
  kind: "fallback"
  reward: "heal" | "gold"
}

// Feature 028 (data-model §1): the reworked in-run skills.

export type ActiveSkillId =
  | "twin_fang"
  | "fireball"
  | "shuriken"
  | "toxic_pool"
  | "wind_boomerang"
  | "golden_ward"

/** Feature 040: the three basic-attack upgrade cards, one per hero. */
export type BasicCardId = "cleave" | "multishot" | "chain_lightning"

export type PassiveSkillId =
  | "might"
  | "haste"
  | "swift_feet"
  | "vitality"
  | "critical_eye"
  | "deadly_strikes"
  | "focus"

/** The hero stat a passive raises. */
export type PassiveStat =
  | "atk"
  | "attackSpeed"
  | "moveSpeed"
  | "hp"
  | "critChance"
  | "critDmg"
  | "activeCooldown"

/** One text per level 1..5. */
export type SkillLevelTexts = readonly [string, string, string, string, string]

export interface ActiveCardDefinition {
  kind: "active"
  cardKey: ActiveSkillId
  title: string
  /** Name of the level 5 form. */
  megaName: string
  /** One-line summary for the pause and resume screens. */
  description: string
  /** The passive that unlocks level 5. */
  pairKey: PassiveSkillId
  rarity: Rarity
  weight: number
  levelDescriptions: SkillLevelTexts
}

export interface PassiveCardDefinition {
  kind: "passive"
  cardKey: PassiveSkillId
  title: string
  stat: PassiveStat
  /** One-line summary, e.g. "+6% attack per level." */
  description: string
  /** A fraction for percentage stats, a fixed amount for critChance and critDmg. */
  perLevel: number
  /** The active this passive unlocks; null for Focus. */
  pairKey: ActiveSkillId | null
  rarity: Rarity
  weight: number
  levelDescriptions: SkillLevelTexts
}

/** A card that upgrades the hero's basic attack over levels 2..5 (feature 040). */
export interface BasicCardDefinition {
  kind: "basic"
  cardKey: BasicCardId
  heroId: "warrior" | "archer" | "mage"
  title: string
  /** Name of the level 5 form. */
  megaName: string
  /** One-line summary for the pause and resume screens. */
  description: string
  /** The passive that unlocks level 5. */
  pairKey: "haste"
  rarity: Rarity
  weight: number
  /** [0] describes the plain attack, [4] starts with "MEGA <megaName>: ". */
  levelDescriptions: SkillLevelTexts
}

export interface FallbackCardDefinition {
  kind: "fallback"
  cardKey: "fallback_heal" | "fallback_gold"
  title: string
  description: string
  rarity: Rarity
}

export type SkillDefinition =
  | ActiveCardDefinition
  | PassiveCardDefinition
  | BasicCardDefinition
  | FallbackCardDefinition
