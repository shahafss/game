import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { Enemy } from "@/game/entities/Enemy"
import type { HitListener } from "@/game/entities/HitListener"
import { ARCHETYPE_MASS, HOLD_ENABLED, SEPARATION_SPACING } from "@/data/crowd.config"
import { computeSeparation, createCrowdBuffers } from "@/data/crowdSeparation.rules"
import type { CrowdBuffers } from "@/data/crowdSeparation.rules"
import { bomberStep, shamanFireStep } from "@/data/enemyBehaviour.rules"
import { resolveMove, steerAroundObstacles } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import type { ShieldArcPool } from "@/game/pools/ShieldArcPool"
import type { DevTimings } from "@/game/systems/DevTimings"

/** The abilities the pool reports: a shaman's shot and a bomber's blast (feature 016). */
export type EnemyAbility = "shot" | "blast"
export type EnemyAbilityListener = (enemy: Enemy, ability: EnemyAbility) => void

/** The part of a camera the pool reads: the visible world rectangle. */
export interface ViewSource {
  worldView: { left: number; top: number; right: number; bottom: number }
}

/**
 * A capacity-bounded pool of Green Orcs (built at `initialSize`, grown in chunks up to the
 * capacity: feature 029) that keeps their Sprites in a shared arcade physics group. The group is
 * the single collider handle that RunScene registers overlaps against — keeping physics work O(1)
 * in terms of collider setup regardless of enemy count.
 */
export class EnemyPool {
  readonly pool: ObjectPool<Enemy>
  readonly group: Phaser.Physics.Arcade.Group
  private hitListener: HitListener | null = null
  private readonly camera: ViewSource | null
  private readonly spacing: number
  // Allocated once (feature 015 T024); refilled every frame from the alive enemies.
  private readonly crowd: CrowdBuffers
  /** Called for every enemy in the attack state after its move (distance-based damage, T038). */
  private attackerListener: ((enemy: Enemy) => void) | null = null
  /** Called when a shaman fires or a bomber's flash ends (feature 016); set once by the scene. */
  private abilityListener: EnemyAbilityListener | null = null
  /** DEV only (T041): where the pool records its timings; null outside the DEV panel. */
  private devTimings: DevTimings | null = null
  /** Scratch point of `resolveObstacles` (feature 021, no allocation). */
  private readonly obstacleScratch = { x: 0, y: 0 }
  private readonly steerScratch = { x: 0, y: 0 }

  /**
   * `camera` gives the view rectangle of the separation grid; without one (or with `spacing` 0)
   * enemies get no push. `shieldArcs` is the fixed pool of shieldbearer arcs (created once with
   * the scene); without it a shieldbearer has no arc. `initialSize` is how many enemies are built
   * now (default: all of them).
   */
  constructor(
    scene: Phaser.Scene,
    capacity = 500,
    camera: ViewSource | null = null,
    spacing = SEPARATION_SPACING,
    shieldArcs: ShieldArcPool | null = null,
    initialSize?: number
  ) {
    this.camera = camera
    this.spacing = spacing
    this.crowd = createCrowdBuffers(capacity)
    this.group = scene.physics.add.group()
    this.pool = new ObjectPool<Enemy>(
      (_) => {
        const enemy = new Enemy(scene)
        enemy.setHitListener(this.hitListener)
        enemy.setShieldArcs(shieldArcs)
        this.group.add(enemy.sprite)
        return enemy
      },
      capacity,
      "EnemyPool",
      { initialSize }
    )
  }

