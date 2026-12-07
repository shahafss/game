import * as Phaser from "phaser"
import type { BeamAnchor, LightningEffects } from "@/game/systems/attacks/AttackStrategy"
import { EFFECTS_ATLAS_KEY, LIGHTNING_FRAMES } from "@/game/effects/effectAssets"
import {
  VOID_HALO_TEXTURE_KEY,
  VOID_LIGHTNING_FRAMES,
  VOID_LIGHTNING_TEXTURE_KEY,
  VOID_SHADOW_TEXTURE_KEY,
  drawLightningHaloTexture,
  ensureVoidLightningTextures,
} from "@/game/effects/voidLightningTextures"
import type { LightningLook } from "@/data/basicAttackCards.config"
import type { BasicCardId } from "@/types/skills"
import {
  BEAM_BLEND_ADD,
  BEAM_DEPTH,
  BEAM_FPS,
  BEAM_FRAME_COUNT,
  BEAM_MIN_LENGTH_PX,
  BEAM_POOL_SIZE,
  BEAM_WIDTH_PX,
  HALO_DEPTH,
  HALO_DURATION_MS,
  HALO_POOL_SIZE,
  HALO_TINT,
  VOID_BEAM_SHADOW_ALPHA,
  VOID_BEAM_SHADOW_EXTRA_LENGTH_PX,
  VOID_BEAM_SHADOW_POOL_SIZE,
  VOID_BEAM_SHADOW_WIDTH_PX,
  VOID_HALO_SHADOW_ALPHA,
  VOID_HALO_SHADOW_POOL_SIZE,
  VOID_HALO_SHADOW_SIZE_PX,
  VOID_SHADOW_DEPTH,
  VOID_SHADOW_TEXTURE_SIZE,
} from "@/data/effectArt.config"

// Feature 018 T008 (contracts/lightning-effects.md, research R2, R3, R5): the staff's lightning
// beams and impact halos. Fixed pools are built once in the constructor (the only place that
// creates game objects or textures); play, update and clear allocate nothing (Principle V).
// Frames are stepped here on the delta RunScene passes, not by Phaser animations or tweens, so the
// effects pause and slow down with the game.
//
// Feature 040 Revision 1 (spec FR-012a, research R16 and "plan-review round 2"): a play's look
// picks its art. A "void" play (Void Storm) shows the recoloured `lightning_void` frames and the
// violet halo, each with a pooled black-purple shadow under it that moves, hides and fades with
// it; a plain play shows today's atlas frames and cyan halo. A reused entry switches its texture
// when the look changes, so it never keeps the other look. Only an instance built with shadow
// pools (the staff on a Chain Lightning run) builds the void textures; without them (or without a
// canvas) a void play shows the plain art, and its shadows still show when there are any.

/** Texture of the impact halo, drawn once at construction. */
export const HALO_TEXTURE_KEY = "lightning_halo"

const BEAM_DURATION_MS = (BEAM_FRAME_COUNT * 1000) / BEAM_FPS
// A column points down at rotation 0; a bolt's direction is measured from +x.
const COLUMN_ROTATION_OFFSET = Math.PI / 2
const BEAM_SHADOW_SCALE_Y = VOID_BEAM_SHADOW_WIDTH_PX / VOID_SHADOW_TEXTURE_SIZE
const HALO_SHADOW_SCALE = VOID_HALO_SHADOW_SIZE_PX / VOID_SHADOW_TEXTURE_SIZE

interface BeamEntry {
  readonly sprite: Phaser.GameObjects.Sprite
  elapsedMs: number
  // The last frame set (0 at play, which sets the first frame).
  frameIndex: number
  // The frame names the sprite steps through: the atlas lightning or the void recolour. The
  // sprite's texture matches; a reference to one of the two built-once lists, never a copy.
  frames: readonly string[]
  // Follows a moving source (T020); null for a fixed beam. A reference, never a copy.
  anchor: BeamAnchor | null
  // The shadow under a void beam while it plays; null for a plain beam or when the pool was full.
  shadow: Phaser.GameObjects.Image | null
  // The fixed end point and the last start point of an anchored beam.
  endX: number
  endY: number
  startX: number
  startY: number
}

interface HaloEntry {
  readonly image: Phaser.GameObjects.Image
  elapsedMs: number
  // True while the image shows the void halo texture.
  showsVoid: boolean
  // The shadow under a void halo while it plays; null otherwise.
  shadow: Phaser.GameObjects.Image | null
}

/**
 * A fixed pool of shadow images. Slots [0, free) hold the free ones; a playing beam or halo holds
 * the one it took and gives it back when it ends (no allocation either way).
 */
interface ShadowStack {
  readonly images: Phaser.GameObjects.Image[]
  free: number
}

const ensureHaloTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(HALO_TEXTURE_KEY)) return
  drawLightningHaloTexture(scene, HALO_TEXTURE_KEY, HALO_TINT)
}

const createShadowStack = (scene: Phaser.Scene, size: number): ShadowStack => {
  const images = new Array<Phaser.GameObjects.Image>(size)
  for (let index = 0; index < size; index++) {
    const image = scene.add.image(0, 0, VOID_SHADOW_TEXTURE_KEY)
    image.setDepth(VOID_SHADOW_DEPTH)
    image.setActive(false)
    image.setVisible(false)
    images[index] = image
  }
  return { images, free: size }
}

/** A free shadow, shown by the caller; null when the pool is full (only the shadow is skipped). */
const takeShadow = (stack: ShadowStack): Phaser.GameObjects.Image | null => {
  if (stack.free === 0) return null
  stack.free--
  const shadow = stack.images[stack.free]
  shadow.setActive(true)
  shadow.setVisible(true)
  return shadow
}

const returnShadow = (stack: ShadowStack, shadow: Phaser.GameObjects.Image): void => {
  shadow.setActive(false)
  shadow.setVisible(false)
  stack.images[stack.free] = shadow
  stack.free++
}

/**
 * How many beams, halos and Void Storm shadows an instance builds (feature 027: the Void Blink's
 * charge bolts; feature 040 Revision 1: the shadows, 0 for an instance that never shows Void Storm).
 */
export interface LightningPoolSizes {
  readonly beams: number
  readonly halos: number
  readonly beamShadows: number
  readonly haloShadows: number
}

/** The staff's pools on a run without Chain Lightning: no Void Storm shadows. */
const DEFAULT_POOL_SIZES: LightningPoolSizes = {
  beams: BEAM_POOL_SIZE,
  halos: HALO_POOL_SIZE,
  beamShadows: 0,
  haloShadows: 0,
}

const CHAIN_LIGHTNING_POOL_SIZES: LightningPoolSizes = {
  beams: BEAM_POOL_SIZE,
  halos: HALO_POOL_SIZE,
  beamShadows: VOID_BEAM_SHADOW_POOL_SIZE,
  haloShadows: VOID_HALO_SHADOW_POOL_SIZE,
}

/**
 * The staff's pool sizes for a run (research "plan-review round 2": only the run that needs them):
 * the Void Storm shadows, and with them the void textures, only on a Chain Lightning run.
 */
export const staffLightningPoolSizes = (basicCardKey: BasicCardId | null): LightningPoolSizes =>
  basicCardKey === "chain_lightning" ? CHAIN_LIGHTNING_POOL_SIZES : DEFAULT_POOL_SIZES

export class LightningEffectSystem implements LightningEffects {
  // Each array holds every entry of its pool: slots [0, count) are playing, the rest are free.
  // Releasing swaps the entry with the last playing one (no extra lists, no allocation).
  private readonly beams: BeamEntry[]
  private readonly halos: HaloEntry[]
  private beamCount = 0
  private haloCount = 0
  // The Void Storm shadows under void beams and under void halos (empty for most instances).
  private readonly beamShadows: ShadowStack
  private readonly haloShadows: ShadowStack
  // True when the void frames and halo exist, so a void play can show them.
  private readonly voidArtReady: boolean
  // Source size of the lightning frames; the sprite scale is relative to it.
  private readonly sourceWidth: number
  private readonly sourceHeight: number
  // Scratch point the anchors write into.
  private readonly anchorPoint = { x: 0, y: 0 }

  constructor(scene: Phaser.Scene, pools: LightningPoolSizes = DEFAULT_POOL_SIZES) {
    ensureHaloTexture(scene)
    // Only an instance with shadow pools shows Void Storm, so only it builds the void textures
    // (once per game: a later run's instance finds them).
    const showsVoidStorm = pools.beamShadows > 0 || pools.haloShadows > 0
    this.voidArtReady = showsVoidStorm && ensureVoidLightningTextures(scene)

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
        frames: LIGHTNING_FRAMES,
        anchor: null,
        shadow: null,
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
      this.halos[index] = { image, elapsedMs: 0, showsVoid: false, shadow: null }
    }

