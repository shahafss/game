import type * as Phaser from "phaser"
import { createObstacleField, setArenaState } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import { obstacleShapeCentre } from "@/data/obstacleLayout.rules"
import type { ObstaclePlacement } from "@/data/obstacleLayout.rules"
import { mulColor } from "@/data/stageLayout.rules"
import type { ResolvedStageLook } from "@/data/stageLayout.rules"
import {
  OBSTACLE_DEPTH,
  OBSTACLE_FADE_MS,
  OBSTACLE_SHADOW_ALPHA,
  OBSTACLE_SHADOW_COLOR,
  OBSTACLE_SHADOW_DEPTH,
  OBSTACLE_SHADOW_HEIGHT_SHARE,
  OBSTACLE_SHADOW_WIDTH_SHARE,
} from "@/data/stageLooks.config"
import type { ArenaObstacleLink } from "@/game/systems/ArenaSystem"
import { stagePropsKey } from "@/game/stageArt/stageArtAssets"
import type { LookArt } from "@/types/stageLooks"

// Feature 021 (contracts/obstacles-in-run.md "StageObstacles"; research R8): draws the blocking
// obstacles of a stage and owns their collision field. Everything is built in the constructor and
// destroyed by `destroy()`; nothing is created afterwards (FR-022, Principle V). While a boss arena
// is closed the obstacles inside it stop blocking at once and fade out; the fades are stepped in
// `update` (no tweens), so they freeze with the game (research R6).

// Per obstacle: shown at full alpha, fading out, hidden, or fading in.
const SHOWN = 0
const FADING_OUT = 1
const HIDDEN = 2
const FADING_IN = 3

const SHADOW_TEXTURE_KEY = "stage_obstacle_shadow"
const SHADOW_TEXTURE_SIZE = 64
// The soft ellipse stays solid up to this share of its radius, then fades to transparent.
const SHADOW_SOLID_SHARE = 0.35
const SHADOW_SOLID_COLOR = "rgba(255, 255, 255, 1)"
const SHADOW_EDGE_COLOR = "rgba(255, 255, 255, 0)"
const PIECE_ORIGIN = 0.5

// DEV outlines (T019): a bright line right above the pieces, still under every actor.
const OUTLINE_DEPTH = OBSTACLE_DEPTH + 1
const OUTLINE_LINE_WIDTH = 2
const OUTLINE_COLOR = 0xff2bd6
const OUTLINE_ALPHA = 0.9

export class StageObstacles implements ArenaObstacleLink {
  /** The collision field of the stage's obstacles. */
  readonly field: ObstacleField

  // Every image this system made, destroyed together.
  private readonly images: Phaser.GameObjects.Image[] = []
  // The piece and shadow image of obstacle `index` (the shadow is null when its texture is missing).
  private readonly pieceImages: Phaser.GameObjects.Image[] = []
  private readonly shadowImages: Array<Phaser.GameObjects.Image | null> = []
  // Fade state of every obstacle: a SHOWN..FADING_IN code and its alpha factor (1 = full).
  private readonly fadeState: Uint8Array
  // Scratch point for the DEV outlines, created once.
  private readonly outlineCentre = { x: 0, y: 0 }
  private readonly fadeLevel: Float32Array
  // How many obstacles are fading; update() does nothing at 0.
  private fadingCount = 0
  // Kept for the DEV outlines.
  private readonly scene: Phaser.Scene
  private readonly art: LookArt
  private readonly layout: readonly ObstaclePlacement[]
  // DEV only: the outline layer, made when first turned on, and whether it is shown.
  private outlines: Phaser.GameObjects.Graphics | null = null
  private outlinesVisible = false

