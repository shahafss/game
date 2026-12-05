import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import { StageLookSystem } from "@/game/systems/StageLookSystem"
import { StageObstacles } from "@/game/systems/StageObstacles"
import { buildObstacleLayout } from "@/data/obstacleLayout.rules"
import {
  FALLBACK_LOOK,
  buildPropBoxes,
  buildPropLayout,
  mulColor,
  resolveStageLook,
} from "@/data/stageLayout.rules"
import {
  EDGE_DEPTH,
  LOOKS,
  PARTICLE_POOL_MAX,
  POLLEN_DEPTH,
  PROP_DEPTH,
  TORCH_DEPTH,
  VIGNETTE_DEPTH,
} from "@/data/stageLooks.config"
import { WORLD_MAX_PX, WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"
import type { LookId } from "@/types/stageLooks"
import { stageEdgeKey, stageGroundKey, stagePropsKey } from "@/game/stageArt/stageArtAssets"
import { lookFrameSizes, meadowFrameSizes } from "tests/helpers/meadowFrameSizes"
import { createSceneStub } from "tests/helpers/phaserStub"
import type { SpriteGPULayerStub } from "tests/helpers/phaserStub"

// Feature 020 (contracts/stage-look-system.md "StageLookSystem"): the system that draws the ground
// of a run. T009 covers the fallback path, which is today's drawing moved out of RunScene.

const TILE_KEY = "tile_stone"
const TILE_SIZE = 64
const BORDER_THICKNESS = 32
const COLOR_BORDER = 0x6b5e4b
const COLOR_BORDER_RIM = 0xe0b45a

/** A scene stub whose texture cache holds exactly `cachedKeys`. */
const makeScene = (cachedKeys: string[] = []) => {
  const scene = createSceneStub()
  scene.textures.exists.mockImplementation((key: string) => cachedKeys.includes(key))
  return scene
}

const build = (scene: ReturnType<typeof makeScene>, stageNumber = 2) =>
  new StageLookSystem(scene as unknown as Phaser.Scene, resolveStageLook(stageNumber), stageNumber)

// Feature 022: every look has art (FR-001), so the fallback is drawn for a look whose textures are
// missing (a load failure, FR-016): stage 2 here, with none of the autumn textures cached.
describe("StageLookSystem - fallback path (stage 2, textures missing)", () => {
  it("has an empty prop box array (feature 043)", () => {
    const system = build(makeScene())
    expect(system.propBoxes).toBeInstanceOf(Float32Array)
    expect(system.propBoxes.length).toBe(0)
  })

  it("draws the tile texture only when it is missing", () => {
    const missing = makeScene()
    build(missing)
    expect(missing.make.graphics).toHaveBeenCalledTimes(1)
    const generator = missing.make.graphics.mock.results[0].value
    expect(generator.generateTexture).toHaveBeenCalledWith(TILE_KEY, TILE_SIZE, TILE_SIZE)
    expect(generator.destroy).toHaveBeenCalledTimes(1)

    const cached = makeScene([TILE_KEY])
    build(cached)
    expect(cached.make.graphics).not.toHaveBeenCalled()
  })

  it("adds one 3000 x 3000 tile sprite of the stone tile at depth -100, origin 0.5", () => {
    const scene = makeScene([TILE_KEY])
    build(scene)

    expect(scene.add.tileSprite).toHaveBeenCalledTimes(1)
    expect(scene.add.tileSprite).toHaveBeenCalledWith(0, 0, 3000, 3000, TILE_KEY)
    const ground = scene.add.tileSprite.mock.results[0].value
    expect(ground.depth).toBe(-100)
    expect(ground.originX).toBe(0.5)
    expect(ground.originY).toBe(0.5)
  })

  it("draws the border at depth -50 with today's four fills and rim stroke", () => {
    const scene = makeScene([TILE_KEY])
    build(scene)

    expect(scene.add.graphics).toHaveBeenCalledTimes(1)
    const border = scene.add.graphics.mock.results[0].value
    expect(border.setDepth).toHaveBeenCalledWith(-50)
    expect(border.fillStyle).toHaveBeenCalledWith(COLOR_BORDER, 1)
    const wide = WORLD_SIZE_PX + BORDER_THICKNESS * 2
    expect(border.fillRect.mock.calls).toEqual([
      [WORLD_MIN_PX - BORDER_THICKNESS, WORLD_MIN_PX - BORDER_THICKNESS, wide, BORDER_THICKNESS],
      [WORLD_MIN_PX - BORDER_THICKNESS, WORLD_MAX_PX, wide, BORDER_THICKNESS],
      [WORLD_MIN_PX - BORDER_THICKNESS, WORLD_MIN_PX, BORDER_THICKNESS, WORLD_SIZE_PX],
      [WORLD_MAX_PX, WORLD_MIN_PX, BORDER_THICKNESS, WORLD_SIZE_PX],
    ])
    expect(border.lineStyle).toHaveBeenCalledWith(4, COLOR_BORDER_RIM, 0.95)
    expect(border.strokeRect).toHaveBeenCalledWith(
      WORLD_MIN_PX,
      WORLD_MIN_PX,
      WORLD_SIZE_PX,
      WORLD_SIZE_PX
    )
  })

  it("has no camera margin and does not use art", () => {
    const system = build(makeScene([TILE_KEY]))
    expect(system.cameraMargin).toBe(0)
    expect(system.usesArt).toBe(false)
  })

  it("draws the fallback for the cold boot look", () => {
    const scene = makeScene([TILE_KEY])
    const system = new StageLookSystem(scene as unknown as Phaser.Scene, FALLBACK_LOOK, 1)
    expect(system.usesArt).toBe(false)
    expect(scene.add.tileSprite).toHaveBeenCalledWith(0, 0, 3000, 3000, TILE_KEY)
  })

  it("destroys both objects once; a second destroy does nothing", () => {
    const scene = makeScene([TILE_KEY])
    const system = build(scene)
    const ground = scene.add.tileSprite.mock.results[0].value
    const border = scene.add.graphics.mock.results[0].value

    system.destroy()
    expect(ground.destroy).toHaveBeenCalledTimes(1)
    expect(border.destroy).toHaveBeenCalledTimes(1)

    system.destroy()
    expect(ground.destroy).toHaveBeenCalledTimes(1)
    expect(border.destroy).toHaveBeenCalledTimes(1)
  })

  it("update does nothing and creates nothing", () => {
    const scene = makeScene([TILE_KEY])
    const system = build(scene)
    const tileSpriteCalls = scene.add.tileSprite.mock.calls.length
    const imageCalls = scene.add.image.mock.calls.length
    system.update(16)
    expect(scene.add.tileSprite.mock.calls.length).toBe(tileSpriteCalls)
    expect(scene.add.image.mock.calls.length).toBe(imageCalls)
  })
})

// ─── Art path: the meadow ground and edge (T010) ─────────────────────────────

const GROUND_KEY = stageGroundKey("sunlitMeadow")
const EDGE_KEY = stageEdgeKey("sunlitMeadow")
const PROPS_KEY = stagePropsKey("sunlitMeadow")
const MEADOW_KEYS = [GROUND_KEY, EDGE_KEY, PROPS_KEY]
/** A band image twice as tall as the strip is wide, so the tile scale is not 1. */
const EDGE_IMAGE_HEIGHT = 128

const meadowArt = () => {
  const art = LOOKS.sunlitMeadow.art
  if (art === null) throw new Error("The meadow has art")
  return art
}

const makeMeadowScene = (cachedKeys: string[] = MEADOW_KEYS) => {
  const scene = makeScene(cachedKeys)
  const atlasSizes = meadowFrameSizes()
  // Feature 021: the props atlas frames report the shipped atlas sizes, as the loaded texture does.
  scene.textures.getFrame.mockImplementation((key: string, frame?: string) => {
    if (key === EDGE_KEY) return { realWidth: 58, realHeight: EDGE_IMAGE_HEIGHT }
    if (key === PROPS_KEY && frame !== undefined && atlasSizes[frame] !== undefined) {
      return { realWidth: atlasSizes[frame].w, realHeight: atlasSizes[frame].h }
    }
    return { realWidth: 1, realHeight: 1 }
  })
  return scene
}

interface TileSpriteStub {
  x: number
  y: number
  width: number
  height: number
  rotation: number
  depth: number
  originX: number
  tileScaleX: number
  tileScaleY: number
  setTint: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
}

/** The tile sprites made for a texture key, in creation order. */
const tileSpritesOf = (scene: ReturnType<typeof makeScene>, key: string): TileSpriteStub[] =>
  scene.add.tileSprite.mock.calls
    .map((call, index) => ({ call, sprite: scene.add.tileSprite.mock.results[index].value }))
    .filter(({ call }) => call[4] === key)
    .map(({ sprite }) => sprite as TileSpriteStub)

/** The world rectangle a rotated (by a quarter turn or none) tile sprite covers. */
const worldRect = (sprite: TileSpriteStub) => {
  const turned = Math.abs(Math.sin(sprite.rotation)) > 0.5
  const halfWidth = (turned ? sprite.height : sprite.width) / 2
  const halfHeight = (turned ? sprite.width : sprite.height) / 2
  return {
    left: sprite.x - halfWidth,
    right: sprite.x + halfWidth,
    top: sprite.y - halfHeight,
    bottom: sprite.y + halfHeight,
  }
}

describe("StageLookSystem - meadow ground and edge (stage 1)", () => {
  const art = meadowArt()
  const edgeWidth = art.edgeWidthPx

  it("adds the ground as one 3000 x 3000 tile sprite at depth -100, tinted ground x tier", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    expect(scene.add.tileSprite).toHaveBeenCalledWith(0, 0, 3000, 3000, GROUND_KEY)
    const [ground] = tileSpritesOf(scene, GROUND_KEY)
    expect(ground.depth).toBe(-100)
    expect(ground.originX).toBe(0.5)
    expect(ground.setTint).toHaveBeenCalledWith(
      mulColor(art.groundTint, resolveStageLook(1).tier.tint)
    )
  })

  it("tints the ground and the edge with the tier of a later stage", () => {
    const scene = makeMeadowScene()
    build(scene, 46)

    const tier = resolveStageLook(46).tier
    expect(tier.tint).not.toBe(0xffffff)
    const expected = mulColor(art.groundTint, tier.tint)
    const [ground] = tileSpritesOf(scene, GROUND_KEY)
    expect(ground.setTint).toHaveBeenCalledWith(expected)
    for (const strip of tileSpritesOf(scene, EDGE_KEY)) {
      expect(strip.setTint).toHaveBeenCalledWith(expected)
    }
  })

  it("covers the strip outside each side with an edge tile sprite at the edge depth", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    const strips = tileSpritesOf(scene, EDGE_KEY)
    expect(strips).toHaveLength(4)
    for (const strip of strips) expect(strip.depth).toBe(EDGE_DEPTH)

    const byRotation = (rotation: number) => {
      const strip = strips.find((candidate) => Math.abs(candidate.rotation - rotation) < 1e-9)
      if (strip === undefined) throw new Error(`No edge strip with rotation ${rotation}`)
      return worldRect(strip)
    }
    const outer = WORLD_MIN_PX - edgeWidth
    const outerFar = WORLD_MAX_PX + edgeWidth
    // Lip side (the image's top edge) faces the field: bottom 0, top pi, left pi/2, right -pi/2.
    expect(byRotation(0)).toEqual({
      left: outer,
      right: outerFar,
      top: WORLD_MAX_PX,
      bottom: outerFar,
    })
    expect(byRotation(Math.PI)).toEqual({
      left: outer,
      right: outerFar,
      top: outer,
      bottom: WORLD_MIN_PX,
    })
    expect(byRotation(Math.PI / 2)).toEqual({
      left: outer,
      right: WORLD_MIN_PX,
      top: WORLD_MIN_PX,
      bottom: WORLD_MAX_PX,
    })
    expect(byRotation(-Math.PI / 2)).toEqual({
      left: WORLD_MAX_PX,
      right: outerFar,
      top: WORLD_MIN_PX,
      bottom: WORLD_MAX_PX,
    })
  })

  it("builds each strip as length x edge width before it is rotated", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    const sizes = tileSpritesOf(scene, EDGE_KEY).map((strip) => [strip.width, strip.height])
    expect(sizes.filter(([length]) => length === WORLD_SIZE_PX + 2 * edgeWidth)).toHaveLength(2)
    expect(sizes.filter(([length]) => length === WORLD_SIZE_PX)).toHaveLength(2)
    for (const [, thickness] of sizes) expect(thickness).toBe(edgeWidth)
  })

  it("scales the band uniformly by edge width / image height on both axes", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    const scale = edgeWidth / EDGE_IMAGE_HEIGHT
    for (const strip of tileSpritesOf(scene, EDGE_KEY)) {
      expect(strip.tileScaleX).toBe(scale)
      expect(strip.tileScaleY).toBe(scale)
    }
  })

  it("has the edge width as its camera margin and uses art", () => {
    const system = build(makeMeadowScene(), 1)
    expect(system.cameraMargin).toBe(edgeWidth)
    expect(system.usesArt).toBe(true)
  })

  it("draws neither the stone tile nor the border graphics", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    expect(tileSpritesOf(scene, TILE_KEY)).toHaveLength(0)
    // T012: the pollen dot is drawn by a generator, but the stone tile never is
    for (const result of scene.make.graphics.mock.results) {
      for (const call of result.value.generateTexture.mock.calls) expect(call[0]).not.toBe(TILE_KEY)
    }
    expect(scene.add.graphics).not.toHaveBeenCalled()
  })

  it.each(MEADOW_KEYS)("falls back to the stone ground when %s is missing", (missingKey) => {
    const scene = makeMeadowScene()
    scene.textures.exists.mockImplementation((key: string) => key !== missingKey)
    const system = build(scene, 1)

    expect(system.usesArt).toBe(false)
    expect(system.cameraMargin).toBe(0)
    expect(scene.add.tileSprite).toHaveBeenCalledWith(0, 0, 3000, 3000, TILE_KEY)
    expect(tileSpritesOf(scene, EDGE_KEY)).toHaveLength(0)
    expect(tileSpritesOf(scene, GROUND_KEY)).toHaveLength(0)
    expect(scene.add.graphics).toHaveBeenCalledTimes(1)
  })

  it("destroys the ground and the four strips once", () => {
    const scene = makeMeadowScene()
    const system = build(scene, 1)
    const all = [...tileSpritesOf(scene, GROUND_KEY), ...tileSpritesOf(scene, EDGE_KEY)]
    expect(all).toHaveLength(5)

    system.destroy()
    system.destroy()

    for (const sprite of all) expect(sprite.destroy).toHaveBeenCalledTimes(1)
  })
})

