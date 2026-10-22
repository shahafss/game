import type { WeaponType } from "@/types/item"
import type { BasicAttackStats } from "@/data/basicAttack.config"

/**
 * Hero-weapon synergy bonuses applied once during scene initialization.
 *
 * Each entry pairs a hero archetype with the weapon family it specialises in.
 * When the player walks into a run with a matching hero/weapon combo, the
 * synergy fires and mutates the BasicAttack stats (extra pierce, projectile
 * count or sweep radius). A synergy changes how the attack behaves and never
 * a player stat, so in-run stats always equal the stats panel.
 *
 * Tuning:
 *   archer + bow   →  +1 pierce per arrow.
 *   warrior + sword → +30% sword hit radius (140 → 182 px).
 *   mage + staff   →  +1 lightning bolt (chain to a second target).
 */
const SYNERGY_TABLE: ReadonlyArray<{
  heroId: string
  weaponType: WeaponType
  apply: (stats: BasicAttackStats) => void
  label: string
}> = [
  {
    heroId: "archer",
    weaponType: "bow",
    label: "Archer + Bow → +1 pierce",
    apply: (stats) => {
      stats.piercing = stats.piercing < 0 ? stats.piercing : stats.piercing + 1
    },
  },
  {
    heroId: "warrior",
    weaponType: "sword",
    label: "Warrior + Sword → +30% hit radius",
    apply: (stats) => {
      stats.range *= 1.3
    },
  },
  {
    heroId: "mage",
    weaponType: "staff",
    label: "Mage + Staff → +1 lightning bolt",
    apply: (stats) => {
      stats.count += 1
    },
  },
]

/**
 * Mutates `stats` in place when a synergy matches.
 * Returns the human-readable label for debug logging, or null on no match.
 */
export const applyHeroWeaponSynergy = (
  heroId: string,
  weaponType: WeaponType,
  stats: BasicAttackStats
): string | null => {
  const hit = SYNERGY_TABLE.find(
    (entry) => entry.heroId === heroId && entry.weaponType === weaponType
  )
  if (!hit) return null
  hit.apply(stats)
  return hit.label
}
