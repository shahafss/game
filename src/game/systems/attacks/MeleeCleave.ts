import type * as Phaser from "phaser"
import type { AttackContext, AttackStrategy } from "@/game/systems/attacks/AttackStrategy"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { WeaponType } from "@/types/item"

const VFX_DURATION_MS = 220
const VFX_DEPTH = 12
const SWORD_TINT = 0xffe0a0
const PUNCH_TINT = 0xffd6b0

/**
 * SWORD / PUNCH archetype — sweeps a forward-facing arc in front of the
 * player, applying damage and a knockback impulse to every alive enemy
 * inside the wedge.
 *
 * The wedge is approximated as: enemies within `stats.range` whose bearing
 * from the player falls inside `stats.arcDeg / 2` of the facing direction.
 * Squared-distance check filters out distant enemies cheaply before the
 * (more expensive) angular gate runs.
 *
 * Difference between SWORD and NONE:
 *  - SWORD has medium range / wide arc / strong knockback (passed via stats).
 *  - PUNCH (NONE) inherits the same logic with shorter range / smaller arc
 *    / softer knockback — the per-archetype defaults live in basicAttack.config.
 */
export class MeleeCleave implements AttackStrategy {
  readonly weaponType: WeaponType

  constructor(weaponType: "sword" | "none") {
    this.weaponType = weaponType
  }

  execute(ctx: AttackContext): void {
    const { player, enemies, bosses, stats, scene, onEnemyKilled, onBossKilled, onDamageDealt } =
      ctx
    const origin = player.getWorldPosition()
    const facingX = player.container.scaleX >= 0 ? 1 : -1
    const baseAngle = facingX === 1 ? 0 : Math.PI

    const rangeSq = stats.range * stats.range
    const halfArcRad = ((stats.arcDeg / 2) * Math.PI) / 180
    const cosHalf = Math.cos(halfArcRad)

    const crit = Math.random() < player.critChance
    const damage = Math.max(
      1,
      Math.round(player.atk * stats.damageMultiplier * (crit ? player.critDmg : 1))
    )

    const cosBase = Math.cos(baseAngle)
    const sinBase = Math.sin(baseAngle)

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
        if (enemy.applyDamage(damage)) killedEnemies.push(enemy)
        onDamageDealt?.(enemy.sprite.x, enemy.sprite.y, damage, crit)
        applyKnockback(enemy, dx, dy, stats.knockback)
        continue
      }

      // Angular gate: dot(facing, normalize(toEnemy)) ≥ cos(half-arc).
      const invLen = 1 / Math.sqrt(distSq)
      const nx = dx * invLen
      const ny = dy * invLen
      const dot = nx * cosBase + ny * sinBase
      if (dot < cosHalf) continue

      applyKnockback(enemy, dx, dy, stats.knockback)
      if (enemy.applyDamage(damage)) killedEnemies.push(enemy)
      onDamageDealt?.(enemy.sprite.x, enemy.sprite.y, damage, crit)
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
        if (distSq >= 1) {
          const invLen = 1 / Math.sqrt(distSq)
          const dot = dx * invLen * cosBase + dy * invLen * sinBase
          if (dot < cosHalf) continue
        }
        if (boss.applyDamage(damage)) killedBosses.push(boss)
        onDamageDealt?.(boss.sprite.x, boss.sprite.y, damage, crit)
      }
    }

    this.playSweepVfx(scene, origin.x, origin.y, baseAngle, stats.range, halfArcRad)
    player.playAttack()

    // Process kills after the iteration so we don't mutate pools mid-loop.
    for (const e of killedEnemies) onEnemyKilled(e)
    for (const b of killedBosses) onBossKilled(b)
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

    const tint = this.weaponType === "sword" ? SWORD_TINT : PUNCH_TINT
    g.fillStyle(tint, 0.22)
    g.slice(0, 0, range, baseAngle - halfArcRad, baseAngle + halfArcRad, false)
    g.fillPath()
    g.lineStyle(3, tint, 0.85)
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

const applyKnockback = (enemy: Enemy, dx: number, dy: number, force: number): void => {
  if (force <= 0) return
  const len = Math.sqrt(dx * dx + dy * dy) || 1
  const body = enemy.sprite.body as Phaser.Physics.Arcade.Body | null
  if (!body) return
  body.setVelocity((dx / len) * force, (dy / len) * force)
}
