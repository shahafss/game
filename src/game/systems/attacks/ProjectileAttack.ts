import type * as Phaser from "phaser"
import type { AttackContext, AttackStrategy } from "@/game/systems/attacks/AttackStrategy"
import type { ProjectileFireOptions } from "@/game/entities/Projectile"
import type { WeaponType } from "@/types/item"
import type { LockableTarget } from "@/game/util/math"
import { BOW_KICK_TIMING } from "@/data/heroArt.config"
import { BOW_SHAPES, HERO_ARROW_OFFSET_PX, MAX_BOW_ARROWS } from "@/data/basicAttackCards.config"
import {
  lockedTargetIndex,
  nearestTargetsInto,
  writeArrowLane,
} from "@/data/basicAttackTargeting.rules"
import type { ArrowLane } from "@/data/basicAttackTargeting.rules"

const PROJECTILE_SPEED = 540
const PROJECTILE_RANGE_MS = 1400

/** A bow start point closer than this to the target point is not used (the aim would be unstable). */
const MIN_START_TO_TARGET_PX = 1

/** Shared empty boss list, so a waiting bow allocates nothing when the run has no bosses. */
const NO_BOSSES: readonly LockableTarget[] = []

/** Places for the bow shots waiting for their release (an attack every frame at 120 fps needs 10). */
const PENDING_SLOTS = 16

/** The timers' argument list: shared, so a timer reset passes an existing list (the clock itself may still allocate a little). */
const NO_TIMER_ARGS: unknown[] = []

/**
 * One bow shot between its attack and its release. Everything that decides the shot is stored here
 * at the attack; the record, its target storage, its timer and the timer's callback are made once
 * and reused.
 */
interface PendingShot {
  /** True from the attack until the release ran or was cancelled. */
  queued: boolean
  ctx: AttackContext | null
  /** The positions of the shot's targets at the attack, nearest first (MAX_BOW_ARROWS places). */
  readonly targetXs: Float64Array
  readonly targetYs: Float64Array
  /**
   * The shot's targets themselves, nearest first (MAX_BOW_ARROWS places, a fixed array made with
   * the shot), and each one's spawnCount at the attack (feature 040 Revision 3, research R23): the
   * arrows of a multi-arrow shot are locked on them. Cleared at the release and the cancel.
   */
  readonly targets: (LockableTarget | null)[]
  readonly targetSpawnCounts: Float64Array
  /** How many of the target places hold a target (1..arrows). */
  targetCount: number
  /** The damage before the crit roll (atk × multiplier, unrounded); each arrow hit rolls (036). */
  damage: number
  /** Arrows of the volley (Multishot row, feature 040). */
  arrows: number
  /** Extra enemies each arrow pierces (Multishot row). */
  piercing: number
  /** True for Hunter's Volley: the arrows have the volley look and get the volley trails. */
  volley: boolean
  /** Made on the shot's first use, then reset and re-added to the clock for every later shot. */
  timer: Phaser.Time.TimerEvent | null
  /** Handed to the clock (and to `timer.reset`) unchanged; its callback is bound once. */
  readonly timerConfig: { delay: number; callback: () => void; args: unknown[] }
}

/**
 * BOW archetype — fires a volley of arrows from the shared {@link ProjectilePool}.
 *
 * Feature 040 (spec FR-013 to FR-015, research R9): the Multishot card's level picks a row of
 * `BOW_SHAPES` at the attack. The shot takes the `arrows` nearest targets in range (enemies and
 * bosses together, nearest first); arrow i is aimed at target i. Every arrow deals the full damage
 * and pierces the row's `piercing` enemies. The arrows are separate projectiles, so several may hit
 * the same close target (user's choice).
 *
 * Feature 040 Revision 2 (spec FR-015b, research R21): the arrows of a multi-arrow shot leave side
 * by side in lanes 24 px apart across arrow 0's direction (lanes 0, +1, -1, +2, -2), through the
 * pure `writeArrowLane`. Arrow i with a target is aimed from its lane point at it; arrows left over
 * when there are fewer targets turn 16° per lane toward their own lane's side (+16°, -16°, +32° ...;
 * was +14°, -14°, +28° ... counted from the first of them), so none crosses the volley. Arrow 0
 * and a 1-arrow shot are unchanged.
 *
 * Feature 040 Revision 3 (spec FR-015c, FR-015d, research R23): every arrow of a shot with 2 or more
 * arrows is fired locked on one of the shot's targets, `lockedTargetIndex` (its own target, else the
 * targets in turn, nearest first; one target: every arrow). The launch above is unchanged; the
 * projectile then curves onto its target. A target that died or was spawned again between the
 * attack and the release gives its arrows no lock (they fly straight). A 1-arrow shot passes none.
 *
 * Feature 040 Revision 1 (spec FR-015a, research R17): a Hunter's Volley arrow is fired with the
 * volley look (gold, bigger, the plain hit size) and handed to the context's volley trails right
 * after its fire, so its glow and trail start where it leaves the bow.
 *
 * The arrows leave BOW_KICK_TIMING.releaseMs after the attack starts (feature 017). That release
 * waits on the scene clock, so the strategy keeps its shots in a fixed set of places (records with
 * their own target storage and timer, made once: no allocation per attack) and
 * {@link cancelPending} removes the timers when combat ends (victory, death).
 */