// ─── Art path: the meadow props in one GPU layer (T011) ──────────────────────

/** The one GPU layer made on the scene. */
const layerOf = (scene: ReturnType<typeof makeScene>): SpriteGPULayerStub => {
  expect(scene.add.spriteGPULayer).toHaveBeenCalledTimes(1)
  return scene.add.spriteGPULayer.mock.results[0].value as SpriteGPULayerStub
}

describe("StageLookSystem - meadow props (stage 1)", () => {
  const art = meadowArt()
  const tier = resolveStageLook(1).tier
  // feature 021: props avoid obstacles (FR-018): the system builds the obstacle layout first.
  const placements = buildPropLayout(
    1,
    "sunlitMeadow",
    art,
    buildObstacleLayout(1, "sunlitMeadow", art),
    meadowFrameSizes()
  )
  const propTint = mulColor(art.propTint, tier.tint)

  // Feature 043 (research R9): the system keeps one box per placement for the heal placement.
  it("exposes one prop box per placement, matching buildPropBoxes", () => {
    const system = build(makeMeadowScene(), 1)
    const expected = buildPropBoxes(placements, art, meadowFrameSizes())
    expect(system.propBoxes).toBeInstanceOf(Float32Array)
    expect(system.propBoxes.length).toBe(placements.length * 4)
    expect(Array.from(system.propBoxes)).toEqual(Array.from(expected))
    expect(system.propBoxes[0]).toBeCloseTo(placements[0].x, 3)
    expect(system.propBoxes[1]).toBeCloseTo(placements[0].y, 3)
  })

  it("makes one layer on the props atlas, sized to the placements, below every actor", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    expect(placements.length).toBeGreaterThan(0)
    expect(scene.add.spriteGPULayer).toHaveBeenCalledWith(PROPS_KEY, placements.length)
    const layer = layerOf(scene)
    expect(layer.depth).toBe(PROP_DEPTH)
    expect(PROP_DEPTH).toBeLessThan(4)
    expect(PROP_DEPTH).toBeGreaterThan(-100)
  })

  it("adds one member per placement with its position, frame, flip and tint", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    const layer = layerOf(scene)
    expect(layer.members).toHaveLength(placements.length)
    placements.forEach((placement, index) => {
      expect(layer.members[index]).toMatchObject({
        x: placement.x,
        y: placement.y,
        frame: art.props[placement.pieceIndex].frame,
        scaleX: placement.flipX ? -1 : 1,
        scaleY: 1,
        tintTopLeft: propTint,
        tintTopRight: propTint,
        tintBottomLeft: propTint,
        tintBottomRight: propTint,
        tintBlend: 1,
      })
    })
  })

  it("sets the other member fields explicitly (origin, rotation, alpha, multiply tint, scroll)", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    expect(layerOf(scene).members[0]).toMatchObject({
      originX: 0.5,
      originY: 0.5,
      rotation: 0,
      alpha: 1,
      tintMode: 0,
      scrollFactorX: 1,
      scrollFactorY: 1,
    })
  })

  it("reuses one member object for every placement", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    const objects = layerOf(scene).memberObjects
    expect(objects.length).toBeGreaterThan(1)
    for (const object of objects) expect(object).toBe(objects[0])
  })

  it("tints the props with the tier of a later stage", () => {
    const scene = makeMeadowScene()
    build(scene, 46)

    const laterTier = resolveStageLook(46).tier
    const expected = mulColor(art.propTint, laterTier.tint)
    const layer = layerOf(scene)
    expect(layer.members).toHaveLength(art.propCount)
    for (const member of layer.members) expect(member.tintTopLeft).toBe(expected)
  })

  it("makes no physics body for a prop", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    expect(scene.physics.add.sprite).not.toHaveBeenCalled()
    expect(scene.physics.add.group).not.toHaveBeenCalled()
  })

  it("destroys the layer on destroy", () => {
    const scene = makeMeadowScene()
    const system = build(scene, 1)
    const layer = layerOf(scene)

    system.destroy()
    system.destroy()

    expect(layer.destroy).toHaveBeenCalledTimes(1)
  })

  it("makes no layer on the fallback path", () => {
    const scene = makeScene([TILE_KEY])
    build(scene, 2)

    expect(scene.add.spriteGPULayer).not.toHaveBeenCalled()
  })
})

