import type * as Phaser from "phaser"
import type { ActiveSkillContext } from "@/game/systems/ActiveSkillSystem"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { ProjectileFireOptions } from "@/game/entities/Projectile"
import { ACTIVE_SPAWN_OFFSET_PX, ACTIVE_TARGET_RANGE_PX } from "@/data/activeSkills.config"
import { fanAngle } from "@/data/activeSkills.rules"
import { skillHitDamage } from "@/data/specialSkills.rules"
import { nearestTarget } from "@/game/util/math"
import type { Targetable } from "@/game/util/math"

// Shared parts of the active skill classes (feature 028, research R5): the cooldown accumulator,
// the aim, the fan of projectiles and the damage of one projectile hit. Nothing here allocates
// per call.

const TARGET_RANGE_SQ = ACTIVE_TARGET_RANGE_PX * ACTIVE_TARGET_RANGE_PX

/**
 * A skill's cooldown accumulator. The period is read per frame (the Focus factor can change it).
 * A cast keeps the overshoot of its frame and never banks more than one period, so a lag spike
 * cannot burst-fire; with no target the skill stays ready (`keepReady`).
 */
export class ActiveCooldown {
  private accMs = 0

  /** Adds the frame; true when a cast is due. */
  advance(deltaMs: number, periodMs: number): boolean {
    this.accMs += deltaMs
    return this.accMs >= periodMs
  }

  /** The cast happened: pay one period (the overshoot stays, capped at one period). */
  spend(periodMs: number): void {
    this.accMs = Math.min(this.accMs - periodMs, periodMs)
  }

  /** Nothing to aim at: wait, ready, for the first target. */
  keepReady(periodMs: number): void {
    this.accMs = periodMs
  }

  reset(): void {
    this.accMs = 0
  }

  /** The play time gathered toward the next cast. */
  get progressMs(): number {
    return this.accMs
  }

  /** Puts a saved accumulator back; a value that is not a finite number >= 0 becomes 0. */
  restore(progressMs: number): void {
    this.accMs = Number.isFinite(progressMs) && progressMs > 0 ? progressMs : 0
  }
}

/**
 * The nearest alive enemy or boss within the target range of the hero and inside the camera's
 * visible view (feature 043, FR-019, research R7), or null.
 */
export const findAimTarget = (context: ActiveSkillContext): Targetable | null =>
  nearestTarget<Targetable>(
    context.player.container,
    context.enemies.all,
    context.bosses.allBosses,
    TARGET_RANGE_SQ,
    context.scene.cameras.main.worldView
  )

/**
 * Fires `count` projectiles of a volley from the hero. `options` holds everything that is the same
 * for every projectile of the skill; only the position and direction are written here. A spread of
 * 360 degrees is an even ring. `excludedSprite` is added to each projectile's hit set. Returns how many were fired (a full pool skips the rest).
 */
export const fireVolley = (
  context: ActiveSkillContext,
  options: ProjectileFireOptions,
  originX: number,
  originY: number,
  baseAngle: number,
  count: number,
  spreadDeg: number,
  excludedSprite: Phaser.Physics.Arcade.Sprite | null = null
): number => {
  let fired = 0
  for (let index = 0; index < count; index++) {
    const angle = fanAngle(index, count, spreadDeg, baseAngle)
    const dirX = Math.cos(angle)
    const dirY = Math.sin(angle)
    const projectile = context.projectiles.acquire()
    if (!projectile) continue
    options.x = originX + dirX * ACTIVE_SPAWN_OFFSET_PX
    options.y = originY + dirY * ACTIVE_SPAWN_OFFSET_PX
    options.dirX = dirX
    options.dirY = dirY
    projectile.fire(options)
    // A split starts on the target that was just hit: it must not hit that one again.
    if (excludedSprite !== null) projectile.hitSprites.add(excludedSprite)
    fired += 1
  }
  return fired
}

/**
 * One projectile hit on one target: one crit roll, the damage, one damage number and, on a kill,
 * the hand-over to the scene. Returns true when the target died.
 */
export const dealProjectileDamage = (
  context: ActiveSkillContext,
  multiplier: number,
  target: Enemy | Boss,
  isBoss: boolean
): boolean => {
  const { player, callbacks } = context
  const isCrit = context.random() < player.critRollChance
  const damage = skillHitDamage(player.atk, multiplier, isCrit, player.critDmg)
  const lethal = target.applyDamage(damage)
  callbacks.onDamageDealt(target.sprite.x, target.sprite.y, damage, isCrit)
  if (lethal) {
    if (isBoss) callbacks.onBossKilled(target as Boss)
    else callbacks.onEnemyKilled(target as Enemy)
  }
  return lethal
}
