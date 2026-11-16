import type * as Phaser from "phaser"
import type { AttackContext, AttackStrategy } from "@/game/systems/attacks/AttackStrategy"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { WeaponType } from "@/types/item"
import { skillHitDamage } from "@/data/specialSkills.rules"

const VFX_DURATION_MS = 220
const VFX_DEPTH = 12
const PUNCH_TINT = 0xffd6b0

/**
 * SWORD / PUNCH archetype — sweeps an arc along the player's last movement
 * direction, applying damage and a short knockback slide to every alive enemy
 * inside the wedge.
 *
 * The wedge is approximated as: enemies within `stats.range` whose bearing
 * from the player falls inside `stats.arcDeg / 2` of the aim direction.
 * Squared-distance check filters out distant enemies cheaply before the
 * (more expensive) angular gate runs.
 *
 * Visuals: the sword plays the pooled fire slash through `ctx.slashes` (feature 023,
 * SwordSlashSystem; its timing follows the sword's swing) and one blood splash per target it
 * damages through `ctx.hitSparks`. The fist draws its own short arc and splashes nothing.
 *
 * Difference between SWORD and NONE:
 *  - SWORD has medium range / wide arc / a short push-back (passed via stats).
 *  - PUNCH (NONE) inherits the same logic with shorter range / smaller arc
 *    / no push-back — the per-archetype defaults live in basicAttack.config.
 */
export class MeleeCleave implements AttackStrategy {
  readonly weaponType: WeaponType

  constructor(weaponType: "sword" | "none") {
    this.weaponType = weaponType
  }

  execute(ctx: AttackContext): boolean {
    const { player, enemies, bosses, stats, scene, onEnemyKilled, onBossKilled, onDamageDealt } =
      ctx
    const origin = player.getWorldPosition()
    const aim = player.getAimDirection()
    const baseAngle = Math.atan2(aim.y, aim.x)

    const rangeSq = stats.range * stats.range
    const halfArcRad = ((stats.arcDeg / 2) * Math.PI) / 180
    const cosHalf = Math.cos(halfArcRad)

    const cosBase = Math.cos(baseAngle)
    const sinBase = Math.sin(baseAngle)
    // Only the sword splashes blood on a hit (feature 023); the fist does not.
    const hitSparks = this.weaponType === "sword" ? ctx.hitSparks : undefined

    const killedEnemies: Enemy[] = []
    const all = enemies.all
    for (let i = 0; i < all.length; i++) {
      const enemy = all[i]
      if (!enemy.alive) continue

      const dx = enemy.sprite.x - origin.x
      const dy = enemy.sprite.y - origin.y
      const distSq = dx * dx + dy * dy
      if (distSq > rangeSq) continue
      if (distSq < 1) {
        // One crit roll per target hit (feature 036, FR-025)
        const crit = ctx.random() < player.critRollChance
        const damage = skillHitDamage(player.atk, stats.damageMultiplier, crit, player.critDmg)
        if (enemy.applyDamage(damage)) killedEnemies.push(enemy)
        onDamageDealt?.(enemy.sprite.x, enemy.sprite.y, damage, crit)
        // On top of the hero: no bearing, so the splash sprays along the aim.
        hitSparks?.play(enemy.sprite.x, enemy.sprite.y, aim.x, aim.y)
        if (stats.knockback > 0) enemy.applyKnockback(dx, dy, stats.knockback)
        continue
      }

      // Angular gate: dot(facing, normalize(toEnemy)) ≥ cos(half-arc).
      const invLen = 1 / Math.sqrt(distSq)
      const nx = dx * invLen
      const ny = dy * invLen
      const dot = nx * cosBase + ny * sinBase
      if (dot < cosHalf) continue

      const crit = ctx.random() < player.critRollChance
      const damage = skillHitDamage(player.atk, stats.damageMultiplier, crit, player.critDmg)
      if (stats.knockback > 0) enemy.applyKnockback(dx, dy, stats.knockback)
      if (enemy.applyDamage(damage)) killedEnemies.push(enemy)
      onDamageDealt?.(enemy.sprite.x, enemy.sprite.y, damage, crit)
      hitSparks?.play(enemy.sprite.x, enemy.sprite.y, nx, ny)
    }

    // Bosses pass through the same wedge filter — they have larger bodies but
    // we keep gating on their sprite center to stay consistent with arrows.
    const killedBosses: Boss[] = []
    if (bosses) {
      const allBosses = bosses.allBosses
      for (let i = 0; i < allBosses.length; i++) {
        const boss = allBosses[i] as Boss
        if (!boss.alive) continue
        const dx = boss.sprite.x - origin.x
        const dy = boss.sprite.y - origin.y
        const distSq = dx * dx + dy * dy
        if (distSq > rangeSq) continue
        // The splash sprays away from the hero, or along the aim when the boss is on top of it.
        let sprayX = aim.x
        let sprayY = aim.y
        if (distSq >= 1) {
          const invLen = 1 / Math.sqrt(distSq)
          sprayX = dx * invLen
          sprayY = dy * invLen
          const dot = sprayX * cosBase + sprayY * sinBase
          if (dot < cosHalf) continue
        }
        const crit = ctx.random() < player.critRollChance
        const damage = skillHitDamage(player.atk, stats.damageMultiplier, crit, player.critDmg)
        if (boss.applyDamage(damage)) killedBosses.push(boss)
        onDamageDealt?.(boss.sprite.x, boss.sprite.y, damage, crit)
        hitSparks?.play(boss.sprite.x, boss.sprite.y, sprayX, sprayY)
      }
    }

    if (this.weaponType === "sword") {
      ctx.slashes?.play(
        player.container,
        aim.x,
        aim.y,
        player.getFacing(),
        stats.range,
        stats.arcDeg
      )
    } else {
      this.playSweepVfx(scene, origin.x, origin.y, baseAngle, stats.range, halfArcRad)
    }
    player.playAttack(aim.y)

    // Process kills after the iteration so we don't mutate pools mid-loop.
    for (const e of killedEnemies) onEnemyKilled(e)
    for (const b of killedBosses) onBossKilled(b)
    return true
  }

  private playSweepVfx(
    scene: Phaser.Scene,
    x: number,
    y: number,
    baseAngle: number,
    range: number,
    halfArcRad: number
  ): void {
    const g = scene.add.graphics()
    g.setDepth(VFX_DEPTH)
    g.setPosition(x, y)

    // The fist's arc shows at once and fades over VFX_DURATION_MS.
    g.fillStyle(PUNCH_TINT, 0.22)
    g.slice(0, 0, range, baseAngle - halfArcRad, baseAngle + halfArcRad, false)
    g.fillPath()
    g.lineStyle(3, PUNCH_TINT, 0.85)
    g.beginPath()
    g.arc(0, 0, range, baseAngle - halfArcRad, baseAngle + halfArcRad, false)
    g.strokePath()

    scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.12,
      scaleY: 1.12,
      duration: VFX_DURATION_MS,
      ease: "Power2.Out",
      onComplete: () => g.destroy(),
    })
  }
}