// ─── Art path: pollen and vignette (T012) ────────────────────────────────────

const VIGNETTE_KEY = "stage_vignette"
const POLLEN_KEY = "stage_pollen"

const imagesOf = (scene: ReturnType<typeof makeScene>, key: string) =>
  scene.add.image.mock.calls
    .map((call, index) => ({ call, image: scene.add.image.mock.results[index].value }))
    .filter(({ call }) => call[2] === key)
    .map(({ image }) => image)

describe("StageLookSystem - meadow pollen and vignette", () => {
  const art = meadowArt()

  it.each([1, 11, 46])(
    "creates particleCount pollen specks, the same for every tier, for stage %i",
    (stage) => {
      const scene = makeMeadowScene()
      build(scene, stage)

      // feature 020: Phase D feedback round 2 (24 specks on every stage)
      const expected = Math.min(PARTICLE_POOL_MAX, art.particleCount)
      expect(expected).toBe(24)
      expect(expected).toBeGreaterThan(0)
      const specks = imagesOf(scene, POLLEN_KEY)
      expect(specks).toHaveLength(expected)
      for (const speck of specks) {
        expect(speck.depth).toBe(POLLEN_DEPTH)
        expect(speck.setTint).toHaveBeenCalledWith(art.particleColor)
      }
    }
  )

  it("adds one screen-fixed vignette image sized to the camera", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    const [vignette, ...rest] = imagesOf(scene, VIGNETTE_KEY)
    expect(rest).toHaveLength(0)
    expect(vignette.scrollFactorX).toBe(0)
    expect(vignette.scrollFactorY).toBe(0)
    expect(vignette.originX).toBe(0)
    expect(vignette.originY).toBe(0)
    expect(vignette.depth).toBe(VIGNETTE_DEPTH)
    expect(vignette.setTint).toHaveBeenCalledWith(art.vignetteColor)
    expect(vignette.alpha).toBe(resolveStageLook(1).tier.vignetteAlpha)
    expect(vignette.displayWidth).toBe(scene.cameras.main.width)
    expect(vignette.displayHeight).toBe(scene.cameras.main.height)
  })

  it("uses the tier's vignette alpha for a later stage", () => {
    const scene = makeMeadowScene()
    build(scene, 46)

    const [vignette] = imagesOf(scene, VIGNETTE_KEY)
    expect(vignette.alpha).toBe(resolveStageLook(46).tier.vignetteAlpha)
  })

  it("refits the vignette only when the camera width or height changed", () => {
    const scene = makeMeadowScene()
    const system = build(scene, 1)
    const [vignette] = imagesOf(scene, VIGNETTE_KEY)
    const fitCalls = () => vignette.setDisplaySize.mock.calls.length
    const afterBuild = fitCalls()

    system.update(16)
    system.update(16)
    expect(fitCalls()).toBe(afterBuild)

    scene.cameras.main.width = 600
    scene.cameras.main.height = 900
    system.update(16)
    expect(fitCalls()).toBe(afterBuild + 1)
    expect(vignette.displayWidth).toBe(600)
    expect(vignette.displayHeight).toBe(900)

    system.update(16)
    expect(fitCalls()).toBe(afterBuild + 1)

    scene.cameras.main.height = 1000
    system.update(16)
    expect(fitCalls()).toBe(afterBuild + 2)
    expect(vignette.displayHeight).toBe(1000)
  })

  it("draws the vignette and pollen textures only when they are missing", () => {
    const missing = makeMeadowScene()
    build(missing, 1)
    // feature 021: the obstacle shadow texture is the other canvas made on the meadow.
    expect(missing.textures.createCanvas.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      "stage_obstacle_shadow",
      VIGNETTE_KEY,
    ])
    const dotTextures = missing.make.graphics.mock.results.flatMap((result) =>
      result.value.generateTexture.mock.calls.map((call: unknown[]) => call[0])
    )
    expect(dotTextures).toEqual([POLLEN_KEY])

    const cached = makeMeadowScene([
      ...MEADOW_KEYS,
      VIGNETTE_KEY,
      POLLEN_KEY,
      "stage_obstacle_shadow",
    ])
    build(cached, 1)
    expect(cached.textures.createCanvas).not.toHaveBeenCalled()
    expect(cached.make.graphics).not.toHaveBeenCalled()
  })

  it("draws the vignette as a white radial gradient, transparent in the centre", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    // feature 021: the vignette canvas is found by key, the obstacle shadow canvas is also made.
    const vignetteCall = scene.textures.createCanvas.mock.calls.findIndex(
      (call: unknown[]) => call[0] === VIGNETTE_KEY
    )
    const canvas = scene.textures.createCanvas.mock.results[vignetteCall].value
    expect(scene.textures.createCanvas).toHaveBeenCalledWith(VIGNETTE_KEY, 256, 256)
    expect(canvas.context.createRadialGradient).toHaveBeenCalledTimes(1)
    const stops = canvas.gradient.addColorStop.mock.calls
    expect(stops[0][1]).toBe("rgba(255, 255, 255, 0)")
    expect(stops[stops.length - 1]).toEqual([1, "rgba(255, 255, 255, 1)"])
    expect(canvas.context.fillRect).toHaveBeenCalledWith(0, 0, 256, 256)
    expect(canvas.refresh).toHaveBeenCalledTimes(1)
  })

  it("creates neither on the fallback path", () => {
    const scene = makeScene([TILE_KEY])
    build(scene, 2)

    expect(imagesOf(scene, VIGNETTE_KEY)).toHaveLength(0)
    expect(imagesOf(scene, POLLEN_KEY)).toHaveLength(0)
    expect(scene.textures.createCanvas).not.toHaveBeenCalled()
  })

  it("destroys the pollen and the vignette on destroy", () => {
    const scene = makeMeadowScene()
    const system = build(scene, 1)
    const all = [...imagesOf(scene, POLLEN_KEY), ...imagesOf(scene, VIGNETTE_KEY)]
    expect(all.length).toBeGreaterThan(1)

    system.destroy()
    system.destroy()

    for (const image of all) expect(image.destroy).toHaveBeenCalledTimes(1)
  })

  it("steps the pollen in update and creates nothing", () => {
    const scene = makeMeadowScene()
    const system = build(scene, 1)
    const specks = imagesOf(scene, POLLEN_KEY)
    const before = specks.map((speck) => [speck.x, speck.y])

    system.update(16)

    expect(specks.map((speck) => [speck.x, speck.y])).not.toEqual(before)
    const imageCalls = scene.add.image.mock.calls.length
    for (let step = 0; step < 100; step++) system.update(16)
    expect(scene.add.image.mock.calls.length).toBe(imageCalls)
  })
})

