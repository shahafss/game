import * as Phaser from "phaser"
import type { AttackContext, AttackStrategy } from "@/game/systems/attacks/AttackStrategy"
import { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Targetable } from "@/game/systems/CombatSystem"
import type { WeaponType } from "@/types/item"
import { nearest } from "@/game/util/math"

const BOLT_TINT = 0xb37bff
const BOLT_DEPTH = 12
const BOLT_DURATION_MS = 180
const BOLT_THICKNESS = 4
const HALO_RADIUS = 22

const isAlive = (e: Targetable): boolean => e.alive
const positionOf = (e: Targetable): { x: number; y: number } => e.sprite
const isEnemyAlive = (e: Enemy): boolean => e.alive
const enemyPosition = (e: Enemy): { x: number; y: number } => e.sprite

/**
 * STAFF archetype — instant-hit lightning. No projectiles are spawned;
 * damage is resolved on the same frame the cooldown ticks over.
 *
 * If `stats.count > 1`, the bolt chains: each new bolt hops from the last
 * struck enemy to the next-closest alive enemy that has not been hit yet.
 * Chain reach uses a fixed multiple of `stats.range` so a +count synergy
 * can't accidentally span the whole map.
 */
export class HitscanLightning implements AttackStrategy {
  readonly weaponType: WeaponType = "staff"

  execute(ctx: AttackContext): void {
    const { scene, player, enemies, bosses, stats, onEnemyKilled, onBossKilled, onDamageDealt } = ctx
    const origin = player.getWorldPosition()
    const rangeSq = stats.range * stats.range

    const bossAll = bosses?.allBosses ?? []
    const firstBoss =
      bossAll.length > 0 ? nearest(origin, bossAll, isAlive, positionOf, rangeSq) : null
    const firstTarget: Targetable | null =
      firstBoss ?? nearest(origin, enemies.all, isEnemyAlive, enemyPosition, rangeSq)
    if (!firstTarget) return

    const crit = Math.random() < player.critChance
    const damage = Math.max(
      1,
      Math.round(player.atk * stats.damageMultiplier * (crit ? player.critDmg : 1))
    )

    const killedEnemies: Enemy[] = []
    const killedBosses: Boss[] = []
    const hitSet = new Set<Targetable>()
    let from = origin
    let target: Targetable | null = firstTarget
    const chainReachSq = (stats.range * 0.7) * (stats.range * 0.7)

    const totalBolts = Math.max(1, stats.count)
    for (let i = 0; i < totalBolts; i++) {
      if (!target) break
      hitSet.add(target)

      if (isEnemy(target)) {
        if (target.applyDamage(damage)) killedEnemies.push(target)
      } else {
        const boss = target as Boss
        if (boss.applyDamage(damage)) killedBosses.push(boss)
      }
      onDamageDealt?.(target.sprite.x, target.sprite.y, damage, crit)

      this.playBoltVfx(scene, from.x, from.y, target.sprite.x, target.sprite.y)

      from = { x: target.sprite.x, y: target.sprite.y }
      // Chain hops to enemies only — bosses are too rare to chain to/through.
      target = pickNextChainTarget(from, enemies.all, hitSet, chainReachSq)
    }

    player.playAttack()

    for (const e of killedEnemies) onEnemyKilled(e)
    for (const b of killedBosses) onBossKilled(b)
  }

  private playBoltVfx(
    scene: Phaser.Scene,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): void {
    const g = scene.add.graphics()
    g.setDepth(BOLT_DEPTH)

    g.lineStyle(BOLT_THICKNESS + 4, BOLT_TINT, 0.35)
    g.lineBetween(x1, y1, x2, y2)
    g.lineStyle(BOLT_THICKNESS, 0xffffff, 1)
    g.lineBetween(x1, y1, x2, y2)

    g.fillStyle(BOLT_TINT, 0.45)
    g.fillCircle(x2, y2, HALO_RADIUS)
    g.fillStyle(0xffffff, 0.7)
    g.fillCircle(x2, y2, HALO_RADIUS * 0.45)

    scene.tweens.add({
      targets: g,
      alpha: 0,
      duration: BOLT_DURATION_MS,
      ease: "Power2.Out",
      onComplete: () => g.destroy(),
    })
  }
}

const isEnemy = (t: Targetable): t is Enemy => t instanceof Enemy

const pickNextChainTarget = (
  from: { x: number; y: number },
  candidates: readonly Enemy[],
  exclude: ReadonlySet<Targetable>,
  maxRangeSq: number,
): Enemy | null => {
  let best: Enemy | null = null
  let bestDistSq = maxRangeSq
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]
    if (!c.alive) continue
    if (exclude.has(c)) continue
    const dx = c.sprite.x - from.x
    const dy = c.sprite.y - from.y
    const d = dx * dx + dy * dy
    if (d < bestDistSq) {
      bestDistSq = d
      best = c
    }
  }
  return best
}
