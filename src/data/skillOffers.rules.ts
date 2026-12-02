import {
  ACTIVE_SLOTS,
  CHEST_UPGRADES,
  MAX_SKILL_LEVEL,
  MEGA_OFFER_CHANCE,
  OFFER_SIZE,
  PASSIVE_SLOTS,
  SKILL_DEFINITIONS,
  getSkillDefinitionByKey,
} from "@/data/skills.catalog"
import type { Rng } from "@/data/rng"
import type { Rarity } from "@/types/item"
import type {
  ActiveCardDefinition,
  BasicCardDefinition,
  BasicCardId,
  PassiveCardDefinition,
  SkillDefinition,
} from "@/types/skills"

// Feature 028 (FR-001-FR-005, FR-021; research R2): which skills an offer or a boss chest can
// give. Pure, over the owned levels, so the director and the tests share the same rules.
//
// Feature 040 (data-model §5, research R2/R3): the hero's basic-attack card. Its level 1 is the
// plain attack, so it is stored only once picked (levels 2..5); an owned card takes an active
// slot. Every rule takes the run's card key (or null): no other basic card is ever offered.

/**
 * The owned skills of a run: card key to level 1..5 (2..5 for a basic-attack card). Skills the
 * hero does not own are absent.
 */
export type RunSkillLevels = Readonly<Record<string, number>>

/** What a card shows and what picking it does. A fallback card has no level. */
export interface SkillCardView {
  cardKey: string
  /** A basic-attack card shows and is sent as an active (feature 040, research R11). */
  kind: Exclude<SkillDefinition["kind"], "basic">
  title: string
  description: string
  rarity: Rarity
  /** The level the pick brings the skill to; null for a fallback card. */
  level: number | null
  maxLevel: number
  /** True when the pick takes an active or a basic-attack card to level 5 (its Mega form). */
  isMega: boolean
}

type OfferableDefinition = ActiveCardDefinition | BasicCardDefinition | PassiveCardDefinition

/** Fallback keys in fill order: heal, gold, heal, ... */
const FALLBACK_FILL = ["fallback_heal", "fallback_gold"] as const

/** Every card the rules can give, in catalog order (actives, basic cards, passives). */
const OFFERABLE_DEFINITIONS: readonly OfferableDefinition[] = SKILL_DEFINITIONS.filter(
  (definition): definition is OfferableDefinition => definition.kind !== "fallback"
)

const isOwned = (levels: RunSkillLevels, cardKey: string): boolean => levels[cardKey] !== undefined

/**
 * A card's current level: its stored level, or the level it has without a pick (1 for a
 * basic-attack card, whose level 1 is the plain attack; 0 for anything else).
 */
export const cardLevelOf = (levels: RunSkillLevels, definition: SkillDefinition): number =>
  levels[definition.cardKey] ?? (definition.kind === "basic" ? 1 : 0)

/** The slots a card takes: an owned basic-attack card counts as an active. */
const slotKindOf = (definition: OfferableDefinition): "active" | "passive" =>
  definition.kind === "passive" ? "passive" : "active"

const ownedCount = (levels: RunSkillLevels, slotKind: "active" | "passive"): number => {
  let count = 0
  for (const definition of OFFERABLE_DEFINITIONS) {
    if (slotKindOf(definition) === slotKind && isOwned(levels, definition.cardKey)) count++
  }
  return count
}

/**
 * Whether the skill can be offered now (a fallback card is never "offered" by this rule). A
 * basic-attack card only when it is the run's card (`basicCardKey`).
 */
export const canOffer = (
  levels: RunSkillLevels,
  definition: SkillDefinition,
  basicCardKey: BasicCardId | null
): boolean => {
  if (definition.kind === "fallback") return false
  if (definition.kind === "basic" && definition.cardKey !== basicCardKey) return false
  const level = cardLevelOf(levels, definition)
  if (level >= MAX_SKILL_LEVEL) return false
  if (!isOwned(levels, definition.cardKey)) {
    const slotKind = slotKindOf(definition)
    const slots = slotKind === "active" ? ACTIVE_SLOTS : PASSIVE_SLOTS
    if (ownedCount(levels, slotKind) >= slots) return false
  }
  // The last level of an active or a basic-attack card needs its paired passive.
  if (definition.kind !== "passive" && level === MAX_SKILL_LEVEL - 1) {
    return (levels[definition.pairKey] ?? 0) >= 1
  }
  return true
}

