import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { Rng } from "@/data/rng"
import { isInsideEllipse, skillHitDamage } from "@/data/specialSkills.rules"

/** What a skill reports to the scene (feature 027, contracts/special-skills.md). */
export interface SkillCallbacks {
  onEnemyKilled: (enemy: Enemy) => void
  onBossKilled: (boss: Boss) => void
  onDamageDealt: (x: number, y: number, amount: number, isCrit: boolean) => void
}

/** The boss list the skills read (the scene's BossDirector). */
export interface SkillBosses {
  readonly allBosses: readonly Boss[]
}

/** One area hit. A skill keeps one of these as a member and refills it per cast (no allocation). */
export interface AreaHit {
  centreX: number
  centreY: number
  radius: number
  multiplier: number
  /**
   * Optional squash of the hit area: its y radius is `radius * yScale` (a flat ellipse, the Toxic
   * Pool puddle). Default 1 = the circle every other area hit uses.
   */
  yScale?: number
  /** Push speed, px/s; 0 = none. Applies to regular enemies only (FR-004). */
  knockback: number
  /**
   * Optional member sets for a hit that may touch each target only once (the thrown bow, FR-021a).
   * A target in its set is skipped; every target hit is added. The caller clears them.
   */
  hitEnemies?: Set<Enemy>
  hitBosses?: Set<Boss>
}

/**
 * The area hit of Titan's Cleave, Void Blink and the Arrow Storm's thrown bow (feature 027, research R8). Enemies first, then
 * bosses. Every alive target whose sprite centre is inside the radius takes the skill damage with
 * its own crit roll and shows one damage number. Kills are handed over after both loops, as the
 * basic attacks do. Shields do not block it.
 */
export class SkillHits {
  private readonly player: Player
  private readonly enemies: EnemyPool
  private readonly bosses: SkillBosses
  private readonly callbacks: SkillCallbacks
  private readonly random: Rng
  private readonly killedEnemies: Enemy[] = []
  private readonly killedBosses: Boss[] = []

  constructor(
    player: Player,
    enemies: EnemyPool,
    bosses: SkillBosses,
    callbacks: SkillCallbacks,
    random: Rng
  ) {
    this.player = player
    this.enemies = enemies
    this.bosses = bosses
    this.callbacks = callbacks
    this.random = random
  }

  hitArea(hit: AreaHit): void {
    const { centreX, centreY, radius, multiplier, knockback, hitEnemies, hitBosses } = hit
    const yScale = hit.yScale ?? 1
    const player = this.player

    const allEnemies = this.enemies.all
    for (let i = 0; i < allEnemies.length; i++) {
      const enemy = allEnemies[i]
      if (!enemy.alive) continue
      if (hitEnemies?.has(enemy)) continue
      const dx = enemy.sprite.x - centreX
      const dy = enemy.sprite.y - centreY
      if (!isInsideEllipse(dx, dy, radius, yScale)) continue
      hitEnemies?.add(enemy)

      const isCrit = this.random() < player.critRollChance
      const damage = skillHitDamage(player.atk, multiplier, isCrit, player.critDmg)
      if (knockback > 0) {
        const length = Math.sqrt(dx * dx + dy * dy) || 1
        const body = enemy.sprite.body as Phaser.Physics.Arcade.Body
        body.setVelocity((dx / length) * knockback, (dy / length) * knockback)
      }
      if (enemy.applyDamage(damage)) this.killedEnemies.push(enemy)
      this.callbacks.onDamageDealt(enemy.sprite.x, enemy.sprite.y, damage, isCrit)
    }

    const allBosses = this.bosses.allBosses
    for (let i = 0; i < allBosses.length; i++) {
      const boss = allBosses[i]
      if (!boss.alive) continue
      if (hitBosses?.has(boss)) continue
      if (!isInsideEllipse(boss.sprite.x - centreX, boss.sprite.y - centreY, radius, yScale))
        continue
      hitBosses?.add(boss)

      const isCrit = this.random() < player.critRollChance
      const damage = skillHitDamage(player.atk, multiplier, isCrit, player.critDmg)
      if (boss.applyDamage(damage)) this.killedBosses.push(boss)
      this.callbacks.onDamageDealt(boss.sprite.x, boss.sprite.y, damage, isCrit)
    }

    // Kills after both loops so the pools are not changed mid-iteration. Each list is emptied
    // right after its callbacks, so the next cast always starts from empty.
    for (let i = 0; i < this.killedEnemies.length; i++)
      this.callbacks.onEnemyKilled(this.killedEnemies[i])
    this.killedEnemies.length = 0
    for (let i = 0; i < this.killedBosses.length; i++)
      this.callbacks.onBossKilled(this.killedBosses[i])
    this.killedBosses.length = 0
  }
}