export class ProjectileAttack implements AttackStrategy {
  readonly weaponType: WeaponType = "bow"

  private readonly shots: PendingShot[]

  /** The attack's targets, nearest first, written by nearestTargetsInto (feature 040). */
  private readonly volleyTargets: LockableTarget[] = []

  /** Scratch point for the bow's arrow start, written at every release (feature 019: no allocation). */
  private readonly arrowStart = { x: 0, y: 0 }

  /** The lane of arrows 1+, written by writeArrowLane per arrow (feature 040 Revision 2: no allocation). */
  private readonly arrowLane: ArrowLane = { x: 0, y: 0, angle: 0 }

  /**
   * The fire options of every arrow, refilled per arrow (feature 040: no allocation per arrow).
   * `Projectile.fire` copies the fields it needs, so the object is never kept by a projectile.
   */
  private readonly fireOptions: ProjectileFireOptions = {
    x: 0,
    y: 0,
    dirX: 1,
    dirY: 0,
    speed: PROJECTILE_SPEED,
    damage: 0,
    rangeMs: PROJECTILE_RANGE_MS,
    look: "arrow",
    piercesRemaining: 0,
    arrowLook: undefined,
    lockTarget: null,
    lockSpawnCount: 0,
  }

  constructor() {
    this.shots = Array.from({ length: PENDING_SLOTS }, () => this.createShot())
  }