  /**
   * Sets the hit listener of every pooled enemy, current and future. The pool is built before the
   * run's streams exist, so the scene calls this once its hit effects are ready.
   */
  setHitListener(listener: HitListener | null): void {
    this.hitListener = listener
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) all[i].setHitListener(listener)
  }

  /** Sets the one listener the pool calls for each attacking enemy every frame. */
  setAttackerListener(listener: ((enemy: Enemy) => void) | null): void {
    this.attackerListener = listener
  }

  /** Sets the one listener that hears the shaman shots and bomber blasts. */
  setAbilityListener(listener: EnemyAbilityListener | null): void {
    this.abilityListener = listener
  }

  /** DEV only (T041): the pool records its separation and loop timings here. */
  setDevTimings(timings: DevTimings | null): void {
    this.devTimings = timings
  }

  acquire(): Enemy | null {
    return this.pool.acquire()
  }

  release(enemy: Enemy): void {
    if (enemy.isDying) {
      // Enemy.die() already set alive=false, so ObjectPool.release() would bail
      // on its !alive guard without ever calling reset(). Call reset() directly
      // instead — it clears isDying, cancels the anim listener, and hides the
      // sprite so the instance is visually gone and available for re-acquire.
      enemy.reset()
      return
    }
    this.pool.release(enemy)
  }

  /**
   * Releases one enemy, alive or dying, with no callback: no XP, gold, kill or drop (the bomber
   * after its blast). An enemy that is already gone is ignored.
   */
  vanish(enemy: Enemy): void {
    if (!enemy.alive && !enemy.isDying) return
    this.release(enemy)
  }

  /**
   * Per-frame housekeeping — target tracking + hit-flash decay. Walking
   * the whole backing array is cheaper than maintaining a separate
   * "alive" linked list at this scale.
   */
  update(deltaMs: number, targetX: number, targetY: number): void {
    const all = this.pool.all
    const crowd = this.crowd
    const camera = this.camera
    const separate = this.spacing > 0 && camera !== null
    // Folded away in a production build: no clock reads and no counting outside DEV.
    const timings = import.meta.env.DEV ? this.devTimings : null
    const loopStartMs = timings !== null ? performance.now() : 0
    if (separate) {
      let count = 0
      for (let i = 0; i < all.length; i++) {
        const enemy = all[i]
        if (!enemy.alive) continue
        crowd.x[count] = enemy.sprite.x
        crowd.y[count] = enemy.sprite.y
        crowd.radius[count] = enemy.crowdRadius
        crowd.mass[count] = ARCHETYPE_MASS[enemy.archetypeId]
        crowd.speed[count] = enemy.moveSpeed
        // Last frame's flag: a holder keeps holding a little longer (no flicker).
        if (HOLD_ENABLED) {
          crowd.hold[count] = enemy.isHolding ? 1 : 0
          crowd.holdAllowed[count] = enemy.canHold ? 1 : 0
        }
        count++
      }
      const view = camera.worldView
      const separationStartMs = timings !== null ? performance.now() : 0
      computeSeparation(
        crowd,
        count,
        targetX,
        targetY,
        view.left,
        view.top,
        view.right,
        view.bottom,
        this.spacing
      )
      if (timings !== null) timings.separation.push(performance.now() - separationStartMs)
    }
    let holding = 0
    // Same order as the fill above, so the n-th alive enemy reads the n-th push.
    let pushIndex = 0
    for (let i = 0; i < all.length; i++) {
      const enemy = all[i]
      if (!enemy.alive && !enemy.isDying) continue
      if (enemy.alive) {
        if (separate) {
          enemy.trackTarget(
            targetX,
            targetY,
            crowd.outX[pushIndex],
            crowd.outY[pushIndex],
            deltaMs / 1000,
            crowd.hold[pushIndex] === 1
          )
          pushIndex++
        } else {
          enemy.trackTarget(targetX, targetY, 0, 0, deltaMs / 1000)
        }
        if (this.attackerListener !== null && enemy.isAttacking) this.attackerListener(enemy)
        this.stepAbilities(enemy, deltaMs, targetX, targetY)
        if (timings !== null && enemy.isHolding) holding++
      }
      enemy.update(deltaMs)
    }
    if (timings !== null) {
      timings.enemyLoop.push(performance.now() - loopStartMs)
      timings.holdingEnemies = holding
    }
  }

  /** Advances the shaman fire timer and the bomber flash of one enemy and reports the ability. */
  private stepAbilities(enemy: Enemy, deltaMs: number, targetX: number, targetY: number): void {
    const behaviour = enemy.traits.behaviour
    if (behaviour !== "ranged" && behaviour !== "bomber") return
    const dx = targetX - enemy.sprite.x
    const dy = targetY - enemy.sprite.y
    const distSq = dx * dx + dy * dy
    if (behaviour === "ranged") {
      if (shamanFireStep(enemy.shamanFire, distSq, deltaMs, enemy.isFrozen) === "fire") {
        this.abilityListener?.(enemy, "shot")
      }
    } else if (bomberStep(enemy.bomber, distSq, deltaMs, enemy.isFrozen) === "blast") {
      this.abilityListener?.(enemy, "blast")
    }
  }

  /**
   * Feature 021 (FR-006, FR-013; research R4): moves every alive enemy out of the obstacles. Runs
   * once per frame after the physics step wrote the bodies back, so whatever moved an enemy (chase,
   * crowd push, knockback, charge, spawn, split copy, restore) it is outside every obstacle when
   * drawn. The move from the last resolved position is cut into short steps by `resolveMove`.
   * An enemy `resolveMove` moved (it pressed into an obstacle) gets the lost part of its step back
   * as motion along the edge (`steerAroundObstacles`, research R14), towards the side nearer the
   * hero `(heroX, heroY)` and then the side it kept (`Enemy.steerSide`); out of contact the side is
   * reset. Dying enemies are left alone. Allocates nothing.
   */
  resolveObstacles(field: ObstacleField, heroX: number, heroY: number): void {
    const all = this.pool.all
    const resolved = this.obstacleScratch
    const steered = this.steerScratch
    for (let i = 0; i < all.length; i++) {
      const enemy = all[i]
      if (!enemy.alive || enemy.isDying) continue
      const sprite = enemy.sprite
      const wantedX = sprite.x
      const wantedY = sprite.y
      if (
        resolveMove(
          field,
          enemy.resolvedX,
          enemy.resolvedY,
          wantedX,
          wantedY,
          enemy.bodyRadius,
          resolved
        )
      ) {
        // The obstacle took part of the step: give it back as motion along the edge (research R14).
        // The rule applies the step budget itself, so steering never speeds an enemy up.
        const side = steerAroundObstacles(
          field,
          enemy.resolvedX,
          enemy.resolvedY,
          resolved.x,
          resolved.y,
          wantedX,
          wantedY,
          enemy.bodyRadius,
          heroX,
          heroY,
          enemy.steerSide,
          steered
        )
        enemy.steerSide = side
        sprite.setPosition(steered.x, steered.y)
      } else {
        enemy.steerSide = 0
      }
      enemy.resolvedX = sprite.x
      enemy.resolvedY = sprite.y
    }
  }

  countAlive(): number {
    return this.pool.countAlive()
  }

  /** How many more enemies fit (feature 013: the spawner waits for room instead of dropping one). */
  freeSlots(): number {
    return this.pool.capacity - this.pool.countAlive()
  }

  /**
   * Feature 015 (research R6; FR-011): a boss phase vanishes every regular enemy, alive or dying,
   * with no callbacks: no XP, gold, kill, drop or chest.
   */
  vanishAll(): void {
    // ObjectPool.releaseAll() skips items where alive=false, which includes
    // dying enemies. Flush them first so their deathCleanup listeners and
    // visible sprites are properly cleared before scene teardown.
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      if (all[i].isDying) all[i].reset()
    }
    this.pool.releaseAll()
  }

  releaseAll(): void {
    this.vanishAll()
  }

  get all(): readonly Enemy[] {
    return this.pool.all
  }
}