// ─── Layout stable across scene restarts (T013; FR-012, FR-013, SC-002) ──────

/** The pieces, positions, flips and tints a built look added to its GPU layer. */
const layerMembersOf = (scene: ReturnType<typeof makeScene>) => layerOf(scene).members

describe("StageLookSystem - the same look after a restart (feature 020 T013)", () => {
  it("adds the same members, in the same order, on two fresh scenes for stage 1", () => {
    const first = makeMeadowScene()
    const second = makeMeadowScene()
    build(first, 1)
    build(second, 1)

    expect(layerMembersOf(second).length).toBeGreaterThan(0)
    expect(layerMembersOf(second)).toEqual(layerMembersOf(first))
    expect(layerOf(second).addMember.mock.calls.length).toBe(
      layerOf(first).addMember.mock.calls.length
    )
  })

  it("starts the pollen on the same positions on two fresh scenes for stage 1", () => {
    const first = makeMeadowScene()
    const second = makeMeadowScene()
    build(first, 1)
    build(second, 1)

    const positions = (scene: ReturnType<typeof makeScene>) =>
      imagesOf(scene, POLLEN_KEY).map((speck) => [speck.x, speck.y, speck.alpha])
    expect(positions(second)).toEqual(positions(first))
  })

  it("adds a different member list for stage 6, which has the same look", () => {
    const stage1 = makeMeadowScene()
    const stage6 = makeMeadowScene()
    build(stage1, 1)
    build(stage6, 6)

    expect(layerMembersOf(stage6)).not.toEqual(layerMembersOf(stage1))
  })
})

