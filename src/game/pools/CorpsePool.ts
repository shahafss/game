import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import type { Poolable } from "@/game/pools/ObjectPool"
import { HIT_FLASH_TINT, ORC_TEXTURES } from "@/game/entities/Enemy"
import type { Enemy } from "@/game/entities/Enemy"
import { CORPSE_CAP, CORPSE_DEPTH, CORPSE_POOL_INITIAL } from "@/data/crowd.config"

// Feature 034 (research R2, R3; contract C5): a killed enemy frees its slot at once, and its 1,000 ms
// death clip plays on a view-only corpse from this pool, so a new spawn can never take over, move or
// cut short a playing death. A corpse is a plain sprite: no physics body, never hit, targeted or
// pushed. It plays on the same animation clock as the enemies (no scaling of its own), so a pause
// or the hero's death phase stops it as it stops them.

/** A plain sprite playing one killed enemy's death clip at the death position. */
class Corpse implements Poolable {
  readonly sprite: Phaser.GameObjects.Sprite
  alive = false
  /** Given at start, increasing; the live corpse with the lowest serial is the oldest. */
  serial = 0
  /** The enemy's base tint at the kill (null = no tint); includes the elite tint. */
  baseTint: number | null = null
  /** The enemy's hit flash left at the kill; counted down by `update`. */
  flashRemainingMs = 0

  /**
   * `onClipEnd` releases the corpse through its pool. The sprite's one `animationcomplete` handler
   * is bound here, once per corpse, so a kill adds no listener.
   */
  constructor(scene: Phaser.Scene, onClipEnd: (corpse: Corpse) => void) {
    const sprite = scene.add.sprite(0, 0, ORC_TEXTURES.death, 0)
    sprite.setDepth(CORPSE_DEPTH)
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.on("animationcomplete", (animation: Phaser.Animations.Animation) => {
      if (animation.key !== ORC_TEXTURES.death) return
      onClipEnd(this)
    })
    this.sprite = sprite
  }

  /** Copies the killed enemy's look and plays the death clip from its first frame. */
  start(enemy: Enemy, serial: number): void {
    this.serial = serial
    this.baseTint = enemy.baseTint
    this.flashRemainingMs = Math.max(0, enemy.hitFlashRemainingMs)
    const source = enemy.sprite
    const sprite = this.sprite
    sprite.setPosition(source.x, source.y)
    sprite.setScale(source.scaleX, source.scaleY)
    if (this.flashRemainingMs > 0) {
      sprite.setTint(HIT_FLASH_TINT)
    } else {
      this.showBaseTint()
    }
    // An inactive sprite's clip does not advance.
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.play(ORC_TEXTURES.death)
  }

  /** Counts the hit flash down and puts the base tint back when it ends. */
  update(deltaMs: number): void {
    if (this.flashRemainingMs <= 0) return
    this.flashRemainingMs -= deltaMs
    if (this.flashRemainingMs > 0) return
    this.flashRemainingMs = 0
    this.showBaseTint()
  }

  /** The release (also run by the pool at build time): hidden, inactive, tint and scale reset. */
  reset(): void {
    this.serial = 0
    this.baseTint = null
    this.flashRemainingMs = 0
    const sprite = this.sprite
    // anims may be undefined when the release runs during scene shutdown, after Phaser has
    // already torn down the animation system (as in Enemy.reset).
    if (sprite.anims?.isPlaying) sprite.anims.stop()
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.clearTint()
    sprite.setScale(1)
  }

  private showBaseTint(): void {
    if (this.baseTint === null) {
      this.sprite.clearTint()
    } else {
      this.sprite.setTint(this.baseTint)
    }
  }
}

/**
 * The corpses of the run (Principle V): built at `initialSize`, grown by `POOL_GROWTH_CHUNK` up to
 * `capacity`. At the cap the oldest live corpse is restarted for the new kill, so a kill is never
 * refused or delayed and nothing is allocated.
 */
export class CorpsePool {
  private readonly pool: ObjectPool<Corpse>
  private lastSerial = 0
  // Bound once: every corpse's clip end releases it through the pool.
  private readonly releaseCorpse = (corpse: Corpse): void => this.pool.release(corpse)

  constructor(scene: Phaser.Scene, capacity = CORPSE_CAP, initialSize = CORPSE_POOL_INITIAL) {
    this.pool = new ObjectPool<Corpse>(
      () => new Corpse(scene, this.releaseCorpse),
      capacity,
      "CorpsePool",
      { initialSize }
    )
  }

  /** Starts a corpse with the killed enemy's look; call it before `enemy.die()`. Never fails. */
  spawnFrom(enemy: Enemy): void {
    const corpse = this.pool.acquire() ?? this.findOldest()
    if (corpse === null) return
    this.lastSerial++
    corpse.start(enemy, this.lastSerial)
  }

  /** The hit-flash countdown of every live corpse; called where the enemies are updated. */
  update(deltaMs: number): void {
    const all = this.pool.all
    for (let index = 0; index < all.length; index++) {
      const corpse = all[index]
      if (corpse.alive) corpse.update(deltaMs)
    }
  }

  /** Removes every corpse: boss start, DEV trigger victory and scene teardown. */
  clearAll(): void {
    this.pool.releaseAll()
  }

  /** Corpses playing now (tests and DEV). */
  countAlive(): number {
    return this.pool.countAlive()
  }

  /** The live corpse with the lowest serial; scanned only when the pool is at its cap. */
  private findOldest(): Corpse | null {
    const all = this.pool.all
    let oldest: Corpse | null = null
    for (let index = 0; index < all.length; index++) {
      const corpse = all[index]
      if (corpse.alive && (oldest === null || corpse.serial < oldest.serial)) oldest = corpse
    }
    return oldest
  }
}
