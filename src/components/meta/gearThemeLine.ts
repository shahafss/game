import { GEAR_THEME_HERO, getItemBase, getItemClassHero } from "@/data/items.catalog"
import { getHeroConfig } from "@/data/heroes.config"
import { canHeroEquip } from "@/data/equipment.rules"

const capitalise = (word: string): string => `${word.charAt(0).toUpperCase()}${word.slice(1)}`

/**
 * The class line of an item: "Plate · Warrior gear" for armor-like gear and "Sword · Warrior
 * weapon" for weapons (feature 031 FR-005a). Undefined for amulets and rings (no class) and for
 * unknown bases.
 */
export const getGearThemeLine = (baseId: string): string | undefined => {
  const base = getItemBase(baseId)
  if (!base) return undefined
  if (base.slot === "weapon") {
    const weaponHero = getItemClassHero(baseId)
    const weaponHeroName = weaponHero ? getHeroConfig(weaponHero)?.name : undefined
    if (!base.weaponType || !weaponHeroName) return undefined
    return `${capitalise(base.weaponType)} · ${weaponHeroName} weapon`
  }
  if (!base.theme) return undefined
  const heroName = getHeroConfig(GEAR_THEME_HERO[base.theme])?.name
  if (!heroName) return undefined
  return `${capitalise(base.theme)} · ${heroName} gear`
}

/**
 * The line that explains why `heroId` cannot equip an item, for example "Can be equipped by Mage
 * only". Undefined when the hero may equip it (own class, amulets, rings, unknown bases).
 */
export const getClassLockLine = (baseId: string, heroId: string): string | undefined => {
  if (canHeroEquip(heroId, baseId)) return undefined
  const classHero = getItemClassHero(baseId)
  const heroName = classHero ? getHeroConfig(classHero)?.name : undefined
  return heroName ? `Can be equipped by ${heroName} only` : undefined
}