// ─── Per-frame allocation guard (T014; FR-020, US5 scenario 2) ───────────────

/** Every spy on the scene's creation surfaces, by name: scene.add.*, scene.make.*, scene.textures.*. */
const creationSpyCounts = (scene: ReturnType<typeof makeScene>): Record<string, number> => {
  const counts: Record<string, number> = {}
  const surfaces = { add: scene.add, make: scene.make, textures: scene.textures }
  for (const [surfaceName, surface] of Object.entries(surfaces)) {
    for (const [methodName, method] of Object.entries(surface)) {
      counts[`${surfaceName}.${methodName}`] = (
        method as ReturnType<typeof vi.fn>
      ).mock.calls.length
    }
  }
  return counts
}

describe("StageLookSystem - no allocation per frame (feature 020 T014)", () => {
  it("leaves every creation spy unchanged over 200 updates, with one camera resize", () => {
    const scene = makeMeadowScene()
    const system = build(scene, 1)
    const layer = layerOf(scene)
    const before = creationSpyCounts(scene)
    const membersBefore = layer.addMember.mock.calls.length
    expect(Object.keys(before).length).toBeGreaterThan(8)

    for (let step = 0; step < 200; step++) {
      const camera = scene.cameras.main
      if (step === 100) {
        camera.width = 640
        camera.height = 960
        camera.worldView.width = 640
        camera.worldView.height = 960
      }
      camera.scrollX += 3
      camera.scrollY -= 2
      // feature 020: Phase D feedback: the pollen reads worldView, so move it with the scroll
      camera.worldView.x += 3
      camera.worldView.y -= 2
      system.update(16)
    }

    expect(creationSpyCounts(scene)).toEqual(before)
    expect(layer.addMember.mock.calls.length).toBe(membersBefore)
    expect(scene.add.spriteGPULayer).toHaveBeenCalledTimes(1)
  })

  it("never adds a member to the props layer after the constructor", () => {
    const scene = makeMeadowScene()
    const system = build(scene, 1)
    const layer = layerOf(scene)
    layer.addMember.mockClear()

    for (let step = 0; step < 200; step++) system.update(16)

    expect(layer.addMember).not.toHaveBeenCalled()
  })

  it("reports the object counts for the iPhone 11 check (stage 1 and stage 46)", () => {
    const counts = (stage: number) => {
      const scene = makeMeadowScene()
      build(scene, stage)
      return {
        props: layerOf(scene).members.length,
        pollen: imagesOf(scene, POLLEN_KEY).length,
      }
    }
    // Recorded (feature 020: Phase D feedback round 2): 50 props and 24 specks on both stages
    expect(counts(1)).toEqual({ props: 50, pollen: 24 })
    expect(counts(46)).toEqual({ props: 50, pollen: 24 })
  })
})

// ─── Tier mood reaches the screen (T015; FR-015, US3) ────────────────────────

const channelsOf = (color: number): number[] => [
  (color >> 16) & 0xff,
  (color >> 8) & 0xff,
  color & 0xff,
]

/** What a built stage shows: ground tint, vignette alpha, prop and pollen counts. */
const moodOf = (stage: number) => {
  const scene = makeMeadowScene()
  build(scene, stage)
  const [ground] = tileSpritesOf(scene, GROUND_KEY)
  const [vignette] = imagesOf(scene, VIGNETTE_KEY)
  return {
    groundTint: ground.setTint.mock.calls[0][0] as number,
    vignetteAlpha: vignette.alpha as number,
    props: layerOf(scene).members.length,
    pollen: imagesOf(scene, POLLEN_KEY).length,
  }
}

