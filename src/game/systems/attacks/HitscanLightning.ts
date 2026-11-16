import type { AttackContext, AttackStrategy, BeamAnchor } from "@/game/systems/attacks/AttackStrategy"
import { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Targetable } from "@/game/util/math"
import type { WeaponType } from "@/types/item"
import { nearestTarget } from "@/game/util/math"
import { skillHitDamage } from "@/data/specialSkills.rules"

const NO_BOSSES: readonly Targetable[] = []

/**
 * STAFF archetype — instant-hit lightning. No projectiles are spawned;
 * damage is resolved on the same frame the cooldown ticks over.
 *
 * If `stats.count > 1`, the bolt chains: each new bolt hops from the last
 * struck enemy to the next-closest alive enemy that has not been hit yet.
 * Chain reach uses a fixed multiple of `stats.range` so a larger count
 * can't accidentally span the whole map.
 *
 * The bolts are shown by `ctx.lightning` (feature 018): this strategy creates no game objects and
 * no tweens. Its working collections are members, cleared at the start of each call, so an attack
 * allocates nothing (Principle V).
 */
export class HitscanLightning implements AttackStrategy {
  readonly weaponType: WeaponType = "staff"

  private readonly hitSet = new Set<Targetable>()
  private readonly killedEnemies: Enemy[] = []
  private readonly killedBosses: Boss[] = []
  // The hero's position, the origin of targeting and range.
  private readonly heroPosition = { x: 0, y: 0 }
  // Where the first beam starts: the staff's crystal as drawn (feature 018).
  private readonly beamStart = { x: 0, y: 0 }

  execute(ctx: AttackContext): boolean {
    const {
      player,
      enemies,
      bosses,
      stats,
      onEnemyKilled,
      onBossKilled,
      onDamageDealt,
      lightning,
    } = ctx
    const origin = this.heroPosition
    origin.x = player.container.x
    origin.y = player.container.y
    const rangeSq = stats.range * stats.range

    const firstTarget = nearestTarget<Targetable>(
      origin,
      enemies.all,
      bosses?.allBosses ?? NO_BOSSES,
      rangeSq
    )
    if (!firstTarget) return false

    const killedEnemies = this.killedEnemies
    const killedBosses = this.killedBosses
    const hitSet = this.hitSet
    killedEnemies.length = 0
    killedBosses.length = 0
    hitSet.clear()
    // Where the current bolt starts: the staff's crystal (the hero's position when the held
    // weapon has no beam start point), then the previous target. Targeting stays at the hero.
    let fromX = origin.x
    let fromY = origin.y
    // Only the first beam follows the staff, and only when its start was found
    let anchor: BeamAnchor | undefined
    if (lightning && player.writeBeamStart(this.beamStart)) {
      fromX = this.beamStart.x
      fromY = this.beamStart.y
      anchor = player
    }
    let target: Targetable | null = firstTarget
    const chainReachSq = stats.range * 0.7 * (stats.range * 0.7)

    const totalBolts = Math.max(1, stats.count)
    for (let boltIndex = 0; boltIndex < totalBolts; boltIndex++) {
      if (!target) break
      hitSet.add(target)

      // One crit roll per bolt (feature 036, FR-025)
      const crit = ctx.random() < player.critRollChance
      const damage = skillHitDamage(player.atk, stats.damageMultiplier, crit, player.critDmg)
      if (isEnemy(target)) {
        if (target.applyDamage(damage)) killedEnemies.push(target)
      } else {
        const boss = target as Boss
        if (boss.applyDamage(damage)) killedBosses.push(boss)
      }
      const targetX = target.sprite.x
      const targetY = target.sprite.y
      onDamageDealt?.(targetX, targetY, damage, crit)

      lightning?.playBeam(fromX, fromY, targetX, targetY, anchor)
      anchor = undefined
      lightning?.playHalo(targetX, targetY)

      fromX = targetX
      fromY = targetY
      // Chain hops to enemies only — bosses are too rare to chain to/through.
      target = pickNextChainTarget(fromX, fromY, enemies.all, hitSet, chainReachSq)
    }

    player.playAttack()

    for (let index = 0; index < killedEnemies.length; index++) onEnemyKilled(killedEnemies[index])
    for (let index = 0; index < killedBosses.length; index++) onBossKilled(killedBosses[index])
    return true
  }
}

const isEnemy = (target: Targetable): target is Enemy => target instanceof Enemy

const pickNextChainTarget = (
  fromX: number,
  fromY: number,
  candidates: readonly Enemy[],
  exclude: ReadonlySet<Targetable>,
  maxRangeSq: number
): Enemy | null => {
  let best: Enemy | null = null
  let bestDistSq = maxRangeSq
  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index]
    if (!candidate.alive) continue
    if (exclude.has(candidate)) continue
    const offsetX = candidate.sprite.x - fromX
    const offsetY = candidate.sprite.y - fromY
    const distSq = offsetX * offsetX + offsetY * offsetY
    if (distSq < bestDistSq) {
      bestDistSq = distSq
      best = candidate
    }
  }
  return best
}