  execute(ctx: AttackContext): boolean {
    const { player, enemies, bosses, stats } = ctx
    const origin = player.container
    const rangeSq = stats.range * stats.range
    const shape = BOW_SHAPES[ctx.cardLevel() - 1]

    // Feature 043 (FR-019, research R7): only targets inside the camera's visible view, read once
    // per attack. The volley lock-ons reuse these targets at the release, unchanged.
    const targets = this.volleyTargets
    const targetCount = nearestTargetsInto(
      targets,
      origin.x,
      origin.y,
      enemies.all,
      bosses?.allBosses ?? NO_BOSSES,
      rangeSq,
      Math.min(shape.arrows, MAX_BOW_ARROWS),
      ctx.scene.cameras.main.worldView
    )
    if (targetCount === 0) return false

    // No crit roll here (feature 036, FR-025): each arrow hit rolls its own crit in RunScene, on the
    // same combat stream, so the shot carries the damage before the crit, unrounded.
    const damage = player.atk * stats.damageMultiplier

    // The bow's kick starts now and reaches its forward peak after BOW_KICK_TIMING.releaseMs: the
    // arrows leave then, so the animation and the shot are in sync (research R19.11). Everything
    // that decides the shot (targets, damage, arrows, pierce, look) is fixed at the attack; only
    // the moment the arrows appear moves, so fire rate, damage and arrow speed do not change.
    player.playAttack()

    // With every place taken the shot still fires (guarded by `isDisabled`), it just cannot be
    // removed early. This path allocates, but it needs more than PENDING_SLOTS shots in 80 ms.
    const freeShot = this.findFreeShot()
    const shot = freeShot ?? this.createShot()
    shot.queued = true
    shot.ctx = ctx
    // The targets' positions at the attack: the arrows are aimed at them from where the hero stands
    // at the release, so a hero that moves in the delay still shoots at the targets, not parallel.
    // The targets themselves and their spawn counts too: the arrows are locked on them (Revision 3)
    for (let index = 0; index < targetCount; index++) {
      const target = targets[index]
      shot.targetXs[index] = target.sprite.x
      shot.targetYs[index] = target.sprite.y
      shot.targets[index] = target
      shot.targetSpawnCounts[index] = target.spawnCount
    }
    shot.targetCount = targetCount
    shot.damage = damage
    shot.arrows = shape.arrows
    shot.piercing = shape.piercing
    shot.volley = shape.look === "volley"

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
      this.forgetTargets(shot)
      shot.timer?.remove()
    }
  }

  /** Lets go of the shot's target objects, so a waiting place keeps no enemy (Revision 3). */
  private forgetTargets(shot: PendingShot): void {
    for (let index = 0; index < MAX_BOW_ARROWS; index++) shot.targets[index] = null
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
      targetXs: new Float64Array(MAX_BOW_ARROWS),
      targetYs: new Float64Array(MAX_BOW_ARROWS),
      targets: new Array<LockableTarget | null>(MAX_BOW_ARROWS).fill(null),
      targetSpawnCounts: new Float64Array(MAX_BOW_ARROWS),
      targetCount: 0,
      damage: 0,
      arrows: 1,
      piercing: 0,
      volley: false,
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
   * The release at the bow kick's peak: fires the shot's arrows ({@link fireArrows}) unless the
   * shot was cancelled or combat ended, then lets go of its targets (feature 040 Revision 3).
   */
  private release(shot: PendingShot): void {
    // A shot that was cancelled (or whose timer fired twice) has nothing left to fire.
    if (!shot.queued) return
    shot.queued = false
    const ctx = shot.ctx
    shot.ctx = null
    // Arrow Storm's guard: a shot still queued when combat ended must not fire (and fly forever).
    if (ctx === null || ctx.isDisabled?.()) {
      this.forgetTargets(shot)
      return
    }
    this.fireArrows(shot, ctx)
    this.forgetTargets(shot)
  }

  /**
   * The arrows leave: from the bow's arrow start point as drawn now (feature 019), each aimed at its
   * target of the attack, the side arrows turned from arrow 0's aim. Without a start point, or with
   * one on top of the first target, they leave 18 px ahead of the hero's position along their
   * direction, aimed from the hero (as before). Arrows 1+ leave from their lanes beside that start
   * (feature 040 Revision 2, `writeArrowLane`). Each arrow of a multi-arrow shot carries its lock
   * (feature 040 Revision 3, {@link writeLock}).
   */
  private fireArrows(shot: PendingShot, ctx: AttackContext): void {
    const { x: heroX, y: heroY } = ctx.player.container
    const arrowStart = this.arrowStart
    const firstTargetX = shot.targetXs[0]
    const firstTargetY = shot.targetYs[0]
    let startX = heroX
    let startY = heroY
    let atBow = false
    if (ctx.player.writeArrowStart(arrowStart)) {
      const toTargetX = firstTargetX - arrowStart.x
      const toTargetY = firstTargetY - arrowStart.y
      const distanceSq = toTargetX * toTargetX + toTargetY * toTargetY
      if (distanceSq >= MIN_START_TO_TARGET_PX * MIN_START_TO_TARGET_PX) {
        startX = arrowStart.x
        startY = arrowStart.y
        atBow = true
      }
    }

    const firstAngle = Math.atan2(firstTargetY - startY, firstTargetX - startX)
    const options = this.fireOptions
    options.damage = shot.damage
    options.piercesRemaining = shot.piercing
    // Undefined below Hunter's Volley: the arrow shows today's plain look
    options.arrowLook = shot.volley ? "volley" : undefined
    const volleyTrails = shot.volley ? ctx.volleyTrails : undefined
    const lane = this.arrowLane
    for (let arrowIndex = 0; arrowIndex < shot.arrows; arrowIndex++) {
      let angle = firstAngle
      let fireX = startX
      let fireY = startY
      if (arrowIndex === 0) {
        // Arrow 0 is unchanged: from the start point, or 18 px ahead of the hero along its aim
        if (!atBow) {
          fireX = startX + Math.cos(firstAngle) * HERO_ARROW_OFFSET_PX
          fireY = startY + Math.sin(firstAngle) * HERO_ARROW_OFFSET_PX
        }
      } else {
        // Its own target when there is one; the stored position is read only then
        writeArrowLane(
          arrowIndex,
          firstAngle,
          startX,
          startY,
          arrowIndex < shot.targetCount,
          shot.targetXs[arrowIndex],
          shot.targetYs[arrowIndex],
          atBow,
          lane
        )
        angle = lane.angle
        fireX = lane.x
        fireY = lane.y
      }

      const projectile = ctx.projectiles.acquire()
      if (!projectile) return

      options.x = fireX
      options.y = fireY
      options.dirX = Math.cos(angle)
      options.dirY = Math.sin(angle)
      this.writeLock(shot, arrowIndex, options)
      projectile.fire(options)
      // A full trail pool skips only the glow and trail; the arrow flies and hits the same
      volleyTrails?.attach(projectile)
    }
  }

  /**
   * Feature 040 Revision 3 (research R23): writes arrow `arrowIndex`'s lock into the shared fire
   * options. A 1-arrow shot, or a target that is dead or was spawned again since the attack, gives
   * none (the arrow flies straight, FR-015d).
   */
  private writeLock(shot: PendingShot, arrowIndex: number, options: ProjectileFireOptions): void {
    options.lockTarget = null
    options.lockSpawnCount = 0
    if (shot.arrows < 2) return
    const targetIndex = lockedTargetIndex(arrowIndex, shot.targetCount)
    if (targetIndex < 0) return
    const target = shot.targets[targetIndex]
    const spawnCount = shot.targetSpawnCounts[targetIndex]
    if (target === null || !target.alive || target.spawnCount !== spawnCount) return
    options.lockTarget = target
    options.lockSpawnCount = spawnCount
  }
}
