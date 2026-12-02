import { describe, expect, it } from "vitest"
import type * as Phaser from "phaser"
import {
  INFERNO_EMBER_TEXTURE_KEY,
  INFERNO_EMBER_TEXTURE_RADIUS_PX,
  INFERNO_SHADOW_TEXTURE_KEY,
  INFERNO_SLASH_TEXTURE_KEY,
  ensureInfernoSlashTextures,
} from "@/game/effects/infernoSlashTextures"
import { EFFECTS_ATLAS_KEY, SLASH_FRAMES } from "@/game/effects/effectAssets"
import { infernoRampColor } from "@/data/effectRecolour.rules"
import {
  INFERNO_EMBER_COLOR,
  INFERNO_EMBER_HALO_ALPHA,
  INFERNO_EMBER_HALO_SCALE,
  INFERNO_EMBER_MAX_RADIUS_PX,
  INFERNO_SHADOW_COLOR,
  INFERNO_SHADOW_TEXTURE_SIZE,
} from "@/data/effectArt.config"
import {
  createCanvasTextureStub,
  createSceneStub,
  type CanvasFrameStub,
  type CanvasTextureStub,
} from "tests/helpers/phaserStub"

// Feature 040 Revision 2 T025 (spec FR-019a, research R20): the Trinity Slash "Inferno + ember
// sparks" textures, made once per game from today's art, never downloaded. `slash_inferno` is one
// canvas row of the 12 trimmed `slash/N` cuts of the effects atlas, 2 px apart (1,774 × 246 px with
// today's atlas), every pixel recoloured with infernoRampColor (alpha kept). Its frames carry the
// atlas names and are trimmed to the atlas frame's 400 × 300 source size at the atlas trim offset,
// so a slash drawn from them has the origin, size and placement of today's slash. `slash_ember` is
// a gold star with a white centre and a soft gold halo; `slash_inferno_shadow` a soft dark-red disc.
// The scene stub models the real build's slash cuts.

type SceneStub = ReturnType<typeof createSceneStub>

// The gap between two cuts in the row, px
const CUT_GAP_PX = 2

interface AtlasFrameStub {
  realWidth: number
  realHeight: number
  cutX: number
  cutY: number
  cutWidth: number
  cutHeight: number
  x: number
  y: number
}

// The stub's atlas frame (the real build's cut, trim offset and untrimmed size)
const atlasFrameOf = (scene: SceneStub, frameName: string): AtlasFrameStub =>
  (scene.textures.getFrame as unknown as (key: string, frame: string) => AtlasFrameStub)(
    EFFECTS_ATLAS_KEY,
    frameName
  )

// Where each cut starts in the row: after the cuts before it and their gaps
const rowStartsOf = (scene: SceneStub): number[] => {
  const starts: number[] = []
  let cursor = 0
  for (const frameName of SLASH_FRAMES) {
    starts.push(cursor)
    cursor += atlasFrameOf(scene, frameName).cutWidth + CUT_GAP_PX
  }
  return starts
}

// The scene stub's texture check, typed as Phaser's
const textureExists = (scene: SceneStub, key: string): boolean =>
  (scene.textures.exists as unknown as (textureKey: string) => boolean)(key)

const canvasOf = (scene: SceneStub): CanvasTextureStub =>
  scene.textures.createCanvas.mock.results[0].value as CanvasTextureStub

type MockStub = { mock: { calls: number[][]; invocationCallOrder: number[] } }

type GraphicsStub = {
  fillStyle: MockStub
  fillCircle: MockStub
  fillTriangle: MockStub
  generateTexture: { mock: { calls: unknown[][] } }
  destroy: { mock: { calls: unknown[][] } }
}

// The graphics object that generated `key`
const graphicsFor = (scene: SceneStub, key: string): GraphicsStub => {
  const all = scene.make.graphics.mock.results.map((result) => result.value as GraphicsStub)
  const found = all.find((graphics) =>
    graphics.generateTexture.mock.calls.some((call) => call[0] === key)
  )
  if (!found) throw new Error(`no graphics generated ${key}`)
  return found
}

