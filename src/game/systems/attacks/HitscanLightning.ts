import type {
  AttackContext,
  AttackStrategy,
  BeamAnchor,
} from "@/game/systems/attacks/AttackStrategy"
import { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Targetable } from "@/game/util/math"
import type { WeaponType } from "@/types/item"
import { nearestTarget } from "@/game/util/math"
import { skillHitDamage } from "@/data/specialSkills.rules"
import { STAFF_SHAPES } from "@/data/basicAttackCards.config"
import { nearestTargetsInto, nextChainTarget } from "@/data/basicAttackTargeting.rules"

const NO_BOSSES: readonly Targetable[] = []

/** A bounce reaches this share of the staff's range from the last target hit. */
const CHAIN_REACH_SCALE = 0.7

/**
 * STAFF archetype — instant-hit lightning. No projectiles are spawned;
 * damage is resolved on the same frame the cooldown ticks over.
 *
 * Feature 040 (spec FR-010 to FR-012, research R8): the Chain Lightning card's level picks a row
 * of `STAFF_SHAPES`. A cast fires up to `bolts` bolts. Bolt 0 strikes the nearest target (enemy or
 * boss) in range of the hero; each further bolt strikes the nearest target in range that this cast
 * has not hit yet, and the cast ends when there is none. Every bolt then bounces from its last
 * target to the nearest un-hit enemy (never a boss) within 70% of the range, up to `hitsPerBolt`
 * hits. One hit set covers the whole cast, so no target is hit twice. Every hit rolls its own crit,
 * and every beam and halo is drawn in the row's look (feature 040 Revision 1, research R16: Void
 * Storm's "Dark void", today's cyan below it; passed explicitly, `"plain"` included).
 *
 * The bolts are shown by `ctx.lightning` (feature 018): this strategy creates no game objects and
 * no tweens. Each bolt's first beam leaves from the staff's crystal and follows the staff while it
 * plays (feature 040 Revision 1, FR-011a, research R15: every bolt, not only bolt 0, so no bolt
 * looks detached when the Mage moves); the hops between enemies stay fixed. Its working
 * collections are members, cleared at the start of each call, so an attack allocates nothing
 * (Principle V).
 */
export class HitscanLightning implements AttackStrategy {
  readonly weaponType: WeaponType = "staff"

  private readonly hitSet = new Set<Targetable>()
  // The next bolt's start target, written by nearestTargetsInto (one place)
  private readonly boltStartTargets: Targetable[] = []
  private readonly killedEnemies: Enemy[] = []
  private readonly killedBosses: Boss[] = []
  // The hero's position, the origin of targeting and range.
  private readonly heroPosition = { x: 0, y: 0 }
  // Where each bolt's first beam starts: the staff's crystal as drawn (feature 018).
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
    const bossList = bosses?.allBosses ?? NO_BOSSES
    // Feature 043 (FR-019, research R7): the first bolt, later bolts and bounces choose only inside
    // the camera's visible view, read once per cast
    const view = ctx.scene.cameras.main.worldView

    const firstTarget = nearestTarget<Targetable>(origin, enemies.all, bossList, rangeSq, view)
    if (!firstTarget) return false

    const shape = STAFF_SHAPES[ctx.cardLevel() - 1]
    const look = shape.look
    const killedEnemies = this.killedEnemies
    const killedBosses = this.killedBosses
    const hitSet = this.hitSet
    const boltStartTargets = this.boltStartTargets
    killedEnemies.length = 0
    killedBosses.length = 0
    hitSet.clear()
    // Where each bolt's first beam starts: the staff's crystal (the hero's position when the held
    // weapon has no beam start point). Targeting stays at the hero.
    let boltStartX = origin.x
    let boltStartY = origin.y
    // Every bolt's first beam follows the staff (R15), but only when its start was found
    let staffAnchor: BeamAnchor | undefined
    if (lightning && player.writeBeamStart(this.beamStart)) {
      boltStartX = this.beamStart.x
      boltStartY = this.beamStart.y
      staffAnchor = player
    }
    const chainReach = stats.range * CHAIN_REACH_SCALE
    const chainReachSq = chainReach * chainReach

    for (let boltIndex = 0; boltIndex < shape.bolts; boltIndex++) {
      let target: Targetable | null = firstTarget
      if (boltIndex > 0) {
        const found = nearestTargetsInto(
          boltStartTargets,
          origin.x,
          origin.y,
          enemies.all,
          bossList,
          rangeSq,
          1,
          view,
          hitSet
        )
        if (found === 0) break
        target = boltStartTargets[0]
      }
      let fromX = boltStartX
      let fromY = boltStartY
      let anchor = staffAnchor

      for (let hitIndex = 0; hitIndex < shape.hitsPerBolt; hitIndex++) {
        if (!target) break
        hitSet.add(target)

        // One crit roll per hit (feature 036, FR-025; feature 040)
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

        lightning?.playBeam(fromX, fromY, targetX, targetY, anchor, look)
        anchor = undefined
        lightning?.playHalo(targetX, targetY, look)

        // The bolt's last hit: no bounce to look for
        if (hitIndex + 1 === shape.hitsPerBolt) break
        fromX = targetX
        fromY = targetY
        // Bounces go to enemies only — bosses are too rare to chain to/through.
        target = nextChainTarget(fromX, fromY, enemies.all, hitSet, chainReachSq, view)
      }
    }

    player.playAttack()

    for (let index = 0; index < killedEnemies.length; index++) onEnemyKilled(killedEnemies[index])
    for (let index = 0; index < killedBosses.length; index++) onBossKilled(killedBosses[index])
    return true
  }
}

const isEnemy = (target: Targetable): target is Enemy => target instanceof Enemy
