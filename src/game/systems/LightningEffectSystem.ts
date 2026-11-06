import * as Phaser from "phaser"
import type { BeamAnchor, LightningEffects } from "@/game/systems/attacks/AttackStrategy"
import { EFFECTS_ATLAS_KEY, LIGHTNING_FRAMES } from "@/game/effects/effectAssets"
import {
  BEAM_BLEND_ADD,
  BEAM_DEPTH,
  BEAM_FPS,
  BEAM_FRAME_COUNT,
  BEAM_MIN_LENGTH_PX,
  BEAM_POOL_SIZE,
  BEAM_WIDTH_PX,
  HALO_CORE_ALPHA,
  HALO_CORE_RATIO,
  HALO_DEPTH,
  HALO_DURATION_MS,
  HALO_OUTER_ALPHA,
  HALO_POOL_SIZE,
  HALO_RADIUS_PX,
  HALO_TINT,
} from "@/data/effectArt.config"

// Feature 018 T008 (contracts/lightning-effects.md, research R2, R3, R5): the staff's lightning
// beams and impact halos. Fixed pools are built once in the constructor (the only place that
// creates game objects or textures); play, update and clear allocate nothing (Principle V).
// Frames are stepped here on the delta RunScene passes, not by Phaser animations or tweens, so the
// effects pause and slow down with the game.

/** Texture of the impact halo, drawn once at construction. */
export const HALO_TEXTURE_KEY = "lightning_halo"

const BEAM_DURATION_MS = (BEAM_FRAME_COUNT * 1000) / BEAM_FPS
const HALO_TEXTURE_SIZE = HALO_RADIUS_PX * 2
// A column points down at rotation 0; a bolt's direction is measured from +x.
const COLUMN_ROTATION_OFFSET = Math.PI / 2

interface BeamEntry {
  readonly sprite: Phaser.GameObjects.Sprite
  elapsedMs: number
  // The last frame set (0 at play, which sets the first frame).
  frameIndex: number
  // Follows a moving source (T020); null for a fixed beam. A reference, never a copy.
  anchor: BeamAnchor | null
  // The fixed end point and the last start point of an anchored beam.
  endX: number
  endY: number
  startX: number
  startY: number
}

interface HaloEntry {
  readonly image: Phaser.GameObjects.Image
  elapsedMs: number
}

const ensureHaloTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(HALO_TEXTURE_KEY)) return
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  graphics.fillStyle(HALO_TINT, HALO_OUTER_ALPHA)
  graphics.fillCircle(HALO_RADIUS_PX, HALO_RADIUS_PX, HALO_RADIUS_PX)
  graphics.fillStyle(0xffffff, HALO_CORE_ALPHA)
  graphics.fillCircle(HALO_RADIUS_PX, HALO_RADIUS_PX, HALO_RADIUS_PX * HALO_CORE_RATIO)
  graphics.generateTexture(HALO_TEXTURE_KEY, HALO_TEXTURE_SIZE, HALO_TEXTURE_SIZE)
  graphics.destroy()
}

/** How many beams and halos an instance builds (feature 027: the Void Blink's charge bolts). */
export interface LightningPoolSizes {
  readonly beams: number
  readonly halos: number
}

const DEFAULT_POOL_SIZES: LightningPoolSizes = { beams: BEAM_POOL_SIZE, halos: HALO_POOL_SIZE }

export class LightningEffectSystem implements LightningEffects {
  // Each array holds every entry of its pool: slots [0, count) are playing, the rest are free.
  // Releasing swaps the entry with the last playing one (no extra lists, no allocation).
  private readonly beams: BeamEntry[]
  private readonly halos: HaloEntry[]
  private beamCount = 0
  private haloCount = 0
  // Source size of the lightning frames; the sprite scale is relative to it.
  private readonly sourceWidth: number
  private readonly sourceHeight: number
  // Scratch point the anchors write into.
  private readonly anchorPoint = { x: 0, y: 0 }

  constructor(scene: Phaser.Scene, pools: LightningPoolSizes = DEFAULT_POOL_SIZES) {
    ensureHaloTexture(scene)

    const firstFrame = scene.textures.getFrame(EFFECTS_ATLAS_KEY, LIGHTNING_FRAMES[0])
    this.sourceWidth = firstFrame.realWidth
    this.sourceHeight = firstFrame.realHeight

    this.beams = new Array<BeamEntry>(pools.beams)
    for (let index = 0; index < pools.beams; index++) {
      const sprite = scene.add.sprite(0, 0, EFFECTS_ATLAS_KEY, LIGHTNING_FRAMES[0])
      sprite.setOrigin(0.5, 0)
      sprite.setDepth(BEAM_DEPTH)
      if (BEAM_BLEND_ADD) sprite.setBlendMode(Phaser.BlendModes.ADD)
      sprite.setActive(false)
      sprite.setVisible(false)
      this.beams[index] = {
        sprite,
        elapsedMs: 0,
        frameIndex: 0,
        anchor: null,
        endX: 0,
        endY: 0,
        startX: 0,
        startY: 0,
      }
    }

    this.halos = new Array<HaloEntry>(pools.halos)
    for (let index = 0; index < pools.halos; index++) {
      const image = scene.add.image(0, 0, HALO_TEXTURE_KEY)
      image.setDepth(HALO_DEPTH)
      image.setActive(false)
      image.setVisible(false)
      this.halos[index] = { image, elapsedMs: 0 }
    }
  }