type DrawCall = { method: "fillStyle" | "fillCircle" | "fillTriangle"; args: number[] }

// The fill calls of one graphics object in the order they were made
const drawLogOf = (graphics: GraphicsStub): DrawCall[] => {
  const log: Array<DrawCall & { order: number }> = []
  for (const method of ["fillStyle", "fillCircle", "fillTriangle"] as const) {
    graphics[method].mock.calls.forEach((args, index) => {
      log.push({ method, args, order: graphics[method].mock.invocationCallOrder[index] })
    })
  }
  return log.sort((first, second) => first.order - second.order)
}

// A canvas that cannot be read: getImageData throws, as on a canvas tainted by cross-origin data
const taintCanvases = (scene: SceneStub): (() => CanvasTextureStub | null) => {
  const makeCanvas = scene.textures.createCanvas.getMockImplementation() as
    | ((key?: string, width?: number, height?: number) => CanvasTextureStub)
    | undefined
  if (!makeCanvas) throw new Error("no createCanvas")
  let made: CanvasTextureStub | null = null
  scene.textures.createCanvas.mockImplementation(
    (key?: string, width?: number, height?: number) => {
      const texture = makeCanvas(key, width, height)
      texture.context.getImageData.mockImplementation(() => {
        const error = new Error("The canvas has been tainted by cross-origin data.")
        error.name = "SecurityError"
        throw error
      })
      made = texture
      return texture
    }
  )
  return () => made
}

