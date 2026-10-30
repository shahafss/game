import type * as Phaser from "phaser"
import { SHIELD_ARC_POOL_SIZE } from "@/data/enemyTypes.config"

// Feature 016 T007 (research R15): the visual front arc of a shieldbearer. A fixed pool of images
// is created once with the enemy pool (Principle V); a shieldbearer takes one on spawn and gives
// it back on death, vanish and reset. With the pool empty it has no arc (visual only).

export const SHIELD_ARC_TEXTURE = "enemy_shield_arc"
const ARC_RADIUS_PX = 28
const ARC_LINE_PX = 5
const ARC_TEXTURE_SIZE = (ARC_RADIUS_PX + ARC_LINE_PX) * 2
/** Above the enemy sprites (depth 6). */
const ARC_DEPTH = 7

/** The arc is drawn on the +x side; the image is rotated to the enemy's facing. */
const ensureShieldArcTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(SHIELD_ARC_TEXTURE)) return
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  const centre = ARC_TEXTURE_SIZE / 2
  graphics.lineStyle(ARC_LINE_PX, 0xcfe8ff, 0.9)
  graphics.beginPath()
  graphics.arc(centre, centre, ARC_RADIUS_PX, -Math.PI / 3, Math.PI / 3)
  graphics.strokePath()
  graphics.generateTexture(SHIELD_ARC_TEXTURE, ARC_TEXTURE_SIZE, ARC_TEXTURE_SIZE)
  graphics.destroy()
}

export class ShieldArcPool {
  private readonly images: Phaser.GameObjects.Image[]
  // Stack of the free images: `freeCount` slots are valid.
  private readonly free: Phaser.GameObjects.Image[]
  private freeCount: number

  constructor(scene: Phaser.Scene, size = SHIELD_ARC_POOL_SIZE) {
    ensureShieldArcTexture(scene)
    this.images = new Array<Phaser.GameObjects.Image>(size)
    this.free = new Array<Phaser.GameObjects.Image>(size)
    for (let index = 0; index < size; index++) {
      const image = scene.add.image(0, 0, SHIELD_ARC_TEXTURE)
      image.setDepth(ARC_DEPTH)
      image.setActive(false)
      image.setVisible(false)
      this.images[index] = image
      this.free[index] = image
    }
    this.freeCount = size
  }

  /** A free image, shown, or null when every image is taken. */
  take(): Phaser.GameObjects.Image | null {
    if (this.freeCount === 0) return null
    this.freeCount--
    const image = this.free[this.freeCount]
    image.setActive(true)
    image.setVisible(true)
    return image
  }

  /** Hides the image and makes it available again. */
  give(image: Phaser.GameObjects.Image): void {
    image.setActive(false)
    image.setVisible(false)
    this.free[this.freeCount] = image
    this.freeCount++
  }

  get freeSlots(): number {
    return this.freeCount
  }

  get capacity(): number {
    return this.images.length
  }
}