    this.beamShadows = createShadowStack(scene, pools.beamShadows)
    this.haloShadows = createShadowStack(scene, pools.haloShadows)
  }

  playBeam(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    anchor?: BeamAnchor,
    look?: LightningLook
  ): boolean {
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
    const isVoid = look === "void"
    const frames = isVoid && this.voidArtReady ? VOID_LIGHTNING_FRAMES : LIGHTNING_FRAMES
    if (entry.frames !== frames) {
      entry.frames = frames
      const textureKey =
        frames === VOID_LIGHTNING_FRAMES ? VOID_LIGHTNING_TEXTURE_KEY : EFFECTS_ATLAS_KEY
      sprite.setTexture(textureKey, frames[0])
    }
    if (isVoid) entry.shadow = takeShadow(this.beamShadows)
    this.placeBeam(entry, x1, y1, dx, dy, distance)
    sprite.setFrame(frames[0])
    sprite.setAlpha(1)
    entry.shadow?.setAlpha(VOID_BEAM_SHADOW_ALPHA)
    // No play tints an entry: the look comes from the texture
    sprite.clearTint()
    sprite.setActive(true)
    sprite.setVisible(true)
    return true
  }

  playHalo(x: number, y: number, look?: LightningLook): boolean {
    if (this.haloCount >= this.halos.length) return false

    const entry = this.halos[this.haloCount]
    this.haloCount++
    entry.elapsedMs = 0
    const image = entry.image
    const isVoid = look === "void"
    const showsVoid = isVoid && this.voidArtReady
    if (entry.showsVoid !== showsVoid) {
      entry.showsVoid = showsVoid
      image.setTexture(showsVoid ? VOID_HALO_TEXTURE_KEY : HALO_TEXTURE_KEY)
    }
    image.setPosition(x, y)
    image.setAlpha(1)
    image.clearTint()
    image.setActive(true)
    image.setVisible(true)
    if (isVoid) {
      const shadow = takeShadow(this.haloShadows)
      entry.shadow = shadow
      if (shadow) {
        shadow.setPosition(x, y)
        shadow.setScale(HALO_SHADOW_SCALE)
        shadow.setAlpha(VOID_HALO_SHADOW_ALPHA)
      }
    }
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
        entry.sprite.setFrame(entry.frames[frameIndex])
      }
      // The last frame fades out linearly, the shadow with it.
      const lastFrameStart = BEAM_FRAME_COUNT - 1
      if (framePosition >= lastFrameStart) {
        const alpha = 1 - (framePosition - lastFrameStart)
        entry.sprite.setAlpha(alpha)
        entry.shadow?.setAlpha(VOID_BEAM_SHADOW_ALPHA * alpha)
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
      const alpha = remaining * remaining * remaining
      entry.image.setAlpha(alpha)
      entry.shadow?.setAlpha(VOID_HALO_SHADOW_ALPHA * alpha)
    }
  }

  // Places the beam from its start along (dx, dy), and its shadow (if any) centred on it.
  private placeBeam(
    entry: BeamEntry,
    startX: number,
    startY: number,
    dx: number,
    dy: number,
    distance: number
  ): void {
    const sprite = entry.sprite
    const angle = Math.atan2(dy, dx)
    sprite.setPosition(startX, startY)
    sprite.setRotation(angle - COLUMN_ROTATION_OFFSET)
    sprite.setScale(BEAM_WIDTH_PX / this.sourceWidth, distance / this.sourceHeight)
    const shadow = entry.shadow
    if (!shadow) return
    shadow.setPosition(startX + dx / 2, startY + dy / 2)
    shadow.setRotation(angle)
    shadow.setScale(
      (distance + VOID_BEAM_SHADOW_EXTRA_LENGTH_PX) / VOID_SHADOW_TEXTURE_SIZE,
      BEAM_SHADOW_SCALE_Y
    )
  }

  // Re-reads the start through the anchor (keeping the last one when it fails) and re-aims the beam
  // (and its shadow) at its fixed end. Too short a beam is hidden with its shadow for this frame
  // only.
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
      entry.shadow?.setVisible(false)
      return
    }
    entry.sprite.setVisible(true)
    entry.shadow?.setVisible(true)
    this.placeBeam(entry, entry.startX, entry.startY, dx, dy, distance)
  }

  /** Hides every beam, halo and shadow (run end, scene shutdown). */
  clear(): void {
    for (let index = this.beamCount - 1; index >= 0; index--) this.releaseBeam(index)
    for (let index = this.haloCount - 1; index >= 0; index--) this.releaseHalo(index)
  }

  private releaseBeam(index: number): void {
    const entry = this.beams[index]
    entry.anchor = null
    entry.sprite.setActive(false)
    entry.sprite.setVisible(false)
    if (entry.shadow) {
      returnShadow(this.beamShadows, entry.shadow)
      entry.shadow = null
    }
    const lastPlaying = this.beamCount - 1
    this.beams[index] = this.beams[lastPlaying]
    this.beams[lastPlaying] = entry
    this.beamCount--
  }

  private releaseHalo(index: number): void {
    const entry = this.halos[index]
    entry.image.setActive(false)
    entry.image.setVisible(false)
    if (entry.shadow) {
      returnShadow(this.haloShadows, entry.shadow)
      entry.shadow = null
    }
    const lastPlaying = this.haloCount - 1
    this.halos[index] = this.halos[lastPlaying]
    this.halos[lastPlaying] = entry
    this.haloCount--
  }
}
