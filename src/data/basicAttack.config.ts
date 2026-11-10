import type { WeaponType } from "@/types/item"

/**
 * Per-weapon-type baseline stats for the modular Basic Attack system.
 * Shared between Vue (resolves cmd:start-run payload) and Phaser
 * (BasicAttackSystem reads it as the strategy's starting config).
 *
 * Effective values are derived at runtime:
 *   - Effective cooldown = cooldownMs / player.attackSpeed.
 *   - Damage             = round(player.atk × damageMultiplier × critMul).
 *   - count / piercing   = fixed per weapon (feature 031 removed the hero–weapon bonus).
 */
export interface BasicAttackStats {
  /** Base cooldown in ms, before player.attackSpeed scaling. */
  cooldownMs: number
  /** Multiplier applied to player.atk to compute final hit damage. */
  damageMultiplier: number
  /** Effective range in pixels for target acquisition / arc / hitscan. */
  range: number
  /** Number of projectiles, lightning bolts, or melee sweeps per tick. */
  count: number
  /** Bonus pierces (BOW). 0 = no pierce, -1 = infinite. Ignored by SWORD/STAFF. */
  piercing: number
  /** Sweep arc in degrees (SWORD/PUNCH). 360 = full circle. Ignored by BOW/STAFF. */
  arcDeg: number
  /** Knockback distance in px for enemies hit by SWORD/PUNCH (0 = no push). Ignored by BOW/STAFF. */
  knockback: number
}

/** How far a sword hit slides a regular enemy away from the hero. */
export const SWORD_KNOCKBACK_DISTANCE_PX = 24
/** How long (game time) the slide lasts; the enemy neither chases nor attacks meanwhile. */
export const SWORD_KNOCKBACK_DURATION_MS = 120

/**
 * Tunable defaults for each weapon archetype. Damage values are intentionally
 * weighted to make every archetype viable (sword ~ heavy AoE, bow ~ ranged
 * sustained, staff ~ instant hits with optional chain, none ~ desperate fallback).
 */
export const BASIC_ATTACK_CONFIG: Readonly<Record<WeaponType, BasicAttackStats>> = Object.freeze({
  sword: {
    cooldownMs: 700,
    damageMultiplier: 1.5,
    range: 90,
    count: 1,
    piercing: 0,
    arcDeg: 90,
    knockback: SWORD_KNOCKBACK_DISTANCE_PX,
  },
  bow: {
    cooldownMs: 1000,
    damageMultiplier: 1.0,
    range: 520,
    count: 1,
    piercing: 0,
    arcDeg: 0,
    knockback: 0,
  },
  staff: {
    cooldownMs: 1100,
    damageMultiplier: 1.7,
    range: 480,
    count: 1,
    piercing: 0,
    arcDeg: 0,
    knockback: 0,
  },
  none: {
    cooldownMs: 600,
    damageMultiplier: 0.6,
    range: 70,
    count: 1,
    piercing: 0,
    arcDeg: 90,
    knockback: 0,
  },
})

export const cloneBasicAttackStats = (weaponType: WeaponType): BasicAttackStats => ({
  ...BASIC_ATTACK_CONFIG[weaponType],
})
