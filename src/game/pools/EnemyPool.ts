import * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { Enemy } from "@/game/entities/Enemy"

/**
 * Warms a capacity-bounded pool of Green Orcs and keeps their Sprites in
 * a shared arcade physics group. The group is the single collider handle
 * that RunScene registers overlaps against — keeping physics work O(1)
 * in terms of collider setup regardless of enemy count.
 */
export class EnemyPool {
  readonly pool: ObjectPool<Enemy>
  readonly group: Phaser.Physics.Arcade.Group

  constructor(scene: Phaser.Scene, capacity = 500) {
    this.group = scene.physics.add.group()
    this.pool = new ObjectPool<Enemy>(
      (_) => {
        const enemy = new Enemy(scene)
        this.group.add(enemy.sprite)
        return enemy
      },
      capacity,
      "EnemyPool",
    )
  }

  acquire(): Enemy | null {
    return this.pool.acquire()
  }

  release(enemy: Enemy): void {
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
      const e = all[i]
      if (!e.alive) continue
      e.trackTarget(targetX, targetY)
      e.update(deltaMs)
    }
  }

  countAlive(): number {
    return this.pool.countAlive()
  }

  releaseAll(): void {
    this.pool.releaseAll()
  }

  get all(): readonly Enemy[] {
    return this.pool.all
  }
}
