import { MAX_SKILL_LEVEL, getSkillDefinitionByKey } from "@/data/skills.catalog"
import { colors, rarityPalette } from "@/styles/tokens"
import { megaText } from "@/components/game/levelUp/cardFace"
import type { CardIconKey } from "@/assets/cardIcons/layout"
import type { ActiveSkillId, PassiveSkillId } from "@/types/skills"

// Feature 030 Revision 1 (research R11, data-model.md section 7): what one acquired skill shows
// in the "Skills Acquired" section of the Pause and Run in Progress screens. Pure: no Vue, no DOM.

export interface AcquiredSkill {
  cardKey: ActiveSkillId | PassiveSkillId
  kind: "active" | "passive"
  /** Times the key was taken, 1..MAX_SKILL_LEVEL. */
  level: number
  /** An active at the maximum level. */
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
    const level = Math.min(count, MAX_SKILL_LEVEL)
    if (definition.kind === "active") {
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
