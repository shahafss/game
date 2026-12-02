import { FALLBACK_HEAL_SHARE } from "@/data/fallbackCards.config"
import type {
  ActiveCardDefinition,
  ActiveSkillId,
  BasicCardDefinition,
  BasicCardId,
  PassiveCardDefinition,
  FallbackCardDefinition,
  SkillDefinition,
} from "@/types/skills"

// ─── Feature 028: the reworked skills (data-model §1). All numbers are start values. ──────────

export const MAX_SKILL_LEVEL = 5
export const ACTIVE_SLOTS = 6
export const PASSIVE_SLOTS = 6
export const OFFER_SIZE = 3
/**
 * Feature 040 Revision 2 (FR-005a, research R22): the share of level-up offers that put a ready
 * Mega (an active or a basic-attack card at level 4 with its pair owned) in the first slot. The
 * other offers leave every Mega out. A chance in 0..1.
 */
export const MEGA_OFFER_CHANCE = 0.8
/** Upgrades a boss skill chest applies. */
export const CHEST_UPGRADES = 3

const ACTIVE_SKILLS: readonly ActiveCardDefinition[] = [
  {
    kind: "active",
    cardKey: "twin_fang",
    title: "Twin Fang",
    megaName: "Blade Fury",
    description: "A fast fan of daggers at the nearest enemy.",
    pairKey: "swift_feet",
    rarity: "epic",
    weight: 10,
    levelDescriptions: [
      "Throw 3 daggers in a fan at the nearest enemy.",
      "Faster cooldown, more damage.",
      "5 daggers per throw in a wider fan.",
      "Faster cooldown, more damage, quicker daggers.",
      "MEGA Blade Fury: 7 fast daggers that pierce 2 enemies.",
    ],
  },
  {
    kind: "active",
    cardKey: "fireball",
    title: "Fireball",
    megaName: "Meteor Strike",
    description: "Explodes on its first hit and damages every enemy around it.",
    pairKey: "might",
    rarity: "epic",
    weight: 10,
    levelDescriptions: [
      "Hurl a fireball that explodes on impact.",
      "Faster cooldown, bigger explosion, more damage.",
      "2 fireballs per cast.",
      "Faster cooldown, bigger explosion, more damage.",
      "MEGA Meteor Strike: 4 meteors fall onto the densest crowds.",
    ],
  },
  {
    kind: "active",
    cardKey: "shuriken",
    title: "Shuriken",
    megaName: "Storm Star",
    description: "A spinning blade that ricochets between enemies.",
    pairKey: "critical_eye",
    rarity: "epic",
    weight: 10,
    levelDescriptions: [
      "Throw a shuriken that bounces to 2 more enemies.",
      "Faster cooldown, one more bounce, more damage.",
      "2 shuriken per throw.",
      "Faster cooldown, one more bounce, more damage.",
      "MEGA Storm Star: 3 stars, 7 bounces, and a split on the last hit.",
    ],
  },
  {
    kind: "active",
    cardKey: "toxic_pool",
    title: "Toxic Pool",
    megaName: "Venom Bloom",
    description: "A poison cloud that damages enemies inside it over time.",
    pairKey: "deadly_strikes",
    rarity: "epic",
    weight: 10,
    levelDescriptions: [
      "Drop a poison pool on the nearest enemy.",
      "Faster cooldown, longer pool, more damage.",
      "2 pools per cast.",
      "Faster cooldown, wider pools, more damage.",
      "MEGA Venom Bloom: pools twice as big, and poisoned enemies leave a new pool when they die.",
    ],
  },
  {
    kind: "active",
    cardKey: "wind_boomerang",
    title: "Wind Boomerang",
    megaName: "Typhoon",
    description: "A crescent that flies out and comes back, hitting on both passes.",
    pairKey: "haste",
    rarity: "epic",
    weight: 10,
    levelDescriptions: [
      "Throw a wind crescent that returns to you.",
      "Faster cooldown, more damage.",
      "2 crescents per throw.",
      "Faster cooldown, more damage.",
      "MEGA Typhoon: whirlwinds spin out from you and shred all around them.",
    ],
  },
  {
    kind: "active",
    cardKey: "golden_ward",
    title: "Golden Ward",
    megaName: "Divine Halo",
    description: "Energy sparks circle you and hit everything they touch.",
    pairKey: "vitality",
    rarity: "epic",
    weight: 10,
    levelDescriptions: [
      "2 energy sparks circle you and hit what they touch.",
      "+1 spark, faster.",
      "+1 spark, faster.",
      "+1 spark, faster.",
      "MEGA Divine Halo: a dark energy ring that hurts all it touches, and its faster sparks hit too.",
    ],
  },
]

