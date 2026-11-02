import type * as Phaser from "phaser"
import { createRng } from "@/data/rng"
import {
  POLLEN_ALPHA_MAX,
  POLLEN_ALPHA_MIN,
  POLLEN_DEPTH,
  POLLEN_SIZE_PX,
  POLLEN_SPEED_MAX_PX_PER_S,
  POLLEN_SPEED_MIN_PX_PER_S,
  POLLEN_VIEW_MARGIN_PX,
} from "@/data/stageLooks.config"

// Feature 020 T012, T020 (contracts/stage-look-system.md "AmbientParticles"; research R7): a fixed
// pool of soft specks that drift in the world. The images are created once in the constructor (the
// only place that creates game objects); `update` moves them and allocates nothing (Principle V,
// FR-020). They live in world space (`scrollFactor 1`): the camera moves past them. A speck wraps
// with a modulo into the camera's world view grown by a margin, read every step, so a scroll, a
// large camera jump, a resize or a rotation keeps the specks filling the view. The camera's view is
// empty until Phaser's first render, so the constructor stores only seeded 0..1 offsets and the
// first update with a real view places the specks (they are hidden until then). Randomness comes
// only from the seed (Principle IX).

const POLLEN_TEXTURE_KEY = "stage_pollen"
const MS_PER_S = 1000
const FULL_TURN_RAD = Math.PI * 2
const DOT_SIZE_PX = POLLEN_SIZE_PX * 2
// The dot is three white discs, wider ones fainter, so it reads as a soft glow once tinted.
const DOT_RINGS: readonly (readonly [number, number])[] = [
  [DOT_SIZE_PX / 2, 0.2],
  [DOT_SIZE_PX / 3, 0.45],
  [DOT_SIZE_PX / 6, 0.9],
]

/** `value` brought into [0, size) by whole multiples of `size`; 0 for an empty size. */
const wrapInto = (value: number, size: number): number =>
  size > 0 ? value - Math.floor(value / size) * size : 0

export class AmbientParticles {
  private readonly specks: Phaser.GameObjects.Image[]
  // Per speck, parallel to `specks`: the start offset inside the first view (0..1 per axis), the
  // world position and the drift velocity.
  private readonly offsetX: Float64Array
  private readonly offsetY: Float64Array
  private readonly worldX: Float64Array
  private readonly worldY: Float64Array
  private readonly velocityX: Float64Array
  private readonly velocityY: Float64Array
  private placed = false

  constructor(scene: Phaser.Scene, count: number, color: number, seed: string) {
    if (!scene.textures.exists(POLLEN_TEXTURE_KEY)) this.buildDotTexture(scene)

    const nextRandom = createRng(seed).next
    this.offsetX = new Float64Array(count)
    this.offsetY = new Float64Array(count)
    this.worldX = new Float64Array(count)
    this.worldY = new Float64Array(count)
    this.velocityX = new Float64Array(count)
    this.velocityY = new Float64Array(count)
    this.specks = new Array<Phaser.GameObjects.Image>(count)

    for (let index = 0; index < count; index++) {
      this.offsetX[index] = nextRandom()
      this.offsetY[index] = nextRandom()
      const speedPxPerMs =
        (POLLEN_SPEED_MIN_PX_PER_S +
          nextRandom() * (POLLEN_SPEED_MAX_PX_PER_S - POLLEN_SPEED_MIN_PX_PER_S)) /
        MS_PER_S
      const heading = nextRandom() * FULL_TURN_RAD
      this.velocityX[index] = Math.cos(heading) * speedPxPerMs
      this.velocityY[index] = Math.sin(heading) * speedPxPerMs
      const alpha = POLLEN_ALPHA_MIN + nextRandom() * (POLLEN_ALPHA_MAX - POLLEN_ALPHA_MIN)

      const speck = scene.add.image(0, 0, POLLEN_TEXTURE_KEY)
      speck.setScrollFactor(1)
      speck.setDepth(POLLEN_DEPTH)
      speck.setTint(color)
      speck.setAlpha(alpha)
      speck.setVisible(false)
      this.specks[index] = speck
    }
  }

  /**
   * Places the specks on the first non-empty view, then drifts every speck by `deltaMs` and wraps it
   * into the world view plus the margin. Does nothing while the view is empty.
   */
  update(deltaMs: number, camera: Phaser.Cameras.Scene2D.Camera): void {
    const view = camera.worldView
    if (view.width <= 0 || view.height <= 0) return

    if (!this.placed) {
      this.placed = true
      for (let index = 0; index < this.specks.length; index++) {
        this.worldX[index] = view.x + this.offsetX[index] * view.width
        this.worldY[index] = view.y + this.offsetY[index] * view.height
        this.specks[index].setPosition(this.worldX[index], this.worldY[index])
        this.specks[index].setVisible(true)
      }
      return
    }

    const wrapLeft = view.x - POLLEN_VIEW_MARGIN_PX
    const wrapTop = view.y - POLLEN_VIEW_MARGIN_PX
    const wrapWidth = view.width + 2 * POLLEN_VIEW_MARGIN_PX
    const wrapHeight = view.height + 2 * POLLEN_VIEW_MARGIN_PX
    for (let index = 0; index < this.specks.length; index++) {
      const x =
        wrapLeft +
        wrapInto(this.worldX[index] + this.velocityX[index] * deltaMs - wrapLeft, wrapWidth)
      const y =
        wrapTop +
        wrapInto(this.worldY[index] + this.velocityY[index] * deltaMs - wrapTop, wrapHeight)
      this.worldX[index] = x
      this.worldY[index] = y
      this.specks[index].setPosition(x, y)
    }
  }

  /** Destroys every image. Safe to call again. */
  destroy(): void {
    for (const speck of this.specks) speck.destroy()
    this.specks.length = 0
  }

  private buildDotTexture(scene: Phaser.Scene): void {
    const generator = scene.make.graphics({ x: 0, y: 0 }, false)
    const centre = DOT_SIZE_PX / 2
    for (const [radius, alpha] of DOT_RINGS) {
      generator.fillStyle(0xffffff, alpha)
      generator.fillCircle(centre, centre, radius)
    }
    generator.generateTexture(POLLEN_TEXTURE_KEY, DOT_SIZE_PX, DOT_SIZE_PX)
    generator.destroy()
  }
}
