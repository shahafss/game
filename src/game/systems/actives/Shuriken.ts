import type * as Phaser from "phaser"
import type { ActiveSkill, ActiveSkillContext } from "@/game/systems/ActiveSkillSystem"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Projectile, ProjectileFireOptions } from "@/game/entities/Projectile"
import {
  BOUNCE_RANGE_MS,
  SHURIKEN_LEVELS,
  SHURIKEN_SPIN_RAD_PER_S,
  SHURIKEN_TAG_SPLIT,
  SHURIKEN_TAG_THROW,
  SHURIKEN_THROW_RANGE_MS,
  STORM_STAR_SPLIT,
} from "@/data/activeSkills.config"
import type { ShurikenLevel } from "@/data/activeSkills.config"
import { nearestUnhitTarget } from "@/game/util/math"
import {
  ActiveCooldown,
  dealProjectileDamage,
  findAimTarget,
  fireVolley,
} from "@/game/systems/actives/activeHelpers"

const FULL_CIRCLE_DEG = 360
const MAX_LEVEL = SHURIKEN_LEVELS.length
const MIN_TURN_DISTANCE = 1e-6
/** Splits waiting for the next update; a full queue skips the split (fixed, never grows). */
const SPLIT_QUEUE_SIZE = 16

/**
 * Shuriken -> Storm Star (feature 028, research R5 and R7): "ricochet" projectiles. A hit with
 * bounces left turns the shuriken to the nearest alive target within the level's bounce range that
 * it has not hit yet (`nearestUnhitTarget`) and gives it a fresh range budget; with none, or no
 * bounces left, the last hit releases it. Storm Star (level 5): that last hit also fires
 * STORM_STAR_SPLIT.count small shurikens in an even ring, each with one bounce (a full projectile
 * pool skips the split). A split never splits again (`skillTag`).
 *
 * A split is only queued (point and last-hit sprite, in fixed buffers) while the hit resolves,
 * and fired at the start of the next `update`: inside the physics overlap callback the pooled
 * sprite's body still holds its previous life's position and could register a stale hit.
 */
export class Shuriken implements ActiveSkill {
  readonly id = "shuriken"
  private readonly context: ActiveSkillContext
  private readonly cooldown = new ActiveCooldown()
  private config: ShurikenLevel = SHURIKEN_LEVELS[0]
  private level = 1
  private readonly splitXs = new Float64Array(SPLIT_QUEUE_SIZE)
  private readonly splitYs = new Float64Array(SPLIT_QUEUE_SIZE)
  private readonly splitExcluded: (Phaser.Physics.Arcade.Sprite | null)[] = new Array<null>(
    SPLIT_QUEUE_SIZE
  ).fill(null)
  private queuedSplits = 0
  private readonly fireOptions: ProjectileFireOptions = {
    x: 0,
    y: 0,
    dirX: 0,
    dirY: 0,
    speed: 0,
    damage: 0,
    rangeMs: SHURIKEN_THROW_RANGE_MS,
    look: "shuriken",
    mode: "ricochet",
    activeSkill: this,
    damageMultiplier: 0,
    bounces: 0,
    sizePx: 0,
    spinRadPerS: SHURIKEN_SPIN_RAD_PER_S,
    skillTag: SHURIKEN_TAG_THROW,
  }
  /** The split shurikens of Storm Star; the speed is the level-5 speed. */
  private readonly splitOptions: ProjectileFireOptions = {
    x: 0,
    y: 0,
    dirX: 0,
    dirY: 0,
    speed: SHURIKEN_LEVELS[MAX_LEVEL - 1].speed,
    damage: 0,
    rangeMs: STORM_STAR_SPLIT.rangeMs,
    look: "shurikenMega",
    mode: "ricochet",
    activeSkill: this,
    damageMultiplier: STORM_STAR_SPLIT.multiplier,
    bounces: STORM_STAR_SPLIT.bounces,
    sizePx: STORM_STAR_SPLIT.sizePx,
    spinRadPerS: SHURIKEN_SPIN_RAD_PER_S,
    skillTag: SHURIKEN_TAG_SPLIT,
  }

  constructor(context: ActiveSkillContext) {
    this.context = context
  }

