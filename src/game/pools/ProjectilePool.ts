import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { Projectile } from "@/game/entities/Projectile"
import type { ArrowFrameSize } from "@/game/entities/Projectile"
import { ARROW_FRAME, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"

/**
 * Pre-allocated projectile pool plus a Phaser physics group of the raw
 * sprites so RunScene can wire overlap colliders once at startup.
 *
 * Capacity tuned to cover bullet-heaven late-game cadence without ever
 * hitting saturation (~10 projectiles/sec at 60fps with 2s lifetime
 * → ~1200 peak; 1024 is a safe ceiling for the M5 vertical slice).
 */
export class ProjectilePool {
  readonly pool: ObjectPool<Projectile>
  readonly group: Phaser.Physics.Arcade.Group

  constructor(scene: Phaser.Scene, capacity = 1024) {
    this.group = scene.physics.add.group()
    // The arrow's frame sizes, read once and shared by every projectile (feature 019). The opaque
    // size is the trimmed frame (`cut*`); Phaser sets cutWidth/cutHeight on every frame, equal to
    // the real size when untrimmed.
    const arrowAtlasFrame = scene.textures.getFrame(EFFECTS_ATLAS_KEY, ARROW_FRAME)
    const arrowFrame: ArrowFrameSize = {
      sourceWidth: arrowAtlasFrame.realWidth,
      sourceHeight: arrowAtlasFrame.realHeight,
      opaqueWidth: arrowAtlasFrame.cutWidth,
      opaqueHeight: arrowAtlasFrame.cutHeight,
    }
    this.pool = new ObjectPool<Projectile>(
      (_) => {
        const projectile = new Projectile(scene, arrowFrame)
        this.group.add(projectile.sprite)
        return projectile
      },
      capacity,
      "ProjectilePool"
    )
  }

  acquire(): Projectile | null {
    return this.pool.acquire()
  }

  release(projectile: Projectile): void {
    this.pool.release(projectile)
  }

  update(deltaMs: number): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const p = all[i]
      if (!p.alive) continue
      if (!p.update(deltaMs)) this.pool.release(p)
    }
  }

  countAlive(): number {
    return this.pool.countAlive()
  }

  releaseAll(): void {
    this.pool.releaseAll()
  }
}