describe("StageLookSystem - the tier mood (feature 020 T015)", () => {
  const stage1 = moodOf(1)
  const stage11 = moodOf(11)
  const stage46 = moodOf(46)

  it("tints stage 46's ground no brighter than stage 1's on every channel, and darker overall", () => {
    const early = channelsOf(stage1.groundTint)
    const late = channelsOf(stage46.groundTint)
    late.forEach((channel, index) => expect(channel).toBeLessThanOrEqual(early[index]))
    expect(stage46.groundTint).not.toBe(stage1.groundTint)
  })

  it("draws a stronger vignette on stage 46 than on stage 1", () => {
    expect(stage46.vignetteAlpha).toBeGreaterThan(stage1.vignetteAlpha)
  })

  // feature 020: Phase D feedback round 2: later tiers add neither props nor pollen
  it("places the same props and the same pollen on stage 46 as on stage 1", () => {
    expect(stage46.props).toBe(stage1.props)
    expect(stage46.pollen).toBe(stage1.pollen)
  })

  it("puts stage 11 (tier entry 2) between stage 1 and stage 46 in every field", () => {
    const early = channelsOf(stage1.groundTint)
    const middle = channelsOf(stage11.groundTint)
    const late = channelsOf(stage46.groundTint)
    middle.forEach((channel, index) => {
      expect(channel).toBeLessThanOrEqual(early[index])
      expect(channel).toBeGreaterThanOrEqual(late[index])
    })
    expect(stage11.vignetteAlpha).toBeGreaterThan(stage1.vignetteAlpha)
    expect(stage11.vignetteAlpha).toBeLessThan(stage46.vignetteAlpha)
    expect(stage11.props).toBe(stage1.props)
    expect(stage46.props).toBe(stage1.props)
    expect(stage11.pollen).toBe(stage1.pollen)
    expect(stage46.pollen).toBe(stage1.pollen)
  })

  it("tints the props and the edge with the same tier as the ground", () => {
    const scene = makeMeadowScene()
    build(scene, 11)
    const tier = resolveStageLook(11).tier
    const art = meadowArt()
    for (const member of layerOf(scene).members) {
      expect(member.tintTopLeft).toBe(mulColor(art.propTint, tier.tint))
    }
    for (const strip of tileSpritesOf(scene, EDGE_KEY)) {
      expect(strip.setTint).toHaveBeenCalledWith(mulColor(art.groundTint, tier.tint))
    }
  })
})

// ─── Art path: the obstacles (feature 021 T008) ──────────────────────────────

describe("StageLookSystem - obstacles (feature 021 T008)", () => {
  const art = meadowArt()
  const obstacleLayout = buildObstacleLayout(1, "sunlitMeadow", art)
  const obstacleImages = (scene: ReturnType<typeof makeScene>) =>
    scene.add.image.mock.calls.filter(
      (call) => call[2] === PROPS_KEY || call[2] === "stage_obstacle_shadow"
    )

  it("builds a field with art.obstacleCount obstacles and their images on the meadow", () => {
    const scene = makeMeadowScene()
    const system = build(scene, 1)

    expect(system.obstacles).not.toBeNull()
    expect(system.obstacles?.count).toBe(art.obstacleCount)
    expect(obstacleLayout).toHaveLength(art.obstacleCount)
    expect(obstacleImages(scene)).toHaveLength(2 * art.obstacleCount)
  })

  it("passes the prop layer the layout built with the same obstacle layout", () => {
    const scene = makeMeadowScene()
    build(scene, 1)

    const expected = buildPropLayout(1, "sunlitMeadow", art, obstacleLayout, meadowFrameSizes())
    const members = layerOf(scene).members
    expect(members).toHaveLength(expected.length)
    expected.forEach((placement, index) => {
      expect(members[index]).toMatchObject({ x: placement.x, y: placement.y })
    })
    // The pieces are drawn where that same layout puts them.
    const pieceCalls = scene.add.image.mock.calls.filter((call) => call[2] === PROPS_KEY)
    obstacleLayout.forEach((placement, index) => {
      expect([pieceCalls[index][0], pieceCalls[index][1]]).toEqual([placement.x, placement.y])
    })
  })

  // Feature 021 T018 (FR-015, SC-003): the obstacle images do not depend on the scene instance.
  it("creates identical obstacle images on two fresh scenes for stage 1, and others for stage 6", () => {
    const describeImages = (scene: ReturnType<typeof makeScene>) =>
      obstacleImages(scene).map((call) => [call[0], call[1], call[2], call[3]])
    const first = makeMeadowScene()
    const second = makeMeadowScene()
    const stage6 = makeMeadowScene()
    build(first, 1)
    build(second, 1)
    build(stage6, 6)

    expect(describeImages(first)).toHaveLength(2 * art.obstacleCount)
    expect(describeImages(second)).toEqual(describeImages(first))
    expect(describeImages(stage6)).not.toEqual(describeImages(first))
    const flips = (scene: ReturnType<typeof makeScene>) =>
      scene.add.image.mock.results
        .filter((_, index) => scene.add.image.mock.calls[index][2] === PROPS_KEY)
        .map((result) => result.value.flipX)
    expect(flips(second)).toEqual(flips(first))
  })

  it("exposes the obstacles as the arena link, and none without obstacles", () => {
    const system = build(makeMeadowScene(), 1)
    expect(system.arenaLink).not.toBeNull()
    expect(system.arenaLink?.closeArena).toBeTypeOf("function")
    expect(system.arenaLink?.openArena).toBeTypeOf("function")

    expect(build(makeMeadowScene(), 2).arenaLink).toBeNull()
  })

  it("has no obstacles and no obstacle image on the fallback path (stage 2)", () => {
    const scene = makeScene([TILE_KEY])
    const system = build(scene, 2)
    expect(system.obstacles).toBeNull()
    expect(obstacleImages(scene)).toHaveLength(0)
  })

  it("has no obstacles for the cold boot look", () => {
    const scene = makeScene([TILE_KEY])
    const system = new StageLookSystem(scene as unknown as Phaser.Scene, FALLBACK_LOOK, 1)
    expect(system.obstacles).toBeNull()
    expect(obstacleImages(scene)).toHaveLength(0)
  })

  it("has no obstacles when a texture is missing", () => {
    const scene = makeMeadowScene([GROUND_KEY, EDGE_KEY])
    const system = build(scene, 1)
    expect(system.usesArt).toBe(false)
    expect(system.obstacles).toBeNull()
    expect(obstacleImages(scene)).toHaveLength(0)
  })

  it("has no obstacles for a look with obstacleCount 0", () => {
    const scene = makeMeadowScene()
    const look = { ...resolveStageLook(1), art: { ...art, obstacleCount: 0 } }
    const system = new StageLookSystem(scene as unknown as Phaser.Scene, look, 1)
    expect(system.usesArt).toBe(true)
    expect(system.obstacles).toBeNull()
    expect(obstacleImages(scene)).toHaveLength(0)
  })

  it("passes the outline switch through to the obstacles, and ignores it without any", () => {
    const scene = makeMeadowScene()
    const system = build(scene, 1)
    system.setShapeOutlines(true)
    expect(scene.add.graphics).toHaveBeenCalledTimes(1)

    const fallbackScene = makeScene()
    const fallback = build(fallbackScene, 2)
    expect(() => fallback.setShapeOutlines(true)).not.toThrow()
    expect(fallbackScene.add.graphics).toHaveBeenCalledTimes(1) // the fallback border only
    const borderGraphics = fallbackScene.add.graphics.mock.results[0].value
    expect(borderGraphics.setVisible).not.toHaveBeenCalled()
  })

  it("forwards update to the obstacles and destroys them with the system", () => {
    const scene = makeMeadowScene()
    const updateSpy = vi.spyOn(StageObstacles.prototype, "update")
    const system = build(scene, 1)
    system.update(16)
    expect(updateSpy).toHaveBeenCalledWith(16)
    updateSpy.mockRestore()

    const images = scene.add.image.mock.results
      .filter((_result, index) => {
        const key = scene.add.image.mock.calls[index][2]
        return key === PROPS_KEY || key === "stage_obstacle_shadow"
      })
      .map((result) => result.value)
    system.destroy()
    for (const image of images) expect(image.destroy).toHaveBeenCalledTimes(1)
  })

  it("fails with a clear message when the props atlas lacks an obstacle frame", () => {
    const scene = makeMeadowScene()
    scene.textures.getFrame.mockImplementation((key: string, frame?: string) =>
      key === PROPS_KEY && frame === art.obstacles[0].frame
        ? undefined
        : { realWidth: 20, realHeight: 20 }
    )
    expect(() => build(scene, 1)).toThrow(`no frame "${art.obstacles[0].frame}"`)
  })
})

