import type * as Phaser from "phaser"
import type { AttackContext, AttackStrategy } from "@/game/systems/attacks/AttackStrategy"
import type { WeaponType } from "@/types/item"
import type { Targetable } from "@/game/util/math"
import { nearestTarget } from "@/game/util/math"
import { BOW_KICK_TIMING } from "@/data/heroArt.config"

const PROJECTILE_SPEED = 540
const PROJECTILE_RANGE_MS = 1400
const SPREAD_DEG = 14

/** A bow start point closer than this to the target point is not used (the aim would be unstable). */
const MIN_START_TO_TARGET_PX = 1

/** Shared empty boss list, so a waiting bow allocates nothing when the run has no bosses. */
const NO_BOSSES: readonly Targetable[] = []

/** Places for the bow shots waiting for their release (an attack every frame at 120 fps needs 10). */
const PENDING_SLOTS = 16

/** The timers' argument list: shared, so a timer reset passes an existing list (the clock itself may still allocate a little). */
const NO_TIMER_ARGS: unknown[] = []

/**
 * One bow shot between its attack and its release. Everything that decides the shot is stored here
 * at the attack; the record, its timer and the timer's callback are made once and reused.
 */
interface PendingShot {
  /** True from the attack until the release ran or was cancelled. */
  queued: boolean
  ctx: AttackContext | null
  targetX: number
  targetY: number
  /** The damage before the crit roll (atk × multiplier, unrounded); each arrow hit rolls (036). */
  damage: number
  count: number
  piercing: number
  /** Made on the shot's first use, then reset and re-added to the clock for every later shot. */
  timer: Phaser.Time.TimerEvent | null
  /** Handed to the clock (and to `timer.reset`) unchanged; its callback is bound once. */
  readonly timerConfig: { delay: number; callback: () => void; args: unknown[] }
}

/**
 * BOW archetype — finds the nearest target within range and fires N
 * projectiles from the shared {@link ProjectilePool}.
 *
 * Honours both `count` (number of arrows) and `piercing` (per-shot pierce
 * budget passed straight into Projectile.fire). Multi-shot fans the spread
 * around the targeting axis so volleys are visually readable.
 *
 * The arrows leave BOW_KICK_TIMING.releaseMs after the attack starts (feature 017). That release
 * waits on the scene clock, so the strategy keeps its shots in a fixed set of places (records with
 * their own timer, made once: no allocation per attack) and {@link cancelPending} removes the
 * timers when combat ends (victory, death).
 */
export class ProjectileAttack implements AttackStrategy {
  readonly weaponType: WeaponType = "bow"

  private readonly shots: PendingShot[]

  /** Scratch point for the bow's arrow start, written at every release (feature 019: no allocation). */
  private readonly arrowStart = { x: 0, y: 0 }

  constructor() {
    this.shots = Array.from({ length: PENDING_SLOTS }, () => this.createShot())
  }

  execute(ctx: AttackContext): boolean {
    const { player, enemies, bosses, stats } = ctx
    const origin = player.container
    const rangeSq = stats.range * stats.range

    const target = nearestTarget<Targetable>(
      origin,
      enemies.all,
      bosses?.allBosses ?? NO_BOSSES,
      rangeSq
    )
    if (!target) return false

    // No crit roll here (feature 036, FR-025): each arrow hit rolls its own crit in RunScene, on the
    // same combat stream, so the shot carries the damage before the crit, unrounded.
    const damage = player.atk * stats.damageMultiplier

    // The bow's kick starts now and reaches its forward peak after BOW_KICK_TIMING.releaseMs: the
    // arrows leave then, so the animation and the shot are in sync (research R19.11). Everything
    // that decides the shot (target, damage, count, pierce) is fixed at the attack; only the
    // moment the arrows appear moves, so fire rate, damage and arrow speed do not change.
    player.playAttack()

    // With every place taken the shot still fires (guarded by `isDisabled`), it just cannot be
    // removed early. This path allocates, but it needs more than PENDING_SLOTS shots in 80 ms.
    const freeShot = this.findFreeShot()
    const shot = freeShot ?? this.createShot()
    shot.queued = true
    shot.ctx = ctx
    // The target's position at the attack: the arrows are aimed at it from where the hero stands at
    // the release, so a hero that moves in the delay still shoots at the target, not parallel to it.
    shot.targetX = target.sprite.x
    shot.targetY = target.sprite.y
    shot.damage = damage
    shot.count = Math.max(1, stats.count)
    shot.piercing = stats.piercing

    if (!freeShot) {
      ctx.scene.time.delayedCall(shot.timerConfig.delay, shot.timerConfig.callback)
    } else if (shot.timer) {
      shot.timer.reset(shot.timerConfig)
      ctx.scene.time.addEvent(shot.timer)
    } else {
      shot.timer = ctx.scene.time.addEvent(shot.timerConfig)
    }
    return true
  }

