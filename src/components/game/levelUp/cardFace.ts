import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import { colors, rarityPalette } from "@/styles/tokens"
import type { CardIconKey } from "@/assets/cardIcons/layout"
import type { ActiveCardDefinition, BasicCardDefinition, RunBuild, SkillCard } from "@/types/skills"

// Feature 030 (research R2, data-model.md section 4): everything one level-up or chest card
// shows, derived from the card the director sent, the run build and the static catalog. Pure: no
// Vue, no DOM. Components compute it once per offer, never in the render block.

/** One pip: an earlier level, the level this card brings (blinking or popping), or a later one. */
export type PipState = "filled" | "offered" | "gained" | "empty"

export interface CardFacePair {
  iconKey: CardIconKey
  name: string
  /** True when the paired skill is in the run build. */
  owned: boolean
}

export interface CardFace {
  look: "skill" | "mega" | "fallback"
  name: string
  /** A Mega's "<active> evolves" line. */
  subLine: string | null
  iconKey: CardIconKey
  frameColor: string
  text: string
  /** `card.maxLevel` entries, or null for a fallback reward. */
  pips: PipState[] | null
  isNew: boolean
  /** The partner icons: one for most cards, two on Haste (Wind Boomerang and the run's basic card). */
  pairs: CardFacePair[]
  /** The passive a level 4 active still needs before it can become a Mega. */
  megaNeeds: string | null
  footer: "pips" | "reward"
}

const isOwned = (build: RunBuild, cardKey: string): boolean =>
  build.actives.some((slot) => slot.cardKey === cardKey) ||
  build.passives.some((slot) => slot.cardKey === cardKey)

const pipStates = (card: SkillCard, mode: "offer" | "chest"): PipState[] =>
  Array.from({ length: card.maxLevel }, (_unused, index): PipState => {
    if (index < card.level - 1) return "filled"
    if (index === card.level - 1) return mode === "chest" ? "gained" : "offered"
    return "empty"
  })

/**
 * An active's Mega text: its level 5 text without the "MEGA <name>: " prefix, first letter
 * capitalised (research R11). Used by the Mega card face and the acquired-skill view models.
 */
export const megaText = (definition: ActiveCardDefinition | BasicCardDefinition): string =>
  stripMegaPrefix(definition.levelDescriptions[4], definition.megaName)

const stripMegaPrefix = (text: string, megaName: string): string => {
  const prefix = `MEGA ${megaName}: `
  if (!text.startsWith(prefix)) return text
  const stripped = text.slice(prefix.length)
  return stripped.charAt(0).toUpperCase() + stripped.slice(1)
}

export const cardFace = (card: SkillCard, build: RunBuild, mode: "offer" | "chest"): CardFace => {
  const definition = getSkillDefinitionByKey(card.cardKey)
  const isFallback = card.skillKind === "fallback"
  const isMega = card.isMega && (definition?.kind === "active" || definition?.kind === "basic")
  const look: CardFace["look"] = isFallback ? "fallback" : isMega ? "mega" : "skill"

  // The partners: an active's or basic card's passive, a passive's active (Haste: also the run's
  // basic card, research R11); Focus and fallbacks have none
  const pairKeys: string[] = []
  if (definition && definition.kind !== "fallback" && definition.pairKey) {
    pairKeys.push(definition.pairKey)
  }
  if (definition?.kind === "passive" && definition.cardKey === "haste" && build.basicCardKey) {
    pairKeys.push(build.basicCardKey)
  }
  const pairs: CardFacePair[] = []
  for (const pairKey of pairKeys) {
    const pairedDefinition = getSkillDefinitionByKey(pairKey)
    if (!pairedDefinition) continue
    pairs.push({
      iconKey: pairKey as CardIconKey,
      name: pairedDefinition.title,
      owned: isOwned(build, pairKey),
    })
  }

  let name = definition?.title ?? card.title
  let subLine: string | null = null
  let iconKey = card.cardKey as CardIconKey
  let text = card.description
  if (isMega && (definition?.kind === "active" || definition?.kind === "basic")) {
    name = definition.megaName
    subLine = `${definition.title} evolves`
    iconKey = `${card.cardKey}_mega` as CardIconKey
    text = megaText(definition)
  }

  // Only an active or a basic card has a Mega that waits for its passive
  const hasMega = definition?.kind === "active" || definition?.kind === "basic"
  const megaNeeds =
    hasMega && card.level === 4 && pairs[0] && !pairs[0].owned ? pairs[0].name : null

  return {
    look,
    name,
    subLine,
    iconKey,
    frameColor: isMega ? colors.gold : rarityPalette[card.rarity].fg,
    text,
    pips: isFallback ? null : pipStates(card, mode),
    isNew: !isFallback && card.level === 1,
    pairs,
    megaNeeds,
    footer: isFallback ? "reward" : "pips",
  }
}
