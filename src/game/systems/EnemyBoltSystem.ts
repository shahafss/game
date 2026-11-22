import type * as Phaser from "phaser"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { createBoltBuffers, fireBolt, stepBolts } from "@/data/enemyBolts.rules"
import type { BoltBuffers } from "@/data/enemyBolts.rules"
import { ENEMY_BOLT_POOL_SIZE, ENEMY_BOLT_RADIUS_PX } from "@/data/enemyTypes.config"

// Feature 016 T008 (research R6; FR-005, FR-020): the shaman bolts. State lives in typed arrays
// (enemyBolts.rules.ts); a fixed set of images is created once from one texture. Bolts hurt the
// hero only (no physics body) and each hits once. The hero is checked at the end of each step, so
// the scene must pass the frame time, capped at 100 ms (`FRAME_TIME_CAP_MS`), like its other systems.

export const ENEMY_BOLT_TEXTURE = "enemy_bolt"
const BOLT_TEXTURE_SIZE = ENEMY_BOLT_RADIUS_PX * 2
// Above the hero projectiles (depth 8). Projectiles are built as a run needs them (feature 029),
// so they can join the display list after the bolts; a distinct depth keeps the order fixed.
const BOLT_DEPTH = 8.5
const HERO_HIT_RADIUS = HERO_BODY_RADIUS + ENEMY_BOLT_RADIUS_PX

const ensureBoltTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(ENEMY_BOLT_TEXTURE)) return
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  graphics.fillStyle(0xb06cff, 1)
  graphics.fillCircle(ENEMY_BOLT_RADIUS_PX, ENEMY_BOLT_RADIUS_PX, ENEMY_BOLT_RADIUS_PX)
  graphics.fillStyle(0xf0e0ff, 1)
  graphics.fillCircle(ENEMY_BOLT_RADIUS_PX, ENEMY_BOLT_RADIUS_PX, ENEMY_BOLT_RADIUS_PX / 2)
  graphics.generateTexture(ENEMY_BOLT_TEXTURE, BOLT_TEXTURE_SIZE, BOLT_TEXTURE_SIZE)
  graphics.destroy()
}

export class EnemyBoltSystem {
  private readonly buffers: BoltBuffers
  private readonly images: Phaser.GameObjects.Image[]
  // 1 while the image of the slot is shown.
  private readonly shown: Uint8Array
  private readonly onHeroHit: (damage: number) => void

  /** `onHeroHit(damage)` is called once per bolt that reaches the hero. */
  constructor(
    scene: Phaser.Scene,
    onHeroHit: (damage: number) => void,
    capacity = ENEMY_BOLT_POOL_SIZE
  ) {
    this.onHeroHit = onHeroHit
    this.buffers = createBoltBuffers(capacity)
    this.shown = new Uint8Array(capacity)
    ensureBoltTexture(scene)
    this.images = new Array<Phaser.GameObjects.Image>(capacity)
    for (let slot = 0; slot < capacity; slot++) {
      const image = scene.add.image(0, 0, ENEMY_BOLT_TEXTURE)
      image.setDepth(BOLT_DEPTH)
      image.setActive(false)
      image.setVisible(false)
      this.images[slot] = image
    }
  }

  /** Fires a bolt at the point; false when every bolt is in flight (the shot is skipped). */
  fire(x: number, y: number, targetX: number, targetY: number, damage: number): boolean {
    return fireBolt(this.buffers, x, y, targetX, targetY, damage) >= 0
  }

  /** Moves the bolts by `deltaMs`, updates the images, and reports the first hero hit. */
  update(deltaMs: number, heroX: number, heroY: number): void {
    const hitSlot = stepBolts(this.buffers, deltaMs, heroX, heroY, HERO_HIT_RADIUS)
    const buffers = this.buffers
    for (let slot = 0; slot < buffers.capacity; slot++) {
      const image = this.images[slot]
      if (buffers.alive[slot] === 1) {
        image.setPosition(buffers.x[slot], buffers.y[slot])
        if (this.shown[slot] === 0) {
          this.shown[slot] = 1
          image.setActive(true)
          image.setVisible(true)
        }
      } else if (this.shown[slot] === 1) {
        this.shown[slot] = 0
        image.setActive(false)
        image.setVisible(false)
      }
    }
    if (hitSlot >= 0) this.onHeroHit(buffers.damage[hitSlot])
  }

  /** Removes every bolt (a boss start, shutdown). */
  clearAll(): void {
    this.buffers.alive.fill(0)
    for (let slot = 0; slot < this.buffers.capacity; slot++) {
      if (this.shown[slot] === 0) continue
      this.shown[slot] = 0
      this.images[slot].setActive(false)
      this.images[slot].setVisible(false)
    }
  }

  get aliveCount(): number {
    let count = 0
    for (let slot = 0; slot < this.buffers.capacity; slot++) count += this.buffers.alive[slot]
    return count
  }
}