// ─── Art path: every look is drawn completely (feature 022 T011) ─────────────

/** The first stage of each look and its particle texture (stages 2-5 are the four new looks). */
const NEW_LOOK_STAGES: readonly { stage: number; lookId: LookId; particleKey: string }[] = [
  { stage: 2, lookId: "autumnForest", particleKey: "stage_particle_leaf" },
  { stage: 3, lookId: "emeraldJungle", particleKey: POLLEN_KEY },
  { stage: 4, lookId: "frostpeakPass", particleKey: POLLEN_KEY },
  { stage: 5, lookId: "darkCrypt", particleKey: POLLEN_KEY },
]
const CRYPT_STAGE = 5
const TORCH_COUNT = 32
const LOOK_STAGES: readonly { stage: number; lookId: LookId }[] = [
  { stage: 1, lookId: "sunlitMeadow" },
  ...NEW_LOOK_STAGES,
]

const lookKeys = (lookId: LookId) => [
  stageGroundKey(lookId),
  stageEdgeKey(lookId),
  stagePropsKey(lookId),
]

/** A scene whose textures for `lookId` are loaded, with the look's built frame sizes. */
const makeLookScene = (lookId: LookId, cachedKeys: string[] = lookKeys(lookId)) => {
  const scene = makeScene(cachedKeys)
  const atlasSizes = lookFrameSizes(lookId)
  const propsKey = stagePropsKey(lookId)
  scene.textures.getFrame.mockImplementation((key: string, frame?: string) => {
    if (key === stageEdgeKey(lookId)) return { realWidth: 58, realHeight: EDGE_IMAGE_HEIGHT }
    if (key === propsKey && frame !== undefined && atlasSizes[frame] !== undefined) {
      return { realWidth: atlasSizes[frame].w, realHeight: atlasSizes[frame].h }
    }
    return key === propsKey ? null : { realWidth: 1, realHeight: 1 }
  })
  return scene
}

const lookArtOf = (lookId: LookId) => {
  const art = LOOKS[lookId].art
  if (art === null) throw new Error(`${lookId} has art`)
  return art
}

/** The images that are torch handles or flames (frames of the torch art), in creation order. */
const torchImagesOf = (scene: ReturnType<typeof makeScene>, lookId: LookId) => {
  const propsKey = stagePropsKey(lookId)
  return scene.add.image.mock.calls
    .map((call, index) => ({ call, image: scene.add.image.mock.results[index].value }))
    .filter(
      ({ call }) =>
        call[2] === propsKey &&
        (call[3] === "torch" || (typeof call[3] === "string" && call[3].startsWith("fire_")))
    )
}

describe.each(NEW_LOOK_STAGES)(
  "StageLookSystem - $lookId on stage $stage (feature 022 T011)",
  ({ stage, lookId, particleKey }) => {
    const art = lookArtOf(lookId)
    const tier = resolveStageLook(stage).tier

    it("draws the ground tinted ground x tier, and four edge strips", () => {
      const scene = makeLookScene(lookId)
      const system = build(scene, stage)

      expect(system.usesArt).toBe(true)
      expect(system.cameraMargin).toBe(art.edgeWidthPx)
      const [ground, ...otherGrounds] = tileSpritesOf(scene, stageGroundKey(lookId))
      expect(otherGrounds).toHaveLength(0)
      expect(ground.setTint).toHaveBeenCalledWith(mulColor(art.groundTint, tier.tint))
      const strips = tileSpritesOf(scene, stageEdgeKey(lookId))
      expect(strips).toHaveLength(4)
      for (const strip of strips) {
        expect(strip.setTint).toHaveBeenCalledWith(mulColor(art.groundTint, tier.tint))
      }
    })

    it("draws the prop layer and the obstacles of the look", () => {
      const scene = makeLookScene(lookId)
      const system = build(scene, stage)

      const members = layerMembersOf(scene)
      expect(members).toHaveLength(art.propCount)
      for (const member of members) expect(member.tintTopLeft).toBe(mulColor(art.propTint, tier.tint))
      expect(system.obstacles).not.toBeNull()
      expect(system.arenaLink).not.toBeNull()
    })

    it("draws the particles of the look's kind, colour and count, and the vignette", () => {
      const scene = makeLookScene(lookId)
      build(scene, stage)

      const specks = imagesOf(scene, particleKey)
      expect(specks).toHaveLength(Math.min(PARTICLE_POOL_MAX, art.particleCount))
      for (const speck of specks) {
        expect(speck.depth).toBe(POLLEN_DEPTH)
        expect(speck.setTint).toHaveBeenCalledWith(art.particleColor)
      }
      const [vignette] = imagesOf(scene, VIGNETTE_KEY)
      expect(vignette.setTint).toHaveBeenCalledWith(art.vignetteColor)
      expect(vignette.alpha).toBe(tier.vignetteAlpha)
    })

    it("falls back to the stone ground with no obstacles, particles or torches when a texture is missing", () => {
      const scene = makeLookScene(lookId, [])
      const system = build(scene, stage)

      expect(system.usesArt).toBe(false)
      expect(system.cameraMargin).toBe(0)
      expect(system.obstacles).toBeNull()
      expect(system.arenaLink).toBeNull()
      expect(imagesOf(scene, particleKey)).toHaveLength(0)
      expect(torchImagesOf(scene, lookId)).toHaveLength(0)
      expect(scene.add.spriteGPULayer).not.toHaveBeenCalled()
    })
  }
)