// Feature 040 (data-model §2): one card per hero that upgrades the basic attack. Level 1 is the
// plain attack (free, no slot); the card is first offered as level 2. Numbers live in
// `basicAttackCards.config.ts`; the texts here only describe them.
const BASIC_CARDS: readonly BasicCardDefinition[] = [
  {
    kind: "basic",
    cardKey: "cleave",
    heroId: "warrior",
    title: "Cleave",
    // Feature 040 Revision 2 (FR-001a, research R19): a triple slash, not a spin (was "Whirlwind")
    megaName: "Trinity Slash",
    description: "Your sword swing gets wider, longer and hits behind you.",
    pairKey: "haste",
    rarity: "epic",
    weight: 15,
    levelDescriptions: [
      "Your sword swings in front of you.",
      "A wider, longer swing.",
      "Also slash behind you.",
      // Feature 040 Revision 1 (research R18): was "Longer reach and a harder push."
      "Hits push enemies back more often.",
      "MEGA Trinity Slash: three slashes hit everything around you.",
    ],
  },
  {
    kind: "basic",
    cardKey: "multishot",
    heroId: "archer",
    title: "Multishot",
    megaName: "Hunter's Volley",
    description: "Your bow fires more arrows at different enemies.",
    pairKey: "haste",
    rarity: "epic",
    weight: 15,
    levelDescriptions: [
      "Your bow fires one arrow.",
      "2 arrows at different enemies.",
      "3 arrows at different enemies.",
      "Arrows pierce 1 enemy.",
      "MEGA Hunter's Volley: 5 golden arrows that pierce 3 enemies.",
    ],
  },
  {
    kind: "basic",
    cardKey: "chain_lightning",
    heroId: "mage",
    title: "Chain Lightning",
    megaName: "Void Storm",
    description: "Your staff bolt bounces between more enemies.",
    pairKey: "haste",
    rarity: "epic",
    weight: 15,
    levelDescriptions: [
      "Your staff bolt hits one enemy.",
      "The bolt bounces to 1 more enemy.",
      "The bolt bounces to 2 more enemies.",
      "A second bolt strikes another enemy and bounces too.",
      "MEGA Void Storm: 3 purple bolts, each bouncing 3 times.",
    ],
  },
]

type PassiveSeed = Omit<PassiveCardDefinition, "kind" | "description" | "levelDescriptions">

/** How a passive's number reads: "+6%", "+0.2×" or "−6%". */
type PassiveNumberStyle = "percent" | "multiplier" | "reduction"

const percentOf = (fraction: number): number => Math.round(fraction * 100)

/** The number of a passive at `level` levels, built from its perLevel (never typed twice). */
const passiveNumber = (style: PassiveNumberStyle, perLevel: number, level: number): string => {
  switch (style) {
    case "percent":
      return `+${percentOf(perLevel * level)}%`
    case "multiplier":
      return `+${(perLevel * level).toFixed(1)}×`
    case "reduction":
      return `−${percentOf(perLevel * level)}%`
  }
}

/** Five texts: the first names the gain, each later one names the running total too. */
const passiveTexts = (
  gain: string,
  totalOf: (level: number) => string
): PassiveCardDefinition["levelDescriptions"] => [
  `${gain}.`,
  `${gain} (${totalOf(2)} total).`,
  `${gain} (${totalOf(3)} total).`,
  `${gain} (${totalOf(4)} total).`,
  `${gain} (${totalOf(5)} total).`,
]

