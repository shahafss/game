import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { Projectile, SkillFrameSizes } from "@/game/entities/Projectile"
import type { ArrowFrameSize } from "@/game/entities/Projectile"
import { ARROW_FRAME, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"

/**
 * Capacity-bounded projectile pool (built at `initialSize`, grown in chunks: feature 029) plus a
 * Phaser physics group of the raw sprites so RunScene can wire overlap colliders once at startup.
 *
 * Capacity tuned to cover bullet-heaven late-game cadence without ever
 * hitting saturation (~10 projectiles/sec at 60fps with 2s lifetime
 * → ~1200 peak; 1024 is a safe ceiling for the M5 vertical slice).
 */
export class ProjectilePool {
  readonly pool: ObjectPool<Projectile>
  readonly group: Phaser.Physics.Arcade.Group
  /** Feature 028: called for an active projectile that ran out, before it is released. */
  private expiredListener: ((projectile: Projectile) => void) | null = null

  constructor(scene: Phaser.Scene, capacity = 1024, initialSize?: number) {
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
    const skillFrames = new SkillFrameSizes(scene)
    this.pool = new ObjectPool<Projectile>(
      (_) => {
        const projectile = new Projectile(scene, arrowFrame, skillFrames)
        this.group.add(projectile.sprite)
        return projectile
      },
      capacity,
      "ProjectilePool",
      { initialSize }
    )
  }

  acquire(): Projectile | null {
    return this.pool.acquire()
  }

  release(projectile: Projectile): void {
    this.pool.release(projectile)
  }

  /** Sets the listener for active projectiles that expire (range end, boomerang caught). */
  setExpiredListener(listener: ((projectile: Projectile) => void) | null): void {
    this.expiredListener = listener
  }

  update(deltaMs: number): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const projectile = all[i]
      if (!projectile.alive) continue
      if (projectile.update(deltaMs)) continue
      // The listener runs before the release, while the projectile still holds its position and
      // its skill (a fireball explodes where its range ended). Basic projectiles never call it.
      if (projectile.activeSkill !== null) this.expiredListener?.(projectile)
      this.pool.release(projectile)
    }
  }

  countAlive(): number {
    return this.pool.countAlive()
  }

  releaseAll(): void {
    this.pool.releaseAll()
  }
}
