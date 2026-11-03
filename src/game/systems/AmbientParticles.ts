import type * as Phaser from "phaser"
import { createRng } from "@/data/rng"
import { POLLEN_DEPTH, POLLEN_SIZE_PX, POLLEN_VIEW_MARGIN_PX } from "@/data/stageLooks.config"
import type { ParticleTuning } from "@/types/stageLooks"

// Feature 020 T012, T020 (contracts/stage-look-system.md "AmbientParticles"; research R7): a fixed
// pool of soft specks that drift in the world. The images are created once in the constructor (the
// only place that creates game objects); `update` moves them and allocates nothing (Principle V,
// FR-020). They live in world space (`scrollFactor 1`): the camera moves past them. A speck wraps
// with a modulo into the camera's world view grown by a margin, read every step, so a scroll, a
// large camera jump, a resize or a rotation keeps the specks filling the view. The camera's view is
// empty until Phaser's first render, so the constructor stores only seeded 0..1 offsets and the
// first update with a real view places the specks (they are hidden until then). Randomness comes
// only from the seed (Principle IX).
// Feature 022 T008 (contracts/stage-looks-in-run.md "AmbientParticles"; research R6): the motion and
// look of the specks come from a `ParticleTuning` (one per look). A sway, a leaf tilt and a pulse
// ride on one clock; the pollen tuning takes none of those branches, so the meadow's specks move
// exactly as before (FR-013).

const POLLEN_TEXTURE_KEY = "stage_pollen"
const LEAF_TEXTURE_KEY = "stage_particle_leaf"
// The alpha of a pulsing speck runs from PULSE_FLOOR to PULSE_FLOOR + 2 * PULSE_SPAN of its base.
const PULSE_FLOOR = 0.3
const PULSE_SPAN = 0.35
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
  private readonly baseAlpha: Float64Array
  private readonly phase: Float64Array
  private readonly tuning: ParticleTuning
  private readonly hasSway: boolean
  private readonly hasPulse: boolean
  private readonly isLeaf: boolean
  private clockMs = 0
  private placed = false

  constructor(
    scene: Phaser.Scene,
    count: number,
    color: number,
    seed: string,
    tuning: ParticleTuning
  ) {
    this.tuning = tuning
    this.hasSway = tuning.swayAmplitudePx > 0
    this.hasPulse = tuning.pulsePeriodMs > 0
    this.isLeaf = tuning.texture === "leaf"
    const textureKey = this.isLeaf ? LEAF_TEXTURE_KEY : POLLEN_TEXTURE_KEY
    if (!scene.textures.exists(textureKey)) {
      if (this.isLeaf) this.buildLeafTexture(scene, tuning.sizePx)
      else this.buildDotTexture(scene)
    }
    // A dot is drawn at the pollen size; another size is a scale set once here
    const dotScale = tuning.sizePx / POLLEN_SIZE_PX

    const nextRandom = createRng(seed).next
    this.offsetX = new Float64Array(count)
    this.offsetY = new Float64Array(count)
    this.worldX = new Float64Array(count)
    this.worldY = new Float64Array(count)
    this.velocityX = new Float64Array(count)
    this.velocityY = new Float64Array(count)
    this.baseAlpha = new Float64Array(count)
    this.phase = new Float64Array(count)
    this.specks = new Array<Phaser.GameObjects.Image>(count)

    for (let index = 0; index < count; index++) {
      this.offsetX[index] = nextRandom()
      this.offsetY[index] = nextRandom()
      const speedPxPerMs =
        (tuning.speedMinPxPerS + nextRandom() * (tuning.speedMaxPxPerS - tuning.speedMinPxPerS)) /
        MS_PER_S
      const heading =
        tuning.headingRad - tuning.headingSpreadRad / 2 + nextRandom() * tuning.headingSpreadRad
      this.velocityX[index] = Math.cos(heading) * speedPxPerMs
      this.velocityY[index] = Math.sin(heading) * speedPxPerMs
      const alpha = tuning.alphaMin + nextRandom() * (tuning.alphaMax - tuning.alphaMin)
      this.baseAlpha[index] = alpha
      // The sixth draw, only for a kind that sways or pulses: where it is in its cycle
      if (this.hasSway || this.hasPulse) this.phase[index] = nextRandom() * FULL_TURN_RAD

      const speck = scene.add.image(0, 0, textureKey)
      if (!this.isLeaf && dotScale !== 1) speck.setScale(dotScale)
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

    this.clockMs += deltaMs
    if (!this.placed) {
      this.placed = true
      for (let index = 0; index < this.specks.length; index++) {
        this.worldX[index] = view.x + this.offsetX[index] * view.width
        this.worldY[index] = view.y + this.offsetY[index] * view.height
        this.specks[index].setPosition(this.worldX[index], this.worldY[index])
        this.specks[index].setVisible(true)
        this.applyCycle(index)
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
      this.applyCycle(index)
    }
  }

  /**
   * Applies the clock-driven parts to one speck: the sway moves the drawn x (the world x, which the
   * wrap uses, is untouched), a leaf tilts with the sway, a pulse changes the alpha.
   */
  private applyCycle(index: number): void {
    const speck = this.specks[index]
    if (this.hasSway) {
      const angle = this.phase[index] + (FULL_TURN_RAD * this.clockMs) / this.tuning.swayPeriodMs
      speck.x = this.worldX[index] + this.tuning.swayAmplitudePx * Math.sin(angle)
      if (this.isLeaf) speck.setRotation(this.tuning.tiltRad * Math.cos(angle))
    }
    if (this.hasPulse) {
      const angle = this.phase[index] + (FULL_TURN_RAD * this.clockMs) / this.tuning.pulsePeriodMs
      speck.setAlpha(this.baseAlpha[index] * (PULSE_FLOOR + PULSE_SPAN * (1 + Math.sin(angle))))
    }
  }

  /** Destroys every image. Safe to call again. */
  destroy(): void {
    for (const speck of this.specks) speck.destroy()
    this.specks.length = 0
  }

  /** A flat white ellipse, twice as wide as it is tall, tinted per look. */
  private buildLeafTexture(scene: Phaser.Scene, sizePx: number): void {
    const generator = scene.make.graphics({ x: 0, y: 0 }, false)
    generator.fillStyle(0xffffff, 1)
    generator.fillEllipse(sizePx, sizePx / 2, sizePx * 2, sizePx)
    generator.generateTexture(LEAF_TEXTURE_KEY, sizePx * 2, sizePx)
    generator.destroy()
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