  playBeam(x1: number, y1: number, x2: number, y2: number, anchor?: BeamAnchor): boolean {
    const dx = x2 - x1
    const dy = y2 - y1
    const distance = Math.sqrt(dx * dx + dy * dy)
    if (distance < BEAM_MIN_LENGTH_PX) return false
    if (this.beamCount >= this.beams.length) return false

    const entry = this.beams[this.beamCount]
    this.beamCount++
    entry.elapsedMs = 0
    entry.frameIndex = 0
    entry.anchor = anchor ?? null
    entry.endX = x2
    entry.endY = y2
    entry.startX = x1
    entry.startY = y1
    const sprite = entry.sprite
    this.placeBeam(sprite, x1, y1, dx, dy, distance)
    sprite.setFrame(LIGHTNING_FRAMES[0])
    sprite.setAlpha(1)
    sprite.setActive(true)
    sprite.setVisible(true)
    return true
  }

  playHalo(x: number, y: number): boolean {
    if (this.haloCount >= this.halos.length) return false

    const entry = this.halos[this.haloCount]
    this.haloCount++
    entry.elapsedMs = 0
    const image = entry.image
    image.setPosition(x, y)
    image.setAlpha(1)
    image.setActive(true)
    image.setVisible(true)
    return true
  }

  /** Advances every playing beam and halo by `deltaMs`. A zero delta changes nothing. */
  update(deltaMs: number): void {
    if (deltaMs <= 0) return

    // Backwards, so a swap-remove only moves an entry that was already updated this frame.
    for (let index = this.beamCount - 1; index >= 0; index--) {
      const entry = this.beams[index]
      entry.elapsedMs += deltaMs
      if (entry.elapsedMs >= BEAM_DURATION_MS) {
        this.releaseBeam(index)
        continue
      }
      if (entry.anchor) this.followAnchor(entry)
      const framePosition = (entry.elapsedMs * BEAM_FPS) / 1000
      const frameIndex = Math.floor(framePosition)
      if (frameIndex !== entry.frameIndex) {
        entry.frameIndex = frameIndex
        entry.sprite.setFrame(LIGHTNING_FRAMES[frameIndex])
      }
      // The last frame fades out linearly.
      const lastFrameStart = BEAM_FRAME_COUNT - 1
      if (framePosition >= lastFrameStart) {
        entry.sprite.setAlpha(1 - (framePosition - lastFrameStart))
      }
    }

    for (let index = this.haloCount - 1; index >= 0; index--) {
      const entry = this.halos[index]
      entry.elapsedMs += deltaMs
      if (entry.elapsedMs >= HALO_DURATION_MS) {
        this.releaseHalo(index)
        continue
      }
      // Today's tween: alpha 1 -> 0 with Power2.Out (Phaser's cubic out), i.e. (1 - t)^3.
      const remaining = 1 - entry.elapsedMs / HALO_DURATION_MS
      entry.image.setAlpha(remaining * remaining * remaining)
    }
  }

  private placeBeam(
    sprite: Phaser.GameObjects.Sprite,
    startX: number,
    startY: number,
    dx: number,
    dy: number,
    distance: number
  ): void {
    sprite.setPosition(startX, startY)
    sprite.setRotation(Math.atan2(dy, dx) - COLUMN_ROTATION_OFFSET)
    sprite.setScale(BEAM_WIDTH_PX / this.sourceWidth, distance / this.sourceHeight)
  }

  // Re-reads the start through the anchor (keeping the last one when it fails) and re-aims the beam
  // at its fixed end. Too short a beam is hidden for this frame only.
  private followAnchor(entry: BeamEntry): void {
    const anchor = entry.anchor
    if (!anchor) return
    const point = this.anchorPoint
    if (anchor.writeBeamStart(point)) {
      entry.startX = point.x
      entry.startY = point.y
    }
    const dx = entry.endX - entry.startX
    const dy = entry.endY - entry.startY
    const distance = Math.sqrt(dx * dx + dy * dy)
    if (distance < BEAM_MIN_LENGTH_PX) {
      entry.sprite.setVisible(false)
      return
    }
    entry.sprite.setVisible(true)
    this.placeBeam(entry.sprite, entry.startX, entry.startY, dx, dy, distance)
  }

  /** Hides every beam and halo (run end, scene shutdown). */
  clear(): void {
    for (let index = this.beamCount - 1; index >= 0; index--) this.releaseBeam(index)
    for (let index = this.haloCount - 1; index >= 0; index--) this.releaseHalo(index)
  }

  private releaseBeam(index: number): void {
    const entry = this.beams[index]
    entry.anchor = null
    entry.sprite.setActive(false)
    entry.sprite.setVisible(false)
    const lastPlaying = this.beamCount - 1
    this.beams[index] = this.beams[lastPlaying]
    this.beams[lastPlaying] = entry
    this.beamCount--
  }

  private releaseHalo(index: number): void {
    const entry = this.halos[index]
    entry.image.setActive(false)
    entry.image.setVisible(false)
    const lastPlaying = this.haloCount - 1
    this.halos[index] = this.halos[lastPlaying]
    this.halos[lastPlaying] = entry
    this.haloCount--
  }
}
