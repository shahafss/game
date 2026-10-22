import { GEAR_THEME_HERO, getItemBase } from "@/data/items.catalog"
import { getHeroConfig } from "@/data/heroes.config"

/**
 * The theme line of an armor-like item, for example "Plate · Warrior gear".
 * Undefined for weapons, amulets and rings (no theme) and for unknown bases.
 */
export const getGearThemeLine = (baseId: string): string | undefined => {
  const theme = getItemBase(baseId)?.theme
  if (!theme) return undefined
  const heroName = getHeroConfig(GEAR_THEME_HERO[theme])?.name
  if (!heroName) return undefined
  return `${theme.charAt(0).toUpperCase()}${theme.slice(1)} · ${heroName} gear`
}
