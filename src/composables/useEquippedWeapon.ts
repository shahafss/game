import type { Item, EquipSlot, WeaponType } from "@/types/item"
import type { ItemId } from "@/types/ids"
import type { EquippedWeaponInfo } from "@/types/events"
import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"
import { getItemBase } from "@/data/items.catalog"

/**
 * Resolves the active hero's equipped weapon into the bridge-ready
 * {@link EquippedWeaponInfo} payload. Falls back to a "none" archetype
 * (bare-fist punch) when the weapon slot is empty so RunScene always
 * receives a fully-typed payload.
 *
 * Catalog lookup is authoritative — items serialised to localStorage before
 * weaponType was added to the Item shape still resolve correctly.
 */
export const resolveEquippedWeapon = (
  inventory: readonly Item[],
  equipped: Partial<Record<EquipSlot, ItemId>>,
): EquippedWeaponInfo => {
  const weaponId = equipped.weapon
  const weapon =
    weaponId !== undefined ? inventory.find((it) => it.id === weaponId) : undefined

  const base = weapon ? getItemBase(weapon.baseId) : undefined
  const weaponType: WeaponType = base?.weaponType ?? weapon?.weaponType ?? "none"
  const cfg = BASIC_ATTACK_CONFIG[weaponType]
  const damage = weapon?.baseStats.atk ?? 0

  return {
    weaponType,
    damage,
    cooldown: cfg.cooldownMs,
    range: cfg.range,
  }
}