  constructor(
    scene: Phaser.Scene,
    look: ResolvedStageLook,
    art: LookArt,
    layout: readonly ObstaclePlacement[]
  ) {
    this.scene = scene
    this.art = art
    this.layout = layout
    this.field = createObstacleField(layout, art.obstacles)
    this.fadeState = new Uint8Array(layout.length)
    this.fadeLevel = new Float32Array(layout.length).fill(1)
    const hasShadow = ensureShadowTexture(scene)
    const propsKey = stagePropsKey(look.lookId)
    const pieceTint = mulColor(art.propTint, look.tier.tint)
    const centre = { x: 0, y: 0 }

    if (hasShadow) {
      for (const placement of layout) {
        const piece = art.obstacles[placement.pieceIndex]
        obstacleShapeCentre(placement, piece, centre)
        const shadowWidth = 2 * piece.shape.halfWidth
        const shadow = scene.add.image(centre.x, centre.y, SHADOW_TEXTURE_KEY)
        shadow.setDepth(OBSTACLE_SHADOW_DEPTH)
        shadow.setTint(OBSTACLE_SHADOW_COLOR)
        shadow.setAlpha(OBSTACLE_SHADOW_ALPHA)
        shadow.setDisplaySize(
          shadowWidth * OBSTACLE_SHADOW_WIDTH_SHARE,
          shadowWidth * OBSTACLE_SHADOW_HEIGHT_SHARE
        )
        this.images.push(shadow)
        this.shadowImages.push(shadow)
      }
    } else {
      for (let index = 0; index < layout.length; index++) this.shadowImages.push(null)
    }
    for (const placement of layout) {
      const piece = art.obstacles[placement.pieceIndex]
      const image = scene.add.image(placement.x, placement.y, propsKey, piece.frame)
      image.setOrigin(PIECE_ORIGIN, PIECE_ORIGIN)
      image.setFlipX(placement.flipX)
      image.setTint(pieceTint)
      image.setDepth(OBSTACLE_DEPTH)
      this.images.push(image)
      this.pieceImages.push(image)
    }
  }

  /**
   * Per-frame step: moves every running fade by `deltaMs`. Allocation-free; does nothing when no
   * fade is running.
   */
  update(deltaMs: number): void {
    if (this.fadingCount === 0) return
    const step = deltaMs / OBSTACLE_FADE_MS
    for (let index = 0; index < this.fadeState.length; index++) {
      const state = this.fadeState[index]
      if (state === FADING_OUT) {
        const level = Math.max(0, this.fadeLevel[index] - step)
        this.applyLevel(index, level)
        if (level === 0) this.finishFade(index, HIDDEN, false)
      } else if (state === FADING_IN) {
        const level = Math.min(1, this.fadeLevel[index] + step)
        this.applyLevel(index, level)
        if (level === 1) this.finishFade(index, SHOWN, true)
      }
    }
  }

  /**
   * A boss arena closed: every obstacle overlapping its circle stops blocking at once and fades
   * out (`instant`: is hidden at once, for a resumed fight). Obstacles outside the circle never
   * change. Allocation-free.
   */
  closeArena(cx: number, cy: number, radius: number, instant: boolean): void {
    setArenaState(this.field, true, cx, cy, radius)
    this.redrawOutlines()
    for (let index = 0; index < this.fadeState.length; index++) {
      if (this.field.active[index] !== 0) continue
      const state = this.fadeState[index]
      if (state !== SHOWN && state !== FADING_IN) continue
      if (instant) {
        if (state === FADING_IN) this.fadingCount--
        this.applyLevel(index, 0)
        this.finishFade(index, HIDDEN, false, false)
      } else {
        if (state === SHOWN) this.fadingCount++
        this.fadeState[index] = FADING_OUT
      }
    }
  }

  /**
   * The arena opened: every obstacle it had faded blocks again at once, is shown and fades back to
   * full. Returns true when any came back. Allocation-free.
   */
  openArena(): boolean {
    let returned = 0
    for (let index = 0; index < this.fadeState.length; index++) {
      if (this.field.active[index] !== 0) continue
      this.field.active[index] = 1
      returned++
      const state = this.fadeState[index]
      if (state === HIDDEN) {
        this.setVisible(index, true)
        this.fadingCount++
      }
      // A fade-out in progress carries on from its current alpha, now upwards.
      this.fadeState[index] = FADING_IN
    }
    this.redrawOutlines()
    return returned > 0
  }