describe("ensureInfernoSlashTextures: the inferno slash frames", () => {
  it("makes slash_inferno as one row of the 12 cuts, 2 px apart: 1,774 × 246 px today", () => {
    const scene = createSceneStub()

    expect(ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)).toBe(true)

    const frames = SLASH_FRAMES.map((frameName) => atlasFrameOf(scene, frameName))
    const width =
      frames.reduce((sum, frame) => sum + frame.cutWidth, 0) + CUT_GAP_PX * (frames.length - 1)
    const height = Math.max(...frames.map((frame) => frame.cutHeight))
    expect(scene.textures.createCanvas).toHaveBeenCalledTimes(1)
    expect(scene.textures.createCanvas).toHaveBeenCalledWith(
      INFERNO_SLASH_TEXTURE_KEY,
      width,
      height
    )
    // Research R20: about 1,774 × 246 px with today's atlas
    expect([width, height]).toEqual([1774, 246])
    expect(INFERNO_SLASH_TEXTURE_KEY).toBe("slash_inferno")
  })

  it("draws each trimmed atlas cut at its place in the row, at the top", () => {
    const scene = createSceneStub()

    ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)

    expect(scene.textures.get).toHaveBeenCalledWith(EFFECTS_ATLAS_KEY)
    const atlasImage = scene.textures.get.mock.results[0].value.getSourceImage.mock.results[0].value
    const drawn = canvasOf(scene).context.drawImage.mock.calls
    const starts = rowStartsOf(scene)
    expect(drawn).toHaveLength(SLASH_FRAMES.length)
    SLASH_FRAMES.forEach((frameName, index) => {
      const frame = atlasFrameOf(scene, frameName)
      expect(drawn[index], frameName).toEqual([
        atlasImage,
        frame.cutX,
        frame.cutY,
        frame.cutWidth,
        frame.cutHeight,
        starts[index],
        0,
        frame.cutWidth,
        frame.cutHeight,
      ])
    })
    // No two cuts touch: each ends 2 px before the next one starts
    for (let index = 1; index < SLASH_FRAMES.length; index++) {
      const previous = atlasFrameOf(scene, SLASH_FRAMES[index - 1])
      expect(starts[index] - (starts[index - 1] + previous.cutWidth)).toBe(CUT_GAP_PX)
    }
  })

  it("adds frames slash/0 to slash/11 at the cuts, trimmed to the atlas frame's 400 × 300 at its offset", () => {
    const scene = createSceneStub()

    ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)

    const canvas = canvasOf(scene)
    const added = canvas.add.mock.calls
    const starts = rowStartsOf(scene)
    expect(added).toHaveLength(SLASH_FRAMES.length)
    SLASH_FRAMES.forEach((frameName, index) => {
      const atlasFrame = atlasFrameOf(scene, frameName)
      expect(added[index], frameName).toEqual([
        frameName,
        0,
        starts[index],
        0,
        atlasFrame.cutWidth,
        atlasFrame.cutHeight,
      ])
      const frame = canvas.add.mock.results[index].value as CanvasFrameStub
      expect(frame.setTrim).toHaveBeenCalledTimes(1)
      expect(frame.setTrim).toHaveBeenCalledWith(
        atlasFrame.realWidth,
        atlasFrame.realHeight,
        atlasFrame.x,
        atlasFrame.y,
        atlasFrame.cutWidth,
        atlasFrame.cutHeight
      )
      // The frame now measures as the atlas frame: same untrimmed size, same trim offset and area
      expect(frame.realWidth, frameName).toBe(atlasFrame.realWidth)
      expect(frame.realHeight, frameName).toBe(atlasFrame.realHeight)
      expect([frame.realWidth, frame.realHeight]).toEqual([400, 300])
      expect(frame.x, frameName).toBe(atlasFrame.x)
      expect(frame.y, frameName).toBe(atlasFrame.y)
      expect(frame.width, frameName).toBe(atlasFrame.cutWidth)
      expect(frame.height, frameName).toBe(atlasFrame.cutHeight)
    })
    // The trims really differ, so an untrimmed frame would misplace the slash
    expect(new Set(SLASH_FRAMES.map((name) => atlasFrameOf(scene, name).x)).size).toBeGreaterThan(1)
  })

  it("recolours every pixel with infernoRampColor, keeps its alpha and refreshes after writing", () => {
    const scene = createSceneStub()
    const seededPixels = [
      [60, 20, 0, 255], // dark edge
      [255, 140, 0, 200], // orange body
      [255, 255, 255, 128], // white core
      [255, 200, 40, 0], // fully transparent
    ]
    let seeded: CanvasTextureStub | null = null
    scene.textures.createCanvas.mockImplementationOnce(
      (_key?: string, width?: number, height?: number) => {
        const texture = createCanvasTextureStub(width, height)
        seededPixels.forEach((pixel, index) => texture.imageData.data.set(pixel, index * 4))
        seeded = texture
        return texture
      }
    )

    ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)

    if (!seeded) throw new Error("no canvas")
    const texture: CanvasTextureStub = seeded
    expect(texture.context.getImageData).toHaveBeenCalledWith(0, 0, 1774, 246)
    expect(texture.context.putImageData).toHaveBeenCalledWith(texture.imageData, 0, 0)
    const data = texture.imageData.data
    seededPixels.slice(0, 3).forEach(([red, green, blue, alpha], index) => {
      const expected = infernoRampColor(red, green, blue)
      expect(Array.from(data.slice(index * 4, index * 4 + 4)), `pixel ${index}`).toEqual([
        (expected >> 16) & 0xff,
        (expected >> 8) & 0xff,
        expected & 0xff,
        alpha,
      ])
    })
    // The transparent pixel is left alone
    expect(Array.from(data.slice(12, 16))).toEqual([255, 200, 40, 0])
    // Written back before the texture is refreshed (the GPU copy is made from the canvas)
    const putOrder = texture.context.putImageData.mock.invocationCallOrder[0]
    const refreshOrder = texture.refresh.mock.invocationCallOrder[0]
    expect(putOrder).toBeLessThan(refreshOrder)
    // Frames are added before the refresh too
    expect(texture.add.mock.invocationCallOrder.at(-1)).toBeLessThan(refreshOrder)
  })
})

