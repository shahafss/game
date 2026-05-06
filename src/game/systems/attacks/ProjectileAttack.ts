import type { AttackContext, AttackStrategy } from "@/game/systems/attacks/AttackStrategy"
import type { WeaponType } from "@/types/item"
import type { Enemy } from "@/game/entities/Enemy"
import type { Targetable } from "@/game/systems/CombatSystem"
import { nearest } from "@/game/util/math"

const PROJECTILE_TINT = 0xfff1a8
const PROJECTILE_SPEED = 540
const PROJECTILE_RANGE_MS = 1400
const PROJECTILE_SCALE = 1
const SPREAD_DEG = 14

const isAlive = (e: Targetable): boolean => e.alive
const positionOf = (e: Targetable): { x: number; y: number } => e.sprite
const isEnemyAlive = (e: Enemy): boolean => e.alive
const enemyPosition = (e: Enemy): { x: number; y: number } => e.sprite

/**
 * BOW archetype — finds the nearest target within range and fires N
 * projectiles from the shared {@link ProjectilePool}.
 *
 * Honours both `count` (number of arrows) and `piercing` (per-shot pierce
 * budget passed straight into Projectile.fire). Multi-shot fans the spread
 * around the targeting axis so volleys are visually readable.
 */
export class ProjectileAttack implements AttackStrategy {
  readonly weaponType: WeaponType = "bow"

  execute(ctx: AttackContext): void {
    const { player, enemies, projectiles, bosses, stats } = ctx
    const origin = player.getWorldPosition()
    const rangeSq = stats.range * stats.range

    const bossAll = bosses?.allBosses ?? []
    const nearestBoss =
      bossAll.length > 0 ? nearest(origin, bossAll, isAlive, positionOf, rangeSq) : null
    const target =
      nearestBoss ?? nearest(origin, enemies.all, isEnemyAlive, enemyPosition, rangeSq)
    if (!target) return

    const dx = target.sprite.x - origin.x
    const dy = target.sprite.y - origin.y
    const baseAngle = Math.atan2(dy, dx)

    const crit = Math.random() < player.critChance
    const damage = Math.max(
      1,
      Math.round(player.atk * stats.damageMultiplier * (crit ? player.critDmg : 1))
    )

    const count = Math.max(1, stats.count)
    const spreadRad = (SPREAD_DEG * Math.PI) / 180

    for (let i = 0; i < count; i++) {
      let angle: number
      if (count === 1) {
        angle = baseAngle
      } else {
        const step = spreadRad / (count - 1)
        angle = baseAngle - spreadRad / 2 + step * i
      }

      const dirX = Math.cos(angle)
      const dirY = Math.sin(angle)

      const proj = projectiles.acquire()
      if (!proj) return

      proj.fire({
        x: origin.x + dirX * 18,
        y: origin.y + dirY * 18,
        dirX,
        dirY,
        speed: PROJECTILE_SPEED,
        damage,
        crit,
        rangeMs: PROJECTILE_RANGE_MS,
        scale: PROJECTILE_SCALE,
        tint: PROJECTILE_TINT,
        piercesRemaining: stats.piercing,
      })
    }

    // Trigger the player's attack swing facing the target — same hook the
    // legacy base_arrow used so the warrior animator stays in sync.
    player.playAttack(dx >= 0 ? 1 : -1)
  }
}