  /**
   * DEV only: shows or hides an outline of every active blocking shape, for tuning the shapes by
   * eye. The Graphics is made the first time it is turned on; hiding keeps it.
   */
  setShapeOutlines(visible: boolean): void {
    this.outlinesVisible = visible
    if (visible && this.outlines === null) {
      this.outlines = this.scene.add.graphics()
      this.outlines.setDepth(OUTLINE_DEPTH)
    }
    if (this.outlines === null) return
    this.outlines.setVisible(visible)
    if (visible) this.redrawOutlines()
  }

  /** Destroys every image this system made. Safe to call again. */
  destroy(): void {
    for (const image of this.images) image.destroy()
    this.outlines?.destroy()
    this.outlines = null
    this.outlinesVisible = false
    this.images.length = 0
    this.pieceImages.length = 0
    this.shadowImages.length = 0
    this.fadeState.fill(SHOWN)
    this.fadingCount = 0
  }

  // Strokes every active shape again; only while the DEV outlines are shown.
  private redrawOutlines(): void {
    const outlines = this.outlines
    if (outlines === null || !this.outlinesVisible) return
    outlines.clear()
    outlines.lineStyle(OUTLINE_LINE_WIDTH, OUTLINE_COLOR, OUTLINE_ALPHA)
    const centre = this.outlineCentre
    for (let index = 0; index < this.layout.length; index++) {
      if (this.field.active[index] === 0) continue
      const placement = this.layout[index]
      const { shape } = this.art.obstacles[placement.pieceIndex]
      obstacleShapeCentre(placement, this.art.obstacles[placement.pieceIndex], centre)
      outlines.strokeRoundedRect(
        centre.x - shape.halfWidth,
        centre.y - shape.halfHeight,
        2 * shape.halfWidth,
        2 * shape.halfHeight,
        shape.cornerRadius
      )
    }
  }

  // The alpha of obstacle `index`: the piece at `level`, its shadow at `level` x the shadow alpha.
  private applyLevel(index: number, level: number): void {
    this.fadeLevel[index] = level
    this.pieceImages[index]?.setAlpha(level)
    this.shadowImages[index]?.setAlpha(level * OBSTACLE_SHADOW_ALPHA)
  }

  private setVisible(index: number, visible: boolean): void {
    this.pieceImages[index]?.setVisible(visible)
    this.shadowImages[index]?.setVisible(visible)
  }

  // A fade ended (or an instant hide): `visible` is what the images show afterwards.
  private finishFade(index: number, state: number, visible: boolean, wasFading = true): void {
    this.fadeState[index] = state
    this.setVisible(index, visible)
    if (wasFading) this.fadingCount--
  }
}

/** Draws the shared shadow texture once per game; false when it is missing and cannot be made. */
const ensureShadowTexture = (scene: Phaser.Scene): boolean => {
  if (scene.textures.exists(SHADOW_TEXTURE_KEY)) return true
  const canvas = scene.textures.createCanvas(
    SHADOW_TEXTURE_KEY,
    SHADOW_TEXTURE_SIZE,
    SHADOW_TEXTURE_SIZE
  )
  if (canvas === null) return false
  const centre = SHADOW_TEXTURE_SIZE / 2
  const gradient = canvas.context.createRadialGradient(centre, centre, 0, centre, centre, centre)
  gradient.addColorStop(0, SHADOW_SOLID_COLOR)
  gradient.addColorStop(SHADOW_SOLID_SHARE, SHADOW_SOLID_COLOR)
  gradient.addColorStop(1, SHADOW_EDGE_COLOR)
  canvas.context.fillStyle = gradient
  canvas.context.fillRect(0, 0, SHADOW_TEXTURE_SIZE, SHADOW_TEXTURE_SIZE)
  canvas.refresh()
  return true
}
