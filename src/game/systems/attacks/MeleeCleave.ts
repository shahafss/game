import type * as Phaser from "phaser"
import type {
  AttackContext,
  AttackStrategy,
  HitSplashEffects,
} from "@/game/systems/attacks/AttackStrategy"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { WeaponType } from "@/types/item"
import type { Facing } from "@/types/heroArt"
import { skillHitDamage } from "@/data/specialSkills.rules"
import { SWORD_SHAPES, TRINITY_SLASHES, type SlashLook } from "@/data/basicAttackCards.config"
import { cleaveHits } from "@/data/basicAttackTargeting.rules"

const VFX_DURATION_MS = 220
const VFX_DEPTH = 12
const PUNCH_TINT = 0xffd6b0

const FULL_CIRCLE_DEG = 360
// Trinity Slash: the slashes share the circle, each turned one step further from the aim.
const TRINITY_SLASH_ARC_DEG = FULL_CIRCLE_DEG / TRINITY_SLASHES
const TRINITY_STEP_RAD = (2 * Math.PI) / TRINITY_SLASHES
const TRINITY_STEP_COS = Math.cos(TRINITY_STEP_RAD)
const TRINITY_STEP_SIN = Math.sin(TRINITY_STEP_RAD)

/**
 * SWORD / PUNCH archetype — sweeps an arc along the player's last movement
 * direction, applying damage to every alive enemy inside the wedge; the sword
 * also gives some of them a short knockback slide (by chance, see "Push" below).
 *
 * The wedge is approximated as: targets within reach whose bearing from the player falls inside
 * half the arc of the aim direction (`cleaveHits`, a pure rule). A target closer than 1 px is
 * always hit.
 *
 * Feature 040 (spec FR-017 to FR-019, research R10): the sword reads the Cleave card's row of
 * `SWORD_SHAPES` on every swing: arc, reach (the weapon's range × `reachScale`), a back slash
 * behind the hero, the push chance, and at 360° the full circle of Trinity Slash (the Mega,
 * renamed from "Whirlwind" in Revision 2, research R19). Every enemy and boss is tested once, so
 * no target is hit twice per swing. The fists ignore the card and keep their stats (no push).
 *
 * Push (Revision 1, spec FR-017b, research R18): each regular enemy the sword hits draws one push
 * roll from the seeded combat stream right after its crit roll, and is pushed back the sword's
 * distance (`stats.knockback`, 24 px at every level) only when the roll is below the row's
 * `pushChance`. So a sword swing draws two numbers per enemy hit (crit, then push) and one per boss
 * hit (crit only): bosses are hit but never rolled or pushed. The fists draw only the crit roll.
 *
 * Visuals: the sword plays the pooled fire slash through `ctx.slashes` (feature 023,
 * SwordSlashSystem; its timing follows the sword's swing) and one blood splash per target it
 * damages through `ctx.hitSparks`. The back slash is a second slash with the aim negated and the
 * facing flipped; Trinity Slash plays `TRINITY_SLASHES` slashes spaced evenly around the hero.
 * Every slash of a swing gets the row's look (Revision 2, research R20: `"inferno"` for Trinity
 * Slash, `"plain"` below). The fist draws its own short arc and splashes nothing.
 *
 * The kill lists and the aim are members, cleared or rewritten at the start of each swing, so a
 * sword swing allocates nothing (Principle V).
 */
export class MeleeCleave implements AttackStrategy {
  readonly weaponType: WeaponType

  private readonly killedEnemies: Enemy[] = []
  private readonly killedBosses: Boss[] = []
  // The hero's unit aim, written by the hero on every swing.
  private readonly aim = { x: 1, y: 0 }

  constructor(weaponType: "sword" | "none") {
    this.weaponType = weaponType
  }

