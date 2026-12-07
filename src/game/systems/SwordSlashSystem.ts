import type * as Phaser from "phaser"
import { SLASH_FRAMES, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import {
  INFERNO_EMBER_TEXTURE_KEY,
  INFERNO_EMBER_TEXTURE_RADIUS_PX,
  INFERNO_SHADOW_TEXTURE_KEY,
  INFERNO_SLASH_TEXTURE_KEY,
  ensureInfernoSlashTextures,
} from "@/game/effects/infernoSlashTextures"
import {
  INFERNO_EMBER_DEPTH,
  INFERNO_EMBER_FADE_MS,
  INFERNO_EMBER_MAX_DISTANCE_SHARE,
  INFERNO_EMBER_MAX_RADIUS_PX,
  INFERNO_EMBER_MIN_DISTANCE_SHARE,
  INFERNO_EMBER_MIN_RADIUS_PX,
  INFERNO_EMBERS_PER_SLASH,
  INFERNO_EMBER_STAGGER_MS,
  INFERNO_SHADOW_ALPHA,
  INFERNO_SHADOW_DEPTH,
  INFERNO_SHADOW_DIAMETER_SCALE,
  INFERNO_SHADOW_TEXTURE_SIZE,
  SLASH_DEPTH,
  SLASH_FPS,
  SLASH_FRAME_COUNT,
  SLASH_ORIGIN_X,
  SLASH_ORIGIN_Y,
  SLASH_POOL_SIZE,
} from "@/data/effectArt.config"
import { SWORD_SLASH_TIMING } from "@/data/heroArt.config"
import {
  swordSlashPoolSizes,
  type SlashLook,
  type SwordSlashPoolSizes,
} from "@/data/basicAttackCards.config"
import { writeSlashPlacement, type SlashPlacement } from "@/data/swordSlash.rules"
import type { Facing } from "@/types/heroArt"
import type { SwordSlashEffects } from "@/game/systems/attacks/AttackStrategy"

// Feature 023 T008 (contracts/sword-slash.md "SwordSlashSystem", research R3, R5): the fire slash
// of the sword's basic attack. A fixed pool is built once in the constructor (the only place that
// creates game objects); play, update and clear allocate nothing (Principle V). Frames are stepped
// here on the delta RunScene passes, not by Phaser animations or tweens, so the slash pauses and
// slows down with the game (the pattern of HitSparkSystem). A slash stays hidden for the sword
// swing's wind-up, then plays all its frames while following the hero.
//
// Feature 040 Revision 2 (spec FR-019a, research R20): a play's look picks its art. An "inferno"
// play (Trinity Slash) shows the recoloured `slash_inferno` frames (same frame names, size and
// placement as the atlas's), 12 gold ember sparks inside the slash's wedge and one dark-red ground
// shadow; a plain play shows today's atlas frames alone. A reused entry switches its texture when
// the look changes, so it never keeps the other look. The embers and the shadow come from fixed
// pools, belong to the slash entry while it plays (they follow the hero with it, their clocks start
// when it shows) and go back when it ends or on clear(), so they need no RunScene site of their
// own. Only an instance built with ember or shadow pools (a Cleave run) builds the inferno
// textures; without the inferno frames (no canvas, unreadable pixels) an inferno play is plain and
// no ember or shadow image is built.

const SLASH_DURATION_MS = (SLASH_FRAME_COUNT * 1000) / SLASH_FPS
// Ember i appears i × this after the slash shows.
const EMBER_STAGGER_STEP_MS = INFERNO_EMBER_STAGGER_MS / INFERNO_EMBERS_PER_SLASH
const EMBER_DISTANCE_SHARE_SPAN =
  INFERNO_EMBER_MAX_DISTANCE_SHARE - INFERNO_EMBER_MIN_DISTANCE_SHARE
const EMBER_RADIUS_SPAN_PX = INFERNO_EMBER_MAX_RADIUS_PX - INFERNO_EMBER_MIN_RADIUS_PX
const DEG_TO_RAD = Math.PI / 180

// What the slash follows: the hero's container. Read again on every update.
interface SlashAnchor {
  readonly x: number
  readonly y: number
}

interface SlashEntry {
  readonly sprite: Phaser.GameObjects.Sprite
  anchor: SlashAnchor | null
  // Negative while the slash waits for the sword's slash to start; 0 when it is shown.
  elapsedMs: number
  // The last frame set (-1 until the first frame is set when the slash shows).
  frameIndex: number
  // True while the sprite's texture is the inferno frames (false: the effects atlas).
  showsInferno: boolean
  // The embers this slash holds, in appearance order: slots [0, emberCount) are valid. Each
  // ember's offset from the anchor is in the same slot of emberOffsetX / emberOffsetY. Filled
  // once in the constructor, only overwritten afterwards.
  readonly embers: Phaser.GameObjects.Image[]
  readonly emberOffsetX: number[]
  readonly emberOffsetY: number[]
  emberCount: number
  // The ground shadow of an inferno slash; null for a plain slash or when the pool was full.
  shadow: Phaser.GameObjects.Image | null
}

/**
 * A fixed pool of images. Slots [0, free) hold the free ones; a playing slash holds the ones it
 * took and gives them back when it ends (no allocation either way).
 */
interface ImageStack {
  readonly images: Phaser.GameObjects.Image[]
  free: number
}

const createImageStack = (
  scene: Phaser.Scene,
  size: number,
  textureKey: string,
  depth: number
): ImageStack => {
  const images = new Array<Phaser.GameObjects.Image>(size)
  for (let index = 0; index < size; index++) {
    const image = scene.add.image(0, 0, textureKey)
    image.setDepth(depth)
    image.setActive(false)
    image.setVisible(false)
    images[index] = image
  }
  return { images, free: size }
}

/** A free image, active but still hidden; null when the pool is full (only it is skipped). */
const takeImage = (stack: ImageStack): Phaser.GameObjects.Image | null => {
  if (stack.free === 0) return null
  stack.free--
  const image = stack.images[stack.free]
  image.setActive(true)
  image.setVisible(false)
  return image
}

const returnImage = (stack: ImageStack, image: Phaser.GameObjects.Image): void => {
  image.setActive(false)
  image.setVisible(false)
  stack.images[stack.free] = image
  stack.free++
}

export class SwordSlashSystem implements SwordSlashEffects {
  // Slots [0, playingCount) are playing, the rest are free. Releasing swaps the entry with the last
  // playing one (no extra lists, no allocation).
  private readonly slashes: SlashEntry[]
  private playingCount = 0
  // The Trinity Slash embers and ground shadows (empty for most instances).
  private readonly embers: ImageStack
  private readonly shadows: ImageStack
  // True when the inferno frames exist, so an inferno play can show its look.
  private readonly infernoArtReady: boolean
  // The frame's source width in texture pixels, read once (the inferno frames have the same).
  private readonly sourceWidth: number
  // Scratch for the placement rule, created once.
  private readonly placement: SlashPlacement = { rotation: 0, scaleX: 0, scaleY: 0 }

  constructor(scene: Phaser.Scene, pools: SwordSlashPoolSizes = swordSlashPoolSizes(null)) {
    // Only an instance with ember or shadow pools shows Trinity Slash, so only it builds the
    // inferno textures (once per game: a later run's instance finds them).
    const showsTrinitySlash = pools.embers > 0 || pools.shadows > 0
    this.infernoArtReady = showsTrinitySlash && ensureInfernoSlashTextures(scene)

    this.sourceWidth = scene.textures.getFrame(EFFECTS_ATLAS_KEY, SLASH_FRAMES[0]).realWidth

    this.slashes = new Array<SlashEntry>(SLASH_POOL_SIZE)
    for (let index = 0; index < SLASH_POOL_SIZE; index++) {
      const sprite = scene.add.sprite(0, 0, EFFECTS_ATLAS_KEY, SLASH_FRAMES[0])
      sprite.setOrigin(SLASH_ORIGIN_X, SLASH_ORIGIN_Y)
      sprite.setDepth(SLASH_DEPTH)
      sprite.setActive(false)
      sprite.setVisible(false)
      this.slashes[index] = {
        sprite,
        anchor: null,
        elapsedMs: 0,
        frameIndex: -1,
        showsInferno: false,
        embers: new Array<Phaser.GameObjects.Image>(INFERNO_EMBERS_PER_SLASH),
        emberOffsetX: new Array<number>(INFERNO_EMBERS_PER_SLASH).fill(0),
        emberOffsetY: new Array<number>(INFERNO_EMBERS_PER_SLASH).fill(0),
        emberCount: 0,
        shadow: null,
      }
    }

    // Without the inferno frames no play can show embers or a shadow, so none are built
    const emberPoolSize = this.infernoArtReady ? pools.embers : 0
    const shadowPoolSize = this.infernoArtReady ? pools.shadows : 0
    this.embers = createImageStack(
      scene,
      emberPoolSize,
      INFERNO_EMBER_TEXTURE_KEY,
      INFERNO_EMBER_DEPTH
    )
    this.shadows = createImageStack(
      scene,
      shadowPoolSize,
      INFERNO_SHADOW_TEXTURE_KEY,
      INFERNO_SHADOW_DEPTH
    )
  }

  /** One fire slash for a sword attack. False when the pool is full (skipped). */
  play(
    anchor: SlashAnchor,
    aimX: number,
    aimY: number,
    facing: Facing,
    range: number,
    arcDeg: number,
    look?: SlashLook
  ): boolean {
    if (this.playingCount >= this.slashes.length) return false

    const entry = this.slashes[this.playingCount]
    this.playingCount++
    writeSlashPlacement(aimX, aimY, facing, range, arcDeg, this.sourceWidth, this.placement)
    entry.anchor = anchor
    entry.elapsedMs = -SWORD_SLASH_TIMING.windUpMs
    entry.frameIndex = -1
    const sprite = entry.sprite
    const showsInferno = look === "inferno" && this.infernoArtReady
    if (entry.showsInferno !== showsInferno) {
      entry.showsInferno = showsInferno
      // Both textures name their frames as the atlas does (`slash/N`)
      sprite.setTexture(
        showsInferno ? INFERNO_SLASH_TEXTURE_KEY : EFFECTS_ATLAS_KEY,
        SLASH_FRAMES[0]
      )
    }
    sprite.setRotation(this.placement.rotation)
    sprite.setScale(this.placement.scaleX, this.placement.scaleY)
    sprite.setFrame(SLASH_FRAMES[0])
    sprite.setPosition(anchor.x, anchor.y)
    sprite.setActive(true)
    sprite.setVisible(false)
    if (showsInferno) this.takeInfernoVisuals(entry, anchor, aimX, aimY, range, arcDeg)
    return true
  }

  /** Advances every playing slash by `deltaMs`. A zero delta changes nothing. */
  update(deltaMs: number): void {
    if (deltaMs <= 0) return

    // Backwards, so a swap-remove only moves an entry that was already updated this frame.
    for (let index = this.playingCount - 1; index >= 0; index--) {
      const entry = this.slashes[index]
      entry.elapsedMs += deltaMs
      if (entry.elapsedMs >= SLASH_DURATION_MS) {
        this.release(index)
        continue
      }
      // Still waiting for the sword's slash to start.
      if (entry.elapsedMs < 0) continue

      const sprite = entry.sprite
      const anchor = entry.anchor
      if (anchor !== null) sprite.setPosition(anchor.x, anchor.y)
      if (!sprite.visible) sprite.setVisible(true)
      const frameIndex = Math.floor((entry.elapsedMs * SLASH_FPS) / 1000)
      if (frameIndex !== entry.frameIndex) {
        entry.frameIndex = frameIndex
        sprite.setFrame(SLASH_FRAMES[frameIndex])
      }
      if (entry.showsInferno) this.updateInfernoVisuals(entry, sprite.x, sprite.y)
    }
  }

  /** Hides every slash, ember and shadow and drops the anchors (run end, scene shutdown). */
  clear(): void {
    for (let index = this.playingCount - 1; index >= 0; index--) this.release(index)
  }

  /**
   * The embers and the shadow of an inferno slash, taken hidden (they show with the slash). Each
   * ember gets a visual-only random angle inside the slash's wedge (aim ± arcDeg / 2), a random
   * distance from the hero (0.55-1.05 × reach) and a random star radius (5-10 px); only the look is
   * random, so nothing draws from the run's seeded streams. A full pool skips only what it cannot
   * give.
   */
  private takeInfernoVisuals(
    entry: SlashEntry,
    anchor: SlashAnchor,
    aimX: number,
    aimY: number,
    range: number,
    arcDeg: number
  ): void {
    const aimAngle = Math.atan2(aimY, aimX)
    const halfArcRad = (arcDeg / 2) * DEG_TO_RAD
    for (let emberIndex = 0; emberIndex < INFERNO_EMBERS_PER_SLASH; emberIndex++) {
      const ember = takeImage(this.embers)
      if (ember === null) break
      const angleRoll = Math.random() // visual-only random
      const distanceRoll = Math.random() // visual-only random
      const sizeRoll = Math.random() // visual-only random
      const angle = aimAngle + (angleRoll * 2 - 1) * halfArcRad
      const distance =
        range * (INFERNO_EMBER_MIN_DISTANCE_SHARE + distanceRoll * EMBER_DISTANCE_SHARE_SPAN)
      const offsetX = Math.cos(angle) * distance
      const offsetY = Math.sin(angle) * distance
      const radius = INFERNO_EMBER_MIN_RADIUS_PX + sizeRoll * EMBER_RADIUS_SPAN_PX
      entry.embers[emberIndex] = ember
      entry.emberOffsetX[emberIndex] = offsetX
      entry.emberOffsetY[emberIndex] = offsetY
      entry.emberCount++
      ember.setPosition(anchor.x + offsetX, anchor.y + offsetY)
      ember.setScale(radius / INFERNO_EMBER_TEXTURE_RADIUS_PX)
      ember.setAlpha(1)
    }

    const shadow = takeImage(this.shadows)
    entry.shadow = shadow
    if (shadow === null) return
    shadow.setPosition(anchor.x, anchor.y)
    shadow.setScale((INFERNO_SHADOW_DIAMETER_SCALE * range) / INFERNO_SHADOW_TEXTURE_SIZE)
    shadow.setAlpha(INFERNO_SHADOW_ALPHA)
  }

  /**
   * Moves the embers and the shadow of a shown inferno slash to the hero (`anchorX`, `anchorY`).
   * Ember i shows from i / 12 × 150 ms after the slash showed and fades from 1 to 0 over 150 ms,
   * then hides, so the last one is gone (287.5 ms) before the slash ends (300 ms). The shadow
   * fades from 0.18 to 0 over the slash's play.
   */
  private updateInfernoVisuals(entry: SlashEntry, anchorX: number, anchorY: number): void {
    const shownMs = entry.elapsedMs
    const shadow = entry.shadow
    if (shadow !== null) {
      shadow.setPosition(anchorX, anchorY)
      shadow.setAlpha(INFERNO_SHADOW_ALPHA * (1 - shownMs / SLASH_DURATION_MS))
      if (!shadow.visible) shadow.setVisible(true)
    }

    for (let emberIndex = 0; emberIndex < entry.emberCount; emberIndex++) {
      const ember = entry.embers[emberIndex]
      const emberAgeMs = shownMs - emberIndex * EMBER_STAGGER_STEP_MS
      // Not yet due
      if (emberAgeMs < 0) continue
      if (emberAgeMs >= INFERNO_EMBER_FADE_MS) {
        if (ember.visible) {
          ember.setAlpha(0)
          ember.setVisible(false)
        }
        continue
      }
      ember.setPosition(
        anchorX + entry.emberOffsetX[emberIndex],
        anchorY + entry.emberOffsetY[emberIndex]
      )
      ember.setAlpha(1 - emberAgeMs / INFERNO_EMBER_FADE_MS)
      if (!ember.visible) ember.setVisible(true)
    }
  }

  private release(index: number): void {
    const entry = this.slashes[index]
    entry.sprite.setActive(false)
    entry.sprite.setVisible(false)
    entry.anchor = null
    for (let emberIndex = 0; emberIndex < entry.emberCount; emberIndex++) {
      returnImage(this.embers, entry.embers[emberIndex])
    }
    entry.emberCount = 0
    if (entry.shadow !== null) {
      returnImage(this.shadows, entry.shadow)
      entry.shadow = null
    }
    const lastPlaying = this.playingCount - 1
    this.slashes[index] = this.slashes[lastPlaying]
    this.slashes[lastPlaying] = entry
    this.playingCount--
  }
}