describe("ensureInfernoSlashTextures: the ember and the ground shadow", () => {
  it("draws slash_ember: a soft gold halo at 1.3x the star radius, a gold four-point star, a white centre", () => {
    const scene = createSceneStub()

    ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)

    // The star is drawn at twice the largest ember, so every ember is drawn scaled down
    expect(INFERNO_EMBER_TEXTURE_RADIUS_PX).toBe(INFERNO_EMBER_MAX_RADIUS_PX * 2)
    const starRadius = INFERNO_EMBER_TEXTURE_RADIUS_PX
    const haloRadius = starRadius * INFERNO_EMBER_HALO_SCALE
    const size = Math.ceil(haloRadius * 2)
    const centre = size / 2
    const graphics = graphicsFor(scene, INFERNO_EMBER_TEXTURE_KEY)
    expect(graphics.generateTexture.mock.calls[0]).toEqual([INFERNO_EMBER_TEXTURE_KEY, size, size])
    expect(graphics.destroy.mock.calls).toHaveLength(1)

    const log = drawLogOf(graphics)
    const firstTriangle = log.findIndex((call) => call.method === "fillTriangle")
    expect(firstTriangle).toBeGreaterThan(0)

    // The halo: gold discs from the halo rim in, centred, under the star
    const halo = log.slice(0, firstTriangle - 1)
    const haloStyles = halo.filter((call) => call.method === "fillStyle")
    const haloDiscs = halo.filter((call) => call.method === "fillCircle")
    expect(haloDiscs.length).toBeGreaterThanOrEqual(8)
    expect(haloStyles).toHaveLength(haloDiscs.length)
    for (const style of haloStyles) expect(style.args[0]).toBe(INFERNO_EMBER_COLOR)
    expect(haloDiscs[0].args).toEqual([centre, centre, haloRadius])
    for (let index = 1; index < haloDiscs.length; index++) {
      expect(haloDiscs[index].args[2]).toBeLessThan(haloDiscs[index - 1].args[2])
      expect(haloDiscs[index].args.slice(0, 2)).toEqual([centre, centre])
    }
    // Soft: faint at the rim, the halo alpha in the middle (the discs stacked), never more
    let transparency = 1
    const stackedAlphas = haloStyles.map((style) => {
      transparency *= 1 - style.args[1]
      return 1 - transparency
    })
    expect(stackedAlphas[0]).toBeLessThan(0.1)
    expect(stackedAlphas.at(-1)).toBeLessThanOrEqual(INFERNO_EMBER_HALO_ALPHA + 1e-9)
    expect(stackedAlphas.at(-1)).toBeGreaterThan(INFERNO_EMBER_HALO_ALPHA - 0.05)

    // The star: four gold points drawn at full alpha, each reaching the star radius
    expect(log[firstTriangle - 1]).toEqual({
      method: "fillStyle",
      args: [INFERNO_EMBER_COLOR, 1],
      order: expect.any(Number),
    })
    const points = log.filter((call) => call.method === "fillTriangle")
    expect(points).toHaveLength(4)
    const tips = points.map((point) => {
      const tipX = point.args[4] - centre
      const tipY = point.args[5] - centre
      expect(Math.hypot(tipX, tipY)).toBeCloseTo(starRadius, 6)
      return `${Math.round(tipX)},${Math.round(tipY)}`
    })
    expect(new Set(tips).size).toBe(4)

    // The white centre, drawn last
    const last = log.slice(-2)
    expect(last[0].method).toBe("fillStyle")
    expect(last[0].args).toEqual([0xffffff, 1])
    expect(last[1].method).toBe("fillCircle")
    expect(last[1].args.slice(0, 2)).toEqual([centre, centre])
    expect(last[1].args[2]).toBeLessThan(starRadius / 2)
  })

  it("draws slash_inferno_shadow as dark red discs whose alpha falls off squared to the edge", () => {
    const scene = createSceneStub()

    ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)

    const graphics = graphicsFor(scene, INFERNO_SHADOW_TEXTURE_KEY)
    expect(graphics.generateTexture.mock.calls[0]).toEqual([
      INFERNO_SHADOW_TEXTURE_KEY,
      INFERNO_SHADOW_TEXTURE_SIZE,
      INFERNO_SHADOW_TEXTURE_SIZE,
    ])
    const styles = graphics.fillStyle.mock.calls
    const circles = graphics.fillCircle.mock.calls
    expect(styles.length).toBeGreaterThanOrEqual(8)
    expect(circles).toHaveLength(styles.length)
    for (const [color] of styles) expect(color).toBe(INFERNO_SHADOW_COLOR)
    const radius = INFERNO_SHADOW_TEXTURE_SIZE / 2
    // Discs from the edge in, all centred
    expect(circles[0]).toEqual([radius, radius, radius])
    for (let index = 1; index < circles.length; index++) {
      expect(circles[index][2]).toBeLessThan(circles[index - 1][2])
      expect(circles[index].slice(0, 2)).toEqual([radius, radius])
    }
    // The alpha a point inside disc k has (discs 0..k stacked): close to (1 - distance)^2, measured
    // at the middle of the band between disc k and the next one in
    let transparency = 1
    for (let index = 0; index < circles.length; index++) {
      transparency *= 1 - styles[index][1]
      const outerEdge = circles[index][2] / radius
      const innerEdge = index + 1 < circles.length ? circles[index + 1][2] / radius : 0
      const distance = (outerEdge + innerEdge) / 2
      expect(1 - transparency, `band ${index}`).toBeCloseTo((1 - distance) ** 2, 5)
    }
    expect(graphics.destroy.mock.calls).toHaveLength(1)
  })

  it("names the three textures", () => {
    expect(INFERNO_SLASH_TEXTURE_KEY).toBe("slash_inferno")
    expect(INFERNO_EMBER_TEXTURE_KEY).toBe("slash_ember")
    expect(INFERNO_SHADOW_TEXTURE_KEY).toBe("slash_inferno_shadow")
  })
})