  execute(ctx: AttackContext): boolean {
    const { player, enemies, bosses, stats, scene, onEnemyKilled, onBossKilled, onDamageDealt } =
      ctx
    const isSword = this.weaponType === "sword"
    const originX = player.container.x
    const originY = player.container.y
    const aim = this.aim
    player.writeAimDirection(aim)
    const baseAngle = Math.atan2(aim.y, aim.x)
    // The unit aim: the hit test needs a unit vector whatever the aim's length.
    const aimUnitX = Math.cos(baseAngle)
    const aimUnitY = Math.sin(baseAngle)

    // The fists ignore the card: their stats are the whole swing.
    const shape = isSword ? SWORD_SHAPES[ctx.cardLevel() - 1] : null
    const reach = shape ? stats.range * shape.reachScale : stats.range
    const arcDeg = shape ? shape.arcDeg : stats.arcDeg
    const backSlash = shape ? shape.backSlash : false
    const fullCircle = arcDeg >= FULL_CIRCLE_DEG

    const reachSq = reach * reach
    const halfArcRad = ((arcDeg / 2) * Math.PI) / 180
    const cosHalfArc = Math.cos(halfArcRad)
    // Only the sword splashes blood on a hit (feature 023); the fist does not.
    const hitSparks = isSword ? ctx.hitSparks : undefined

    const killedEnemies = this.killedEnemies
    const killedBosses = this.killedBosses
    killedEnemies.length = 0
    killedBosses.length = 0

    const allEnemies = enemies.all
    for (let index = 0; index < allEnemies.length; index++) {
      const enemy = allEnemies[index]
      if (!enemy.alive) continue
      const dx = enemy.sprite.x - originX
      const dy = enemy.sprite.y - originY
      if (!cleaveHits(dx, dy, reachSq, cosHalfArc, aimUnitX, aimUnitY, backSlash, fullCircle)) {
        continue
      }

      // One crit roll per target hit (feature 036, FR-025)
      const crit = ctx.random() < player.critRollChance
      const damage = skillHitDamage(player.atk, stats.damageMultiplier, crit, player.critDmg)
      // The sword's push roll comes after the crit roll, on every enemy hit, so the seeded draws
      // stay crit, push per enemy (Revision 1, research R18); the fists roll nothing.
      if (shape && ctx.random() < shape.pushChance) {
        enemy.applyKnockback(dx, dy, stats.knockback)
      }
      if (enemy.applyDamage(damage)) killedEnemies.push(enemy)
      onDamageDealt?.(enemy.sprite.x, enemy.sprite.y, damage, crit)
      if (hitSparks) this.playSplash(hitSparks, enemy.sprite.x, enemy.sprite.y, dx, dy, aim)
    }

    // Bosses pass the same hit test — they have larger bodies but we keep gating on their sprite
    // center to stay consistent with arrows. They are never pushed, so they draw no push roll.
    if (bosses) {
      const allBosses = bosses.allBosses
      for (let index = 0; index < allBosses.length; index++) {
        const boss = allBosses[index] as Boss
        if (!boss.alive) continue
        const dx = boss.sprite.x - originX
        const dy = boss.sprite.y - originY
        if (!cleaveHits(dx, dy, reachSq, cosHalfArc, aimUnitX, aimUnitY, backSlash, fullCircle)) {
          continue
        }
        const crit = ctx.random() < player.critRollChance
        const damage = skillHitDamage(player.atk, stats.damageMultiplier, crit, player.critDmg)
        if (boss.applyDamage(damage)) killedBosses.push(boss)
        onDamageDealt?.(boss.sprite.x, boss.sprite.y, damage, crit)
        if (hitSparks) this.playSplash(hitSparks, boss.sprite.x, boss.sprite.y, dx, dy, aim)
      }
    }

    if (shape) {
      this.playSlashes(ctx, aim, reach, arcDeg, backSlash, fullCircle, shape.look)
    } else {
      this.playSweepVfx(scene, originX, originY, baseAngle, reach, halfArcRad)
    }
    player.playAttack(aim.y)

    // Process kills after the iteration so we don't mutate pools mid-loop.
    for (let index = 0; index < killedEnemies.length; index++) onEnemyKilled(killedEnemies[index])
    for (let index = 0; index < killedBosses.length; index++) onBossKilled(killedBosses[index])
    return true
  }

  /**
   * One blood splash at a hit target, spraying away from the hero, or along the aim when the
   * target stands on the hero (no bearing).
   */
  private playSplash(
    hitSparks: HitSplashEffects,
    x: number,
    y: number,
    dx: number,
    dy: number,
    aim: { readonly x: number; readonly y: number }
  ): void {
    const distSq = dx * dx + dy * dy
    if (distSq < 1) {
      hitSparks.play(x, y, aim.x, aim.y)
      return
    }
    const invLen = 1 / Math.sqrt(distSq)
    hitSparks.play(x, y, dx * invLen, dy * invLen)
  }

  /**
   * The sword's fire slashes for one swing: the front slash; a back slash (aim negated, facing
   * flipped) with `backSlash`; on a full circle, Trinity Slash's slashes at the aim and evenly
   * turned around the hero, all with the hero's facing. Every slash is fitted to the swing's reach
   * and drawn with the row's look.
   */
  private playSlashes(
    ctx: AttackContext,
    aim: { readonly x: number; readonly y: number },
    reach: number,
    arcDeg: number,
    backSlash: boolean,
    fullCircle: boolean,
    look: SlashLook
  ): void {
    const slashes = ctx.slashes
    if (!slashes) return
    const player = ctx.player
    const anchor = player.container
    const facing = player.getFacing()

    if (fullCircle) {
      let slashAimX = aim.x
      let slashAimY = aim.y
      for (let slashIndex = 0; slashIndex < TRINITY_SLASHES; slashIndex++) {
        slashes.play(anchor, slashAimX, slashAimY, facing, reach, TRINITY_SLASH_ARC_DEG, look)
        // Turn the aim one step for the next slash
        const turnedX = slashAimX * TRINITY_STEP_COS - slashAimY * TRINITY_STEP_SIN
        slashAimY = slashAimX * TRINITY_STEP_SIN + slashAimY * TRINITY_STEP_COS
        slashAimX = turnedX
      }
      return
    }

    slashes.play(anchor, aim.x, aim.y, facing, reach, arcDeg, look)
    if (backSlash) {
      const backFacing: Facing = facing === 1 ? -1 : 1
      slashes.play(anchor, -aim.x, -aim.y, backFacing, reach, arcDeg, look)
    }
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
