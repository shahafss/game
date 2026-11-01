import type * as Phaser from "phaser"
import type { AttackContext, AttackStrategy } from "@/game/systems/attacks/AttackStrategy"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { WeaponType } from "@/types/item"
import { SWORD_SLASH_TIMING } from "@/data/heroArt.config"

const VFX_DURATION_MS = 220
const VFX_DEPTH = 12
const SWORD_TINT = 0xffe0a0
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

  execute(ctx: AttackContext): void {
    const { player, enemies, bosses, stats, scene, onEnemyKilled, onBossKilled, onDamageDealt } =
      ctx
    const origin = player.getWorldPosition()
    const aim = player.getAimDirection()
    const baseAngle = Math.atan2(aim.y, aim.x)

    const rangeSq = stats.range * stats.range
    const halfArcRad = ((stats.arcDeg / 2) * Math.PI) / 180
    const cosHalf = Math.cos(halfArcRad)

    const crit = ctx.random() < player.critChance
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
        if (stats.knockback > 0) enemy.applyKnockback(dx, dy, stats.knockback)
        continue
      }

      // Angular gate: dot(facing, normalize(toEnemy)) ≥ cos(half-arc).
      const invLen = 1 / Math.sqrt(distSq)
      const nx = dx * invLen
      const ny = dy * invLen
      const dot = nx * cosBase + ny * sinBase
      if (dot < cosHalf) continue

      if (stats.knockback > 0) enemy.applyKnockback(dx, dy, stats.knockback)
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
    player.playAttack(aim.y)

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

    // The sword's arc is the swing's slash: it shows when the sword starts to slash and fades until
    // the sword is back, so the effect and the swing (WeaponSwing) share SWORD_SLASH_TIMING. The
    // damage was dealt at once. The fist's effect is unchanged (research R19.10).
    const isSword = this.weaponType === "sword"
    const delayMs = isSword ? SWORD_SLASH_TIMING.windUpMs : 0
    const durationMs = isSword
      ? SWORD_SLASH_TIMING.slashMs + SWORD_SLASH_TIMING.recoverMs
      : VFX_DURATION_MS
    const tint = isSword ? SWORD_TINT : PUNCH_TINT
    g.fillStyle(tint, 0.22)
    g.slice(0, 0, range, baseAngle - halfArcRad, baseAngle + halfArcRad, false)
    g.fillPath()
    g.lineStyle(3, tint, 0.85)
    g.beginPath()
    g.arc(0, 0, range, baseAngle - halfArcRad, baseAngle + halfArcRad, false)
    g.strokePath()

    if (delayMs > 0) g.setVisible(false)
    scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.12,
      scaleY: 1.12,
      delay: delayMs,
      duration: durationMs,
      ease: "Power2.Out",
      onStart: () => g.setVisible(true),
      onComplete: () => g.destroy(),
    })
  }
}