describe("StageLookSystem - the crypt's torches (feature 022 T011)", () => {
  const art = lookArtOf("darkCrypt")
  const tier = resolveStageLook(CRYPT_STAGE).tier
  const torches = art.edgeTorches
  if (torches === null) throw new Error("The crypt has torches")

  it("builds 32 handles and 32 flames with the props texture, depth and tint of the look", () => {
    const scene = makeLookScene("darkCrypt")
    build(scene, CRYPT_STAGE)

    const images = torchImagesOf(scene, "darkCrypt")
    expect(images).toHaveLength(2 * TORCH_COUNT)
    expect(images.filter(({ call }) => call[3] === torches.handleFrame)).toHaveLength(TORCH_COUNT)
    for (const { image } of images) {
      expect(image.depth).toBe(TORCH_DEPTH)
      expect(image.setTint).toHaveBeenCalledWith(mulColor(art.propTint, tier.tint))
    }
  })

  it("builds no torch on the other looks", () => {
    for (const { stage, lookId } of LOOK_STAGES.filter((entry) => entry.lookId !== "darkCrypt")) {
      const scene = makeLookScene(lookId)
      build(scene, stage)
      expect(torchImagesOf(scene, lookId)).toHaveLength(0)
    }
  })

  it.each([torches.handleFrame, torches.fireFrames[3]])(
    "fails with a clear message when the props atlas lacks the torch frame %s",
    (missingFrame) => {
      const scene = makeLookScene("darkCrypt")
      const sizes = lookFrameSizes("darkCrypt")
      scene.textures.getFrame.mockImplementation((key: string, frame?: string) => {
        if (key === stageEdgeKey("darkCrypt")) return { realWidth: 58, realHeight: 128 }
        if (frame === undefined || frame === missingFrame || sizes[frame] === undefined) return null
        return { realWidth: sizes[frame].w, realHeight: sizes[frame].h }
      })
      expect(() => build(scene, CRYPT_STAGE)).toThrow(`no frame "${missingFrame}"`)
    }
  )

  it("steps the torches in update, also when the particles have nothing to do", () => {
    const scene = makeLookScene("darkCrypt")
    const system = build(scene, CRYPT_STAGE)
    const flames = torchImagesOf(scene, "darkCrypt").filter(
      ({ call }) => call[3] !== torches.handleFrame
    )

    system.update(torches.frameMs)

    expect(flames).toHaveLength(TORCH_COUNT)
    for (const { image } of flames) expect(image.setFrame).toHaveBeenCalledTimes(1)
  })

  it("destroys the torches with the system, once", () => {
    const scene = makeLookScene("darkCrypt")
    const system = build(scene, CRYPT_STAGE)
    const images = torchImagesOf(scene, "darkCrypt")

    system.destroy()
    system.destroy()

    expect(images).toHaveLength(2 * TORCH_COUNT)
    for (const { image } of images) expect(image.destroy).toHaveBeenCalledTimes(1)
  })

  it("creates nothing over 300 updates, torches included", () => {
    const scene = makeLookScene("darkCrypt")
    const system = build(scene, CRYPT_STAGE)
    const before = creationSpyCounts(scene)

    for (let step = 0; step < 300; step++) system.update(16)

    expect(creationSpyCounts(scene)).toEqual(before)
  })

  it("places the same torches on two fresh scenes for stage 5 (restart)", () => {
    const first = makeLookScene("darkCrypt")
    const second = makeLookScene("darkCrypt")
    build(first, CRYPT_STAGE)
    build(second, CRYPT_STAGE)

    const describeTorches = (scene: ReturnType<typeof makeScene>) =>
      torchImagesOf(scene, "darkCrypt").map(({ call, image }) => [call[3], image.x, image.y])
    expect(describeTorches(second)).toHaveLength(2 * TORCH_COUNT)
    expect(describeTorches(second)).toEqual(describeTorches(first))
  })
})

describe.each(NEW_LOOK_STAGES)(
  "StageLookSystem - $lookId after a restart and on a later tier (feature 022 T011)",
  ({ stage, lookId }) => {
    it("makes the same prop members and obstacle images on two fresh scenes", () => {
      const first = makeLookScene(lookId)
      const second = makeLookScene(lookId)
      build(first, stage)
      build(second, stage)

      expect(layerMembersOf(second).length).toBeGreaterThan(0)
      expect(layerMembersOf(second)).toEqual(layerMembersOf(first))
      const obstaclePieces = (scene: ReturnType<typeof makeScene>) =>
        scene.add.image.mock.calls
          .map((call, index) => ({ call, image: scene.add.image.mock.results[index].value }))
          .filter(({ call }) => call[2] === stagePropsKey(lookId))
          .map(({ call, image }) => [call[3], image.x, image.y, image.flipX])
      expect(obstaclePieces(second)).toEqual(obstaclePieces(first))
    })

    // FR-004: later tiers add neither props nor particles
    it("places the same props and the same particles on stage n + 45 as on stage n", () => {
      const counts = (stageNumber: number) => {
        const scene = makeLookScene(lookId)
        build(scene, stageNumber)
        return {
          props: layerOf(scene).members.length,
          particles: scene.add.image.mock.calls.filter(
            (call) => call[2] === "stage_pollen" || call[2] === "stage_particle_leaf"
          ).length,
        }
      }
      expect(counts(stage + 45)).toEqual(counts(stage))
    })
  }
)
