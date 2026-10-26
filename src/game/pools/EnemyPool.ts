import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { Enemy } from "@/game/entities/Enemy"
import type { HitListener } from "@/game/entities/HitListener"

/**
 * Warms a capacity-bounded pool of Green Orcs and keeps their Sprites in
 * a shared arcade physics group. The group is the single collider handle
 * that RunScene registers overlaps against — keeping physics work O(1)
 * in terms of collider setup regardless of enemy count.
 */
export class EnemyPool {
  readonly pool: ObjectPool<Enemy>
  readonly group: Phaser.Physics.Arcade.Group
  private hitListener: HitListener | null = null

  constructor(scene: Phaser.Scene, capacity = 500) {
    this.group = scene.physics.add.group()
    this.pool = new ObjectPool<Enemy>((_) => {
      const enemy = new Enemy(scene)
      enemy.setHitListener(this.hitListener)
      this.group.add(enemy.sprite)
      return enemy
    }, capacity)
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
   * Per-frame housekeeping — target tracking + hit-flash decay. Walking
   * the whole backing array is cheaper than maintaining a separate
   * "alive" linked list at this scale.
   */
  update(deltaMs: number, targetX: number, targetY: number): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const enemy = all[i]
      if (!enemy.alive && !enemy.isDying) continue
      if (enemy.alive) enemy.trackTarget(targetX, targetY)
      enemy.update(deltaMs)
    }
  }

  countAlive(): number {
    return this.pool.countAlive()
  }

  /** How many more enemies fit (feature 013: the spawner waits for room instead of dropping one). */
  freeSlots(): number {
    return this.pool.all.length - this.pool.countAlive()
  }

  releaseAll(): void {
    // ObjectPool.releaseAll() skips items where alive=false, which includes
    // dying enemies. Flush them first so their deathCleanup listeners and
    // visible sprites are properly cleared before scene teardown.
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      if (all[i].isDying) all[i].reset()
    }
    this.pool.releaseAll()
  }

  get all(): readonly Enemy[] {
    return this.pool.all
  }
}