/** A passive whose summary, gain and totals are all built from `seed.perLevel`. */
const passive = (
  seed: PassiveSeed,
  noun: string,
  style: PassiveNumberStyle
): PassiveCardDefinition => {
  const gain = `${passiveNumber(style, seed.perLevel, 1)} ${noun}`
  return {
    kind: "passive",
    ...seed,
    description: `${gain} per level.`,
    levelDescriptions: passiveTexts(gain, (level) => passiveNumber(style, seed.perLevel, level)),
  }
}

const PASSIVE_SKILLS: readonly PassiveCardDefinition[] = [
  passive(
    {
      cardKey: "might",
      title: "Might",
      stat: "atk",
      perLevel: 0.06,
      pairKey: "fireball",
      rarity: "common",
      weight: 10,
    },
    "attack",
    "percent"
  ),
  passive(
    {
      cardKey: "haste",
      title: "Haste",
      stat: "attackSpeed",
      perLevel: 0.05,
      pairKey: "wind_boomerang",
      rarity: "uncommon",
      weight: 10,
    },
    "basic attack speed",
    "percent"
  ),
  passive(
    {
      cardKey: "swift_feet",
      title: "Swift Feet",
      stat: "moveSpeed",
      perLevel: 0.06,
      pairKey: "twin_fang",
      rarity: "common",
      weight: 10,
    },
    "move speed",
    "percent"
  ),
  passive(
    {
      cardKey: "vitality",
      title: "Vitality",
      stat: "hp",
      perLevel: 0.1,
      pairKey: "golden_ward",
      rarity: "common",
      weight: 10,
    },
    "max HP",
    "percent"
  ),
  passive(
    {
      cardKey: "critical_eye",
      title: "Critical Eye",
      stat: "critChance",
      perLevel: 0.03,
      pairKey: "shuriken",
      rarity: "rare",
      weight: 10,
    },
    "crit chance",
    "percent"
  ),
  passive(
    {
      cardKey: "deadly_strikes",
      title: "Deadly Strikes",
      stat: "critDmg",
      perLevel: 0.2,
      pairKey: "toxic_pool",
      rarity: "rare",
      weight: 10,
    },
    "crit damage",
    "multiplier"
  ),
  passive(
    {
      cardKey: "focus",
      title: "Focus",
      stat: "activeCooldown",
      perLevel: 0.06,
      pairKey: null,
      rarity: "rare",
      weight: 8,
    },
    "active skill cooldown",
    "reduction"
  ),
]

const FALLBACK_SKILLS: readonly FallbackCardDefinition[] = [
  {
    kind: "fallback",
    cardKey: "fallback_heal",
    title: "Recovery",
    description: `Restore ${percentOf(FALLBACK_HEAL_SHARE)}% of your max HP.`,
    rarity: "common",
  },
  {
    kind: "fallback",
    cardKey: "fallback_gold",
    title: "Gold Purse",
    description: "Gain gold for this run.",
    rarity: "common",
  },
]

export const SKILL_DEFINITIONS: readonly SkillDefinition[] = [
  ...ACTIVE_SKILLS,
  ...BASIC_CARDS,
  ...PASSIVE_SKILLS,
  ...FALLBACK_SKILLS,
]

export const getSkillDefinitionByKey = (cardKey: string): SkillDefinition | undefined =>
  SKILL_DEFINITIONS.find((definition) => definition.cardKey === cardKey)

/** True when `id` is one of the six active skill ids (a guard for ids that come from old data). */
export const isActiveSkillId = (id: string): id is ActiveSkillId =>
  SKILL_DEFINITIONS.some((definition) => definition.kind === "active" && definition.cardKey === id)

/** True when `id` is one of the three basic-attack card keys (feature 040). */
export const isBasicCardId = (id: string): id is BasicCardId =>
  BASIC_CARDS.some((definition) => definition.cardKey === id)

export const getBasicCardDefinition = (key: BasicCardId): BasicCardDefinition => {
  const definition = BASIC_CARDS.find((entry) => entry.cardKey === key)
  if (!definition) throw new Error(`Unknown basic card: ${key}`)
  return definition
}
