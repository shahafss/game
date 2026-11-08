import { SKILL_DEFINITIONS } from "@/data/skills.catalog"
import type { RunSkillLevels } from "@/data/skillOffers.rules"
import type { CharacterStats } from "@/types/character"
import type { PassiveStat } from "@/types/skills"

// Feature 028 (FR-014-FR-017; research R3): how the passives change the hero's stats. Applied to
// the permanent stats once, from the owned levels, so the order of the picks never matters.

/** The lowest factor the active skill cooldowns can reach. */
export const ACTIVE_COOLDOWN_FLOOR = 0.5

export type PassiveTotals = Readonly<Record<PassiveStat, number>>

/** The running total of each passive stat: the sum of perLevel x level. */
export const runPassiveTotals = (levels: RunSkillLevels): PassiveTotals => {
  const totals: Record<PassiveStat, number> = {
    atk: 0,
    attackSpeed: 0,
    moveSpeed: 0,
    hp: 0,
    critChance: 0,
    critDmg: 0,
    activeCooldown: 0,
  }
  for (const definition of SKILL_DEFINITIONS) {
    if (definition.kind !== "passive") continue
    totals[definition.stat] += definition.perLevel * (levels[definition.cardKey] ?? 0)
  }
  return totals
}

/** The hero's stats with the run's passives on top of the permanent stats. */
export const applyRunPassives = (
  permanent: CharacterStats,
  levels: RunSkillLevels
): CharacterStats => {
  const totals = runPassiveTotals(levels)
  return {
    ...permanent,
    atk: permanent.atk * (1 + totals.atk),
    attackSpeed: permanent.attackSpeed * (1 + totals.attackSpeed),
    moveSpeed: permanent.moveSpeed * (1 + totals.moveSpeed),
    hp: Math.round(permanent.hp * (1 + totals.hp)),
    critChance: permanent.critChance + totals.critChance,
    critDmg: permanent.critDmg + totals.critDmg,
  }
}

/** The factor the active skill cooldowns are multiplied by (Focus lowers it, never below 0.5). */
export const activeCooldownFactor = (levels: RunSkillLevels): number =>
  Math.max(ACTIVE_COOLDOWN_FLOOR, 1 - runPassiveTotals(levels).activeCooldown)
