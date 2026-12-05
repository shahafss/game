import * as Phaser from "phaser"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import { buildObstacleLayout } from "@/data/obstacleLayout.rules"
import type { ObstaclePlacement } from "@/data/obstacleLayout.rules"
import { deriveSeed } from "@/data/rng"
import { buildPropBoxes, buildPropLayout, mulColor } from "@/data/stageLayout.rules"
import type { FrameSizes, ResolvedStageLook } from "@/data/stageLayout.rules"
import {
  EDGE_DEPTH,
  LAYOUT_BASE_SEED,
  PARTICLE_POOL_MAX,
  PARTICLE_TUNING,
  PROP_DEPTH,
  VIGNETTE_DEPTH,
} from "@/data/stageLooks.config"
import { WORLD_MAX_PX, WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"
import { stageEdgeKey, stageGroundKey, stagePropsKey } from "@/game/stageArt/stageArtAssets"
import { AmbientParticles } from "@/game/systems/AmbientParticles"
import type { ArenaObstacleLink } from "@/game/systems/ArenaSystem"
import { EdgeTorches } from "@/game/systems/EdgeTorches"
import { StageObstacles } from "@/game/systems/StageObstacles"
import type { LookArt } from "@/types/stageLooks"

// Feature 020 (contracts/stage-look-system.md "StageLookSystem"): draws the ground of a run.
// - Art path (T010-T012): the look's tiled ground, the four-sided edge band just outside the field,
//   the props in one GPU layer, the drifting pollen and the vignette.
// - Feature 021: a look with obstacles also draws them (StageObstacles) and exposes their collision
//   field; the obstacle layout is built once and shared by the props and the obstacles.
// - Feature 022: every look has art. The look's particle kind drives the specks, and the crypt also
//   draws its wall torches (EdgeTorches) on the edge band.
// - Fallback path (T009): a look without art (and the cold boot, and a look whose textures failed
//   to load) gets today's stone ground and border, moved here unchanged from RunScene.
// The objects are built once in the constructor and destroyed by `destroy()`; nothing is created
// afterwards (Principle V, FR-020).

const WORLD_MIN = WORLD_MIN_PX
const WORLD_MAX = WORLD_MAX_PX
const WORLD_SIZE = WORLD_SIZE_PX

const TILE_SIZE = 64
const TILE_TEXTURE_KEY = "tile_stone"
const GROUND_DEPTH = -100
const QUARTER_TURN = Math.PI / 2

const VIGNETTE_TEXTURE_KEY = "stage_vignette"
const VIGNETTE_TEXTURE_SIZE = 256
// The gradient stays clear up to this share of the way to the corners, then fades to opaque.
const VIGNETTE_CLEAR_SHARE = 0.45
const VIGNETTE_CLEAR_COLOR = "rgba(255, 255, 255, 0)"
const VIGNETTE_EDGE_COLOR = "rgba(255, 255, 255, 1)"

// Fields of a prop's GPU-layer member that never change (Phaser 4.0.0 has no single `tint` field,
// so the four corner tints and the tint blend are set per placement from the look).
const PROP_ORIGIN = 0.5
const PROP_TINT_BLEND = 1
const PROP_SCROLL_FACTOR = 1

const COLOR_BORDER = 0x6b5e4b
const COLOR_BORDER_RIM = 0xe0b45a
const BORDER_THICKNESS = 32
const BORDER_DEPTH = -50

export class StageLookSystem {
  /** How far the camera may see past the field: the edge width with art, 0 for the fallback. */
  readonly cameraMargin: number
  /** False when the fallback is drawn. */
  readonly usesArt: boolean
  /** Feature 021: the collision field of the stage's obstacles; null on the fallback and with none. */
  readonly obstacles: ObstacleField | null
  /** Feature 021: the obstacles as the arena's link (fade on close, back on open); null with none. */
  readonly arenaLink: ArenaObstacleLink | null

  /**
   * Feature 043 (research R9): one box per prop as [centreX, centreY, halfWidth, halfHeight], built once
   * per run for the heal placement. Empty for the fallback look and when there are no props.
   */
  get propBoxes(): Float32Array {
    return this.propBoxData
  }

  private propBoxData: Float32Array = new Float32Array(0)
  private readonly scene: Phaser.Scene
  private obstacleDrawing: StageObstacles | null = null
  private torches: EdgeTorches | null = null
  private pollen: AmbientParticles | null = null
  private vignette: Phaser.GameObjects.Image | null = null
  // The camera size the vignette was last fitted to.
  private vignetteWidth = 0
  private vignetteHeight = 0
  // Every display object this system made, destroyed together.
  private readonly objects: Phaser.GameObjects.GameObject[] = []

  constructor(scene: Phaser.Scene, look: ResolvedStageLook, stageNumber: number) {
    this.scene = scene
    const art = look.art !== null && hasArtTextures(scene, look) ? look.art : null
    this.usesArt = art !== null
    this.cameraMargin = art !== null ? art.edgeWidthPx : 0
    if (art !== null) {
      this.buildArtGround(look, art)
      this.buildTorches(look, art)
      const obstacleLayout = buildObstacleLayout(stageNumber, look.lookId, art)
      this.buildProps(look, art, stageNumber, obstacleLayout)
      this.obstacleDrawing =
        obstacleLayout.length > 0 ? new StageObstacles(scene, look, art, obstacleLayout) : null
      this.buildPollen(look, art, stageNumber)
      this.buildVignette(look, art)
    } else {
      this.buildTileTexture()
      this.buildBackground()
      this.buildWorldBorder()
    }
    this.obstacles = this.obstacleDrawing?.field ?? null
    this.arenaLink = this.obstacleDrawing
  }

  /**
   * Per-frame step: flickers the torches, drifts the particles and refits the vignette when the
   * camera size changed.
   */
  update(deltaMs: number): void {
    this.obstacleDrawing?.update(deltaMs)
    this.torches?.update(deltaMs)
    if (this.pollen === null) return
    const camera = this.scene.cameras.main
    this.pollen.update(deltaMs, camera)
    if (
      this.vignette !== null &&
      (camera.width !== this.vignetteWidth || camera.height !== this.vignetteHeight)
    ) {
      this.fitVignette(this.vignette, camera.width, camera.height)
    }
  }

  /** DEV only (feature 021): shows or hides the outlines of the blocking shapes. No-op without obstacles. */
  setShapeOutlines(visible: boolean): void {
    this.obstacleDrawing?.setShapeOutlines(visible)
  }

  /** Destroys every object this system made. Safe to call again. */
  destroy(): void {
    for (const object of this.objects) object.destroy()
    this.objects.length = 0
    this.obstacleDrawing?.destroy()
    this.obstacleDrawing = null
    this.torches?.destroy()
    this.torches = null
    this.pollen?.destroy()
    this.pollen = null
    this.vignette = null
  }

  // ─── Art path: the look's ground and edge ────────────────────────────────

  private buildArtGround(look: ResolvedStageLook, art: LookArt): void {
    const tint = mulColor(art.groundTint, look.tier.tint)

    const ground = this.scene.add.tileSprite(
      0,
      0,
      WORLD_SIZE,
      WORLD_SIZE,
      stageGroundKey(look.lookId)
    )
    ground.setOrigin(0.5, 0.5)
    ground.setDepth(GROUND_DEPTH)
    ground.setTint(tint)
    this.objects.push(ground)

    // The band is drawn edgeWidthPx thick whatever the image height: one uniform scale on both
    // axes keeps the cobbles' proportions (research R5).
    const edgeKey = stageEdgeKey(look.lookId)
    const width = art.edgeWidthPx
    const tileScale = width / this.scene.textures.getFrame(edgeKey).realHeight
    const reach = WORLD_MAX + width / 2
    const corners = WORLD_SIZE + 2 * width
    // Each strip is built as length x width and rotated about its centre so the band's lip (the
    // image's top edge) faces the field. Phaser rotation is clockwise with y down.
    this.buildEdgeStrip(edgeKey, 0, reach, corners, width, 0, tileScale, tint)
    this.buildEdgeStrip(edgeKey, 0, -reach, corners, width, Math.PI, tileScale, tint)
    this.buildEdgeStrip(edgeKey, -reach, 0, WORLD_SIZE, width, QUARTER_TURN, tileScale, tint)
    this.buildEdgeStrip(edgeKey, reach, 0, WORLD_SIZE, width, -QUARTER_TURN, tileScale, tint)
  }

  private buildEdgeStrip(
    edgeKey: string,
    centreX: number,
    centreY: number,
    length: number,
    width: number,
    rotation: number,
    tileScale: number,
    tint: number
  ): void {
    const strip = this.scene.add.tileSprite(centreX, centreY, length, width, edgeKey)
    strip.setDepth(EDGE_DEPTH)
    strip.setRotation(rotation)
    strip.setTileScale(tileScale, tileScale)
    strip.setTint(tint)
    this.objects.push(strip)
  }

  /** Feature 022: the crypt's wall torches, drawn on the edge band; every other look has none. */
  private buildTorches(look: ResolvedStageLook, art: LookArt): void {
    if (art.edgeTorches === null) return
    this.torches = new EdgeTorches(
      this.scene,
      stagePropsKey(look.lookId),
      art,
      art.edgeTorches,
      mulColor(art.propTint, look.tier.tint)
    )
  }

  // ─── Art path: props, pollen and vignette ────────────────────────────────

  /**
   * The props are one SpriteGPULayer filled here once and never changed: no per-prop CPU work per
   * frame, and off-screen props fill no pixels (FR-020; research R4). One member object is reused
   * for every placement. A prop has no physics body.
   */
  private buildProps(
    look: ResolvedStageLook,
    art: LookArt,
    stageNumber: number,
    obstacleLayout: readonly ObstaclePlacement[]
  ): void {
    // Feature 021 (FR-018): the props keep clear of the obstacles.
    const frameSizes = this.readFrameSizes(look, art)
    const placements = buildPropLayout(stageNumber, look.lookId, art, obstacleLayout, frameSizes)
    if (placements.length === 0) return
    this.propBoxData = buildPropBoxes(placements, art, frameSizes)

    const layer = this.scene.add.spriteGPULayer(stagePropsKey(look.lookId), placements.length)
    layer.setDepth(PROP_DEPTH)
    this.objects.push(layer)

    const tint = mulColor(art.propTint, look.tier.tint)
    const member: Partial<Phaser.Types.GameObjects.SpriteGPULayer.Member> = {
      rotation: 0,
      scaleY: 1,
      alpha: 1,
      originX: PROP_ORIGIN,
      originY: PROP_ORIGIN,
      tintMode: Phaser.TintModes.MULTIPLY,
      tintBlend: PROP_TINT_BLEND,
      tintTopLeft: tint,
      tintTopRight: tint,
      tintBottomLeft: tint,
      tintBottomRight: tint,
      scrollFactorX: PROP_SCROLL_FACTOR,
      scrollFactorY: PROP_SCROLL_FACTOR,
    }
    for (const placement of placements) {
      member.x = placement.x
      member.y = placement.y
      member.frame = art.props[placement.pieceIndex].frame
      member.scaleX = placement.flipX ? -1 : 1
      layer.addMember(member)
    }
  }

  /** The drawn size of every prop and obstacle frame, read from the loaded props texture. */
  private readFrameSizes(look: ResolvedStageLook, art: LookArt): FrameSizes {
    const textureKey = stagePropsKey(look.lookId)
    const sizes: Record<string, { w: number; h: number }> = {}
    const frames = [
      ...art.props.map((piece) => piece.frame),
      ...art.obstacles.map((piece) => piece.frame),
      ...(art.edgeTorches === null
        ? []
        : [art.edgeTorches.handleFrame, ...art.edgeTorches.fireFrames]),
    ]
    for (const frame of frames) {
      const textureFrame = this.scene.textures.getFrame(textureKey, frame) as
        | Phaser.Textures.Frame
        | null
        | undefined
      if (textureFrame === null || textureFrame === undefined) {
        throw new Error(`The props atlas "${textureKey}" has no frame "${frame}"`)
      }
      sizes[frame] = { w: textureFrame.realWidth, h: textureFrame.realHeight }
    }
    return sizes
  }

  private buildPollen(look: ResolvedStageLook, art: LookArt, stageNumber: number): void {
    const count = Math.min(PARTICLE_POOL_MAX, art.particleCount)
    const seed = deriveSeed(LAYOUT_BASE_SEED, `pollen:${look.lookId}:${stageNumber}`)
    this.pollen = new AmbientParticles(
      this.scene,
      count,
      art.particleColor,
      seed,
      PARTICLE_TUNING[art.particleKind]
    )
  }

  /** One screen-fixed image over the view on a radial gradient: clear centre, dark corners. */
  private buildVignette(look: ResolvedStageLook, art: LookArt): void {
    if (!this.scene.textures.exists(VIGNETTE_TEXTURE_KEY)) this.buildVignetteTexture()
    const vignette = this.scene.add.image(0, 0, VIGNETTE_TEXTURE_KEY)
    vignette.setOrigin(0, 0)
    vignette.setScrollFactor(0)
    vignette.setDepth(VIGNETTE_DEPTH)
    vignette.setTint(art.vignetteColor)
    vignette.setAlpha(look.tier.vignetteAlpha)
    const camera = this.scene.cameras.main
    this.fitVignette(vignette, camera.width, camera.height)
    this.vignette = vignette
    this.objects.push(vignette)
  }

  private fitVignette(vignette: Phaser.GameObjects.Image, width: number, height: number): void {
    vignette.setDisplaySize(width, height)
    this.vignetteWidth = width
    this.vignetteHeight = height
  }

  private buildVignetteTexture(): void {
    const canvas = this.scene.textures.createCanvas(
      VIGNETTE_TEXTURE_KEY,
      VIGNETTE_TEXTURE_SIZE,
      VIGNETTE_TEXTURE_SIZE
    )
    if (canvas === null) return
    const centre = VIGNETTE_TEXTURE_SIZE / 2
    const gradient = canvas.context.createRadialGradient(
      centre,
      centre,
      0,
      centre,
      centre,
      Math.hypot(centre, centre)
    )
    gradient.addColorStop(0, VIGNETTE_CLEAR_COLOR)
    gradient.addColorStop(VIGNETTE_CLEAR_SHARE, VIGNETTE_CLEAR_COLOR)
    gradient.addColorStop(1, VIGNETTE_EDGE_COLOR)
    canvas.context.fillStyle = gradient
    canvas.context.fillRect(0, 0, VIGNETTE_TEXTURE_SIZE, VIGNETTE_TEXTURE_SIZE)
    canvas.refresh()
  }

  // ─── Fallback path: today's ground and border ────────────────────────────

  private buildTileTexture(): void {
    if (this.scene.textures.exists(TILE_TEXTURE_KEY)) return
    const g = this.scene.make.graphics({ x: 0, y: 0 }, false)

    g.fillStyle(0x2a1d10, 1)
    g.fillRect(0, 0, TILE_SIZE, TILE_SIZE)
    g.fillStyle(0x3a2a18, 1)
    g.fillRect(0, 0, TILE_SIZE, TILE_SIZE / 2)

    g.fillStyle(0x4e5b2c, 1)
    for (let i = 0; i < 20; i++) {
      const x = Phaser.Math.Between(0, TILE_SIZE - 2) // visual-only random
      const y = Phaser.Math.Between(0, TILE_SIZE - 2) // visual-only random
      g.fillRect(x, y, 2, 2)
    }
    g.fillStyle(0x6e7a3a, 1)
    for (let i = 0; i < 8; i++) {
      const x = Phaser.Math.Between(0, TILE_SIZE - 1) // visual-only random
      const y = Phaser.Math.Between(0, TILE_SIZE - 1) // visual-only random
      g.fillRect(x, y, 1, 1)
    }

    g.lineStyle(1, 0x0f0a06, 0.75)
    g.strokeRect(0, 0, TILE_SIZE, TILE_SIZE)
    g.lineStyle(1, 0x0f0a06, 0.4)
    g.lineBetween(TILE_SIZE / 2, 0, TILE_SIZE / 2, TILE_SIZE)
    g.lineBetween(0, TILE_SIZE / 2, TILE_SIZE, TILE_SIZE / 2)

    g.generateTexture(TILE_TEXTURE_KEY, TILE_SIZE, TILE_SIZE)
    g.destroy()
  }

  private buildBackground(): void {
    const ground = this.scene.add.tileSprite(0, 0, WORLD_SIZE, WORLD_SIZE, TILE_TEXTURE_KEY)
    ground.setOrigin(0.5, 0.5)
    ground.setDepth(GROUND_DEPTH)
    this.objects.push(ground)
  }

  private buildWorldBorder(): void {
    const border = this.scene.add.graphics()
    this.objects.push(border)
    border.setDepth(BORDER_DEPTH)

    border.fillStyle(COLOR_BORDER, 1)
    border.fillRect(
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_SIZE + BORDER_THICKNESS * 2,
      BORDER_THICKNESS
    )
    border.fillRect(
      WORLD_MIN - BORDER_THICKNESS,
      WORLD_MAX,
      WORLD_SIZE + BORDER_THICKNESS * 2,
      BORDER_THICKNESS
    )
    border.fillRect(WORLD_MIN - BORDER_THICKNESS, WORLD_MIN, BORDER_THICKNESS, WORLD_SIZE)
    border.fillRect(WORLD_MAX, WORLD_MIN, BORDER_THICKNESS, WORLD_SIZE)

    border.lineStyle(4, COLOR_BORDER_RIM, 0.95)
    border.strokeRect(WORLD_MIN, WORLD_MIN, WORLD_SIZE, WORLD_SIZE)
  }
}

/** True when the look's ground, edge and props textures are all loaded (a failed load is not). */
const hasArtTextures = (scene: Phaser.Scene, look: ResolvedStageLook): boolean =>
  scene.textures.exists(stageGroundKey(look.lookId)) &&
  scene.textures.exists(stageEdgeKey(look.lookId)) &&
  scene.textures.exists(stagePropsKey(look.lookId))
