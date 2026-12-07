import { MAX_SKILL_LEVEL, getSkillDefinitionByKey } from "@/data/skills.catalog"
import { colors, rarityPalette } from "@/styles/tokens"
import { megaText } from "@/components/game/levelUp/cardFace"
import type { CardIconKey } from "@/assets/cardIcons/layout"
import type { ActiveSkillId, BasicCardId, PassiveSkillId } from "@/types/skills"

// Feature 030 Revision 1 (research R11, data-model.md section 7): what one acquired skill shows
// in the "Skills Acquired" section of the Pause and Run in Progress screens. Pure: no Vue, no DOM.

export interface AcquiredSkill {
  cardKey: ActiveSkillId | BasicCardId | PassiveSkillId
  kind: "active" | "passive"
  /** The level: picks counted (a basic card has a free level 1 on top), capped at MAX_SKILL_LEVEL. */
  level: number
  /** An active or basic card at the maximum level. */
  isMega: boolean
  iconKey: CardIconKey
  name: string
  /** "Mega" or "Level N". */
  levelLabel: string
  description: string
  frameColor: string
}

/**
 * One view model per skill in `keys` (a key per pick or chest upgrade): levels counted, capped at
 * 5; unknown and fallback keys skipped; actives first, then passives, each in first-seen order.
 */
export const acquiredSkillsOf = (keys: ReadonlyArray<string>): AcquiredSkill[] => {
  const counts = new Map<string, number>()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)

  const actives: AcquiredSkill[] = []
  const passives: AcquiredSkill[] = []
  for (const [key, count] of counts) {
    const definition = getSkillDefinitionByKey(key)
    if (!definition || definition.kind === "fallback") continue
    // A basic-attack card has a free level 1, so its first pick is level 2 (feature 040)
    const level = Math.min(definition.kind === "basic" ? count + 1 : count, MAX_SKILL_LEVEL)
    if (definition.kind === "active" || definition.kind === "basic") {
      const isMega = level === MAX_SKILL_LEVEL
      actives.push({
        cardKey: definition.cardKey,
        kind: "active",
        level,
        isMega,
        iconKey: (isMega ? `${definition.cardKey}_mega` : definition.cardKey) as CardIconKey,
        name: isMega ? definition.megaName : definition.title,
        levelLabel: isMega ? "Mega" : `Level ${level}`,
        description: isMega ? megaText(definition) : definition.description,
        frameColor: isMega ? colors.gold : rarityPalette[definition.rarity].fg,
      })
    } else {
      passives.push({
        cardKey: definition.cardKey,
        kind: "passive",
        level,
        isMega: false,
        iconKey: definition.cardKey as CardIconKey,
        name: definition.title,
        levelLabel: `Level ${level}`,
        description: definition.description,
        frameColor: rarityPalette[definition.rarity].fg,
      })
    }
  }
  return [...actives, ...passives]
}
