import type { Player } from "@/game/entities/Player"
import type { WeaponType } from "@/types/item"
import type { BasicAttackStats } from "@/data/basicAttack.config"

/**
 * Hero-weapon synergy bonuses applied once during scene initialization.
 *
 * Each entry pairs a hero archetype with the weapon family it specialises in.
 * When the player walks into a run with a matching hero/weapon combo, the
 * synergy fires and either mutates the BasicAttack stats (e.g. extra pierce
 * or projectile count) or buffs the player's attack speed directly.
 *
 * Tuning:
 *   archer + bow   →  +1 pierce per arrow.
 *   warrior + sword → +20% attack speed (faster sweeps).
 *   mage + staff   →  +1 lightning bolt (chain to a second target).
 */
const SYNERGY_TABLE: ReadonlyArray<{
  heroId: string
  weaponType: WeaponType
  apply: (stats: BasicAttackStats, player: Player) => void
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
    label: "Warrior + Sword → +20% attack speed",
    apply: (_stats, player) => {
      player.attackSpeed *= 1.2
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
 * Mutates `stats` and `player` in place when a synergy matches.
 * Returns the human-readable label for debug logging, or null on no match.
 */
export const applyHeroWeaponSynergy = (
  heroId: string,
  weaponType: WeaponType,
  stats: BasicAttackStats,
  player: Player,
): string | null => {
  const hit = SYNERGY_TABLE.find(
    (entry) => entry.heroId === heroId && entry.weaponType === weaponType
  )
  if (!hit) return null
  hit.apply(stats, player)
  return hit.label
}