  /** Removes every bow shot that is still waiting for its release. */
  cancelPending(): void {
    for (let slot = 0; slot < this.shots.length; slot++) {
      const shot = this.shots[slot]
      if (!shot.queued) continue
      shot.queued = false
      shot.ctx = null
      shot.timer?.remove()
    }
  }

  private findFreeShot(): PendingShot | null {
    for (let slot = 0; slot < this.shots.length; slot++) {
      if (!this.shots[slot].queued) return this.shots[slot]
    }
    return null
  }

  private createShot(): PendingShot {
    const shot: PendingShot = {
      queued: false,
      ctx: null,
      targetX: 0,
      targetY: 0,
      damage: 0,
      count: 1,
      piercing: 0,
      timer: null,
      timerConfig: {
        delay: BOW_KICK_TIMING.releaseMs,
        callback: () => this.release(shot),
        args: NO_TIMER_ARGS,
      },
    }
    return shot
  }

  /**
   * The arrows leave: from the bow's arrow start point as drawn now (feature 019), aimed at the
   * target of the attack. Without a start point, or with one on top of the target, they leave 18 px
   * ahead of the hero's position, aimed from the hero (as before).
   */
  private release(shot: PendingShot): void {
    // A shot that was cancelled (or whose timer fired twice) has nothing left to fire.
    if (!shot.queued) return
    shot.queued = false
    const ctx = shot.ctx
    shot.ctx = null
    // Arrow Storm's guard: a shot still queued when combat ended must not fire (and fly forever).
    if (ctx === null || ctx.isDisabled?.()) return

    const { x: heroX, y: heroY } = ctx.player.container
    const arrowStart = this.arrowStart
    let startX = heroX
    let startY = heroY
    let atBow = false
    if (ctx.player.writeArrowStart(arrowStart)) {
      const toTargetX = shot.targetX - arrowStart.x
      const toTargetY = shot.targetY - arrowStart.y
      const distanceSq = toTargetX * toTargetX + toTargetY * toTargetY
      if (distanceSq >= MIN_START_TO_TARGET_PX * MIN_START_TO_TARGET_PX) {
        startX = arrowStart.x
        startY = arrowStart.y
        atBow = true
      }
    }

    const baseAngle = Math.atan2(shot.targetY - startY, shot.targetX - startX)
    const spreadRad = (SPREAD_DEG * Math.PI) / 180
    for (let i = 0; i < shot.count; i++) {
      let angle: number
      if (shot.count === 1) {
        angle = baseAngle
      } else {
        const step = spreadRad / (shot.count - 1)
        angle = baseAngle - spreadRad / 2 + step * i
      }

      const dirX = Math.cos(angle)
      const dirY = Math.sin(angle)

      const proj = ctx.projectiles.acquire()
      if (!proj) return

      proj.fire({
        x: atBow ? startX : startX + dirX * 18,
        y: atBow ? startY : startY + dirY * 18,
        dirX,
        dirY,
        speed: PROJECTILE_SPEED,
        damage: shot.damage,
        rangeMs: PROJECTILE_RANGE_MS,
        look: "arrow",
        piercesRemaining: shot.piercing,
      })
    }
  }
}