/** Weighted sampling without repeats: one rng() draw per sampled card, pool order kept. */
const sample = (candidates: readonly OfferableDefinition[], rng: Rng, size: number): string[] => {
  const pool = [...candidates]
  const picked: string[] = []
  while (picked.length < size && pool.length > 0) {
    let totalWeight = 0
    for (let index = 0; index < pool.length; index++) totalWeight += pool[index].weight
    let roll = rng() * totalWeight
    let chosenIndex = pool.length - 1
    for (let index = 0; index < pool.length; index++) {
      roll -= pool[index].weight
      if (roll <= 0) {
        chosenIndex = index
        break
      }
    }
    picked.push(pool[chosenIndex].cardKey)
    pool.splice(chosenIndex, 1)
  }
  return picked
}

const withFallbacks = (picked: string[], size: number): readonly string[] => {
  for (let missing = 0; picked.length < size; missing++) {
    picked.push(FALLBACK_FILL[missing % FALLBACK_FILL.length])
  }
  return picked
}

/**
 * A Mega candidate: an offerable active or basic-attack card at level 4, so the pick would be its
 * Mega (`canOffer` already requires the pair).
 */
const isMegaCandidate = (levels: RunSkillLevels, definition: OfferableDefinition): boolean =>
  definition.kind !== "passive" && cardLevelOf(levels, definition) === MAX_SKILL_LEVEL - 1

/**
 * The card keys of a level-up offer: `size` keys, fallback cards fill what cannot be offered.
 *
 * Feature 040 Revision 2 (FR-005a, research R22): with a Mega candidate, one more draw on the same
 * stream decides the offer. Below `MEGA_OFFER_CHANCE` one Mega (by weight) goes first and the
 * other places are sampled from the non-Mega cards; otherwise every place is sampled from the
 * non-Mega cards. With no non-Mega card left the Mega is offered whatever the draw. Without a
 * candidate the roll is the pre-Revision 2 one, with no extra draw.
 */
export const rollOffer = (
  levels: RunSkillLevels,
  rng: Rng,
  basicCardKey: BasicCardId | null,
  size: number = OFFER_SIZE
): readonly string[] => {
  const offerable = OFFERABLE_DEFINITIONS.filter((definition) =>
    canOffer(levels, definition, basicCardKey)
  )
  const megaCandidates = offerable.filter((definition) => isMegaCandidate(levels, definition))
  if (megaCandidates.length === 0 || size < 1) {
    return withFallbacks(sample(offerable, rng, size), size)
  }
  const nonMegaCards = offerable.filter((definition) => !isMegaCandidate(levels, definition))
  const megaDraw = rng()
  if (megaDraw < MEGA_OFFER_CHANCE || nonMegaCards.length === 0) {
    const megaFirst = sample(megaCandidates, rng, 1)
    return withFallbacks([...megaFirst, ...sample(nonMegaCards, rng, size - 1)], size)
  }
  return withFallbacks(sample(nonMegaCards, rng, size), size)
}

/**
 * The card keys of a boss chest: upgrades of owned skills only (a basic-attack card from level 2),
 * fallback rewards fill the rest.
 */
export const rollChestUpgrades = (
  levels: RunSkillLevels,
  rng: Rng,
  basicCardKey: BasicCardId | null,
  count: number = CHEST_UPGRADES
): readonly string[] =>
  withFallbacks(
    sample(
      OFFERABLE_DEFINITIONS.filter(
        (definition) =>
          isOwned(levels, definition.cardKey) && canOffer(levels, definition, basicCardKey)
      ),
      rng,
      count
    ),
    count
  )

/** The card a pick of `cardKey` gives next, or null for an unknown key. */
export const nextCardFor = (levels: RunSkillLevels, cardKey: string): SkillCardView | null => {
  const definition = getSkillDefinitionByKey(cardKey)
  if (!definition) return null
  if (definition.kind === "fallback") {
    return {
      cardKey,
      kind: "fallback",
      title: definition.title,
      description: definition.description,
      rarity: definition.rarity,
      level: null,
      maxLevel: 0,
      isMega: false,
    }
  }
  // A basic-attack card not picked yet is at level 1, so its first offer is level 2.
  const level = Math.min(cardLevelOf(levels, definition) + 1, MAX_SKILL_LEVEL)
  const isMega = definition.kind !== "passive" && level === MAX_SKILL_LEVEL
  return {
    cardKey,
    kind: definition.kind === "basic" ? "active" : definition.kind,
    title: isMega
      ? definition.megaName
      : level > 1
        ? `${definition.title} Lv.${level}`
        : definition.title,
    description: definition.levelDescriptions[level - 1],
    rarity: isMega ? "legendary" : definition.rarity,
    level,
    maxLevel: MAX_SKILL_LEVEL,
    isMega,
  }
}