  setLevel(level: number): void {
    this.level = Math.min(MAX_LEVEL, Math.max(1, level))
    const config = SHURIKEN_LEVELS[this.level - 1]
    this.config = config
    const options = this.fireOptions
    options.speed = config.speed
    options.damageMultiplier = config.multiplier
    options.bounces = config.bounces
    options.sizePx = config.sizePx
    // Revision 2: level 5 throws the red star (its splits always do); levels 1-4 the steel one
    options.look = this.level >= MAX_LEVEL ? "shurikenMega" : "shuriken"
  }

  update(deltaMs: number, cooldownFactor: number): void {
    this.fireQueuedSplits()
    const periodMs = this.config.cooldownMs * cooldownFactor
    if (!this.cooldown.advance(deltaMs, periodMs)) return
    const target = findAimTarget(this.context)
    if (!target) {
      this.cooldown.keepReady(periodMs)
      return
    }
    const origin = this.context.player.container
    const baseAngle = Math.atan2(target.sprite.y - origin.y, target.sprite.x - origin.x)
    fireVolley(
      this.context,
      this.fireOptions,
      origin.x,
      origin.y,
      baseAngle,
      this.config.count,
      this.config.spreadDeg
    )
    this.cooldown.spend(periodMs)
  }

  /**
   * Damages the target, then turns to the next unhit target (false: keep flying) or ends the throw
   * (true). The scene has already added the target to `hitSprites`. A shield block just ends it.
   */
  resolveHit(
    projectile: Projectile,
    target: Enemy | Boss,
    isBoss: boolean,
    blocked: boolean
  ): boolean {
    if (blocked) return true
    dealProjectileDamage(this.context, projectile.damageMultiplier, target, isBoss)
    if (projectile.bouncesLeft > 0 && this.turnToNextTarget(projectile)) return false
    if (this.level >= MAX_LEVEL && projectile.skillTag === SHURIKEN_TAG_THROW) {
      this.queueSplit(projectile, target)
    }
    return true
  }

  /** The play time gathered toward the next cast (saved by a run save, feature 038). */
  get cooldownProgressMs(): number {
    return this.cooldown.progressMs
  }

  restoreCooldownProgress(progressMs: number): void {
    this.cooldown.restore(progressMs)
  }

  clear(): void {
    this.cooldown.reset()
    this.queuedSplits = 0
    this.splitExcluded.fill(null)
  }

  /**
   * Redirects the projectile to the nearest unhit target in range and inside the camera's visible
   * view (feature 043, FR-019: a bounce is a new choice). False when there is none.
   */
  private turnToNextTarget(projectile: Projectile): boolean {
    const rangePx = this.config.bounceRangePx
    const sprite = projectile.sprite
    const next = nearestUnhitTarget<Enemy | Boss>(
      sprite,
      this.context.enemies.all,
      this.context.bosses.allBosses,
      rangePx * rangePx,
      projectile.hitSprites,
      this.context.scene.cameras.main.worldView
    )
    if (next === null) return false
    const dx = next.sprite.x - sprite.x
    const dy = next.sprite.y - sprite.y
    const distance = Math.max(MIN_TURN_DISTANCE, Math.sqrt(dx * dx + dy * dy))
    projectile.bouncesLeft -= 1
    projectile.redirect(dx / distance, dy / distance, this.config.speed, BOUNCE_RANGE_MS)
    return true
  }

  /** Remembers where a split ring starts; a full queue skips it. */
  private queueSplit(projectile: Projectile, lastTarget: Enemy | Boss): void {
    if (this.queuedSplits >= SPLIT_QUEUE_SIZE) return
    const index = this.queuedSplits
    this.splitXs[index] = projectile.sprite.x
    this.splitYs[index] = projectile.sprite.y
    this.splitExcluded[index] = lastTarget.sprite
    this.queuedSplits += 1
  }

  private fireQueuedSplits(): void {
    const queued = this.queuedSplits
    if (queued === 0) return
    this.queuedSplits = 0
    for (let index = 0; index < queued; index++) {
      fireVolley(
        this.context,
        this.splitOptions,
        this.splitXs[index],
        this.splitYs[index],
        0,
        STORM_STAR_SPLIT.count,
        FULL_CIRCLE_DEG,
        this.splitExcluded[index]
      )
      this.splitExcluded[index] = null
    }
  }
}
