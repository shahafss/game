import {
  ACTIVE_SLOTS,
  CHEST_UPGRADES,
  MAX_SKILL_LEVEL,
  OFFER_SIZE,
  PASSIVE_SLOTS,
  SKILL_DEFINITIONS,
  getSkillDefinitionByKey,
} from "@/data/skills.catalog"
import type { Rng } from "@/data/rng"
import type { Rarity } from "@/types/item"
import type { ActiveCardDefinition, PassiveCardDefinition, SkillDefinition } from "@/types/skills"

// Feature 028 (FR-001-FR-005, FR-021; research R2): which skills an offer or a boss chest can
// give. Pure, over the owned levels, so the director and the tests share the same rules.

/** The owned skills of a run: card key to level 1..5. Skills the hero does not own are absent. */
export type RunSkillLevels = Readonly<Record<string, number>>

/** What a card shows and what picking it does. A fallback card has no level. */
export interface SkillCardView {
  cardKey: string
  kind: SkillDefinition["kind"]
  title: string
  description: string
  rarity: Rarity
  /** The level the pick brings the skill to; null for a fallback card. */
  level: number | null
  maxLevel: number
  /** True when the pick takes an active skill to level 5 (its Mega form). */
  isMega: boolean
}

type OfferableDefinition = ActiveCardDefinition | PassiveCardDefinition

/** Fallback keys in fill order: heal, gold, heal, ... */
const FALLBACK_FILL = ["fallback_heal", "fallback_gold"] as const

const OFFERABLE_DEFINITIONS: readonly OfferableDefinition[] = SKILL_DEFINITIONS.filter(
  (definition): definition is OfferableDefinition => definition.kind !== "fallback"
)

const levelOf = (levels: RunSkillLevels, cardKey: string): number => levels[cardKey] ?? 0

const ownedCount = (levels: RunSkillLevels, kind: "active" | "passive"): number => {
  let count = 0
  for (const definition of OFFERABLE_DEFINITIONS) {
    if (definition.kind === kind && levelOf(levels, definition.cardKey) > 0) count++
  }
  return count
}

/** Whether the skill can be offered now (a fallback card is never "offered" by this rule). */
export const canOffer = (levels: RunSkillLevels, definition: SkillDefinition): boolean => {
  if (definition.kind === "fallback") return false
  const level = levelOf(levels, definition.cardKey)
  if (level >= MAX_SKILL_LEVEL) return false
  if (level === 0) {
    const slots = definition.kind === "active" ? ACTIVE_SLOTS : PASSIVE_SLOTS
    if (ownedCount(levels, definition.kind) >= slots) return false
  }
  // The last level of an active needs its paired passive.
  if (definition.kind === "active" && level === MAX_SKILL_LEVEL - 1) {
    return levelOf(levels, definition.pairKey) >= 1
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

/** The card keys of a level-up offer: `size` keys, fallback cards fill what cannot be offered. */
export const rollOffer = (
  levels: RunSkillLevels,
  rng: Rng,
  size: number = OFFER_SIZE
): readonly string[] =>
  withFallbacks(
    sample(
      OFFERABLE_DEFINITIONS.filter((definition) => canOffer(levels, definition)),
      rng,
      size
    ),
    size
  )

/** The card keys of a boss chest: upgrades of owned skills only, fallback rewards fill the rest. */
export const rollChestUpgrades = (
  levels: RunSkillLevels,
  rng: Rng,
  count: number = CHEST_UPGRADES
): readonly string[] =>
  withFallbacks(
    sample(
      OFFERABLE_DEFINITIONS.filter(
        (definition) => levelOf(levels, definition.cardKey) > 0 && canOffer(levels, definition)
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
  const level = Math.min(levelOf(levels, cardKey) + 1, MAX_SKILL_LEVEL)
  const isMega = definition.kind === "active" && level === MAX_SKILL_LEVEL
  return {
    cardKey,
    kind: definition.kind,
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
