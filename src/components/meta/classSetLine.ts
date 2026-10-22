import { HERO_GEAR_THEME } from "@/data/items.catalog"
import { CLASS_SET_SLOTS, CLASS_SET_TIERS, classSetBonusFor } from "@/data/classSet.rules"

const formatPercent = (fraction: number): string => `+${Math.round(fraction * 100)}%`

const capitalize = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

/** One row of the tier chart: its text and whether it is the highest tier reached. */
export interface ClassSetTierRow {
  text: string
  current: boolean
}

/**
 * The class set line of the Character screen (contracts/class-sets.md "UI rules"), for example
 * "Plate Set 2/5". Only the set name and the count: the bonus is in the tier chart the line opens
 * (the component draws the info mark). Undefined for a hero without a set theme.
 */
export const formatClassSetLine = (heroId: string, count: number): string | undefined => {
  const theme = HERO_GEAR_THEME[heroId]
  if (!theme) return undefined

  return `${capitalize(theme)} Set ${count}/${CLASS_SET_SLOTS.length}`
}

/**
 * The tier chart rows, lowest tier first ("2 pieces: +10%", "4 pieces: +20%", "5 pieces: +30%").
 * `current` is true only on the highest tier reached (none for 0-1 pieces).
 */
export const formatClassSetTiers = (count: number): ClassSetTierRow[] => {
  const reachedBonus = classSetBonusFor(count)
  return [...CLASS_SET_TIERS].reverse().map((tier) => ({
    text: `${tier.pieces} pieces: ${formatPercent(tier.bonus)}`,
    current: reachedBonus > 0 && tier.bonus === reachedBonus,
  }))
}