describe("ensureInfernoSlashTextures: once per game", () => {
  it("builds nothing the second time (a later run) and still reports ready", () => {
    const scene = createSceneStub()
    ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)
    const graphicsBefore = scene.make.graphics.mock.calls.length

    expect(ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)).toBe(true)

    expect(scene.textures.createCanvas).toHaveBeenCalledTimes(1)
    expect(scene.make.graphics.mock.calls.length).toBe(graphicsBefore)
    expect(graphicsBefore).toBe(2)
  })
})

describe("ensureInfernoSlashTextures: fallbacks (the slash then plays the plain fire look)", () => {
  it("leaves no inferno texture and throws nothing when the pixels cannot be read", () => {
    const scene = createSceneStub()
    const canvasMade = taintCanvases(scene)

    let ready = true
    expect(() => {
      ready = ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)
    }).not.toThrow()

    expect(ready).toBe(false)
    const texture = canvasMade()
    if (!texture) throw new Error("no canvas")
    expect(texture.destroy).toHaveBeenCalledTimes(1)
    expect(texture.add).not.toHaveBeenCalled()
    expect(texture.refresh).not.toHaveBeenCalled()
    expect(textureExists(scene, INFERNO_SLASH_TEXTURE_KEY)).toBe(false)
    // The ember and the shadow are drawn with Graphics, not read from the canvas
    expect(textureExists(scene, INFERNO_EMBER_TEXTURE_KEY)).toBe(true)
    expect(textureExists(scene, INFERNO_SHADOW_TEXTURE_KEY)).toBe(true)
  })

  it("reports not ready when createCanvas returns null; the ember and shadow are still made once", () => {
    const scene = createSceneStub()
    scene.textures.createCanvas.mockReturnValue(null)

    expect(() => ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)).not.toThrow()

    expect(ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)).toBe(false)
    expect(textureExists(scene, INFERNO_SLASH_TEXTURE_KEY)).toBe(false)
    const generated = scene.make.graphics.mock.results.flatMap((result) =>
      (result.value as GraphicsStub).generateTexture.mock.calls.map((call) => call[0])
    )
    expect(generated.filter((key) => key === INFERNO_EMBER_TEXTURE_KEY)).toHaveLength(1)
    expect(generated.filter((key) => key === INFERNO_SHADOW_TEXTURE_KEY)).toHaveLength(1)
  })

  it("destroys a canvas that has no 2D context and reports not ready", () => {
    const scene = createSceneStub()
    const broken = { ...createCanvasTextureStub(1, 1), context: null }
    scene.textures.createCanvas.mockReturnValueOnce(broken)

    expect(ensureInfernoSlashTextures(scene as unknown as Phaser.Scene)).toBe(false)

    expect(broken.destroy).toHaveBeenCalledTimes(1)
    expect(broken.add).not.toHaveBeenCalled()
  })
})
