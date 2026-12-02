import { describe, expect, it } from "vitest"
import type * as Phaser from "phaser"
import {
  VOID_HALO_TEXTURE_KEY,
  VOID_LIGHTNING_FRAMES,
  VOID_LIGHTNING_TEXTURE_KEY,
  VOID_SHADOW_TEXTURE_KEY,
  ensureVoidLightningTextures,
} from "@/game/effects/voidLightningTextures"
import { EFFECTS_ATLAS_KEY, LIGHTNING_FRAMES } from "@/game/effects/effectAssets"
import { voidRampColor } from "@/data/effectRecolour.rules"
import {
  HALO_CORE_ALPHA,
  HALO_CORE_RATIO,
  HALO_OUTER_ALPHA,
  HALO_RADIUS_PX,
  HALO_TINT,
  VOID_SHADOW_COLOR,
  VOID_SHADOW_TEXTURE_SIZE,
} from "@/data/effectArt.config"
import {
  createCanvasTextureStub,
  createSceneStub,
  type CanvasTextureStub,
} from "tests/helpers/phaserStub"

// Feature 040 Revision 1 T019 (spec FR-012a, research R16 and "Revision 1, plan-review round 2"):
// the Void Storm "Dark void" textures, made once per game from today's art, never downloaded.
// `lightning_void` is a 462 × 429 canvas of six 77 × 429 cells (the frames' untrimmed size); each
// trimmed atlas cut is drawn into its cell at its trim offset, then every pixel goes through
// voidRampColor (alpha kept). `lightning_halo_void` is today's halo drawn with the ramp's colour of
// the halo cyan; `void_shadow` is a soft black-purple disc. The scene stub models the atlas cuts of
// the real build (cut widths 45-77, trim offsets 0-23).

type SceneStub = ReturnType<typeof createSceneStub>

const CELL_WIDTH = 77
const CELL_HEIGHT = 429

// The scene stub's texture check, typed as Phaser's
const textureExists = (scene: SceneStub, key: string): boolean =>
  (scene.textures.exists as unknown as (textureKey: string) => boolean)(key)

const canvasOf = (scene: SceneStub): CanvasTextureStub =>
  scene.textures.createCanvas.mock.results[0].value as CanvasTextureStub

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

type GraphicsStub = {
  fillStyle: { mock: { calls: number[][] } }
  fillCircle: { mock: { calls: number[][] } }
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

describe("ensureVoidLightningTextures: the void lightning frames", () => {
  it("makes lightning_void as a 462 × 429 canvas: six cells of the frames' untrimmed size", () => {
    const scene = createSceneStub()

    expect(ensureVoidLightningTextures(scene as unknown as Phaser.Scene)).toBe(true)

    expect(scene.textures.createCanvas).toHaveBeenCalledTimes(1)
    expect(scene.textures.createCanvas).toHaveBeenCalledWith(
      VOID_LIGHTNING_TEXTURE_KEY,
      LIGHTNING_FRAMES.length * CELL_WIDTH,
      CELL_HEIGHT
    )
    expect(VOID_LIGHTNING_TEXTURE_KEY).toBe("lightning_void")
  })

  it("draws each trimmed atlas cut into its cell at its trim offset", () => {
    const scene = createSceneStub()

    ensureVoidLightningTextures(scene as unknown as Phaser.Scene)

    const atlasImage = scene.textures.get.mock.results[0].value.getSourceImage.mock.results[0].value
    expect(scene.textures.get).toHaveBeenCalledWith(EFFECTS_ATLAS_KEY)
    const drawn = canvasOf(scene).context.drawImage.mock.calls
    expect(drawn).toHaveLength(LIGHTNING_FRAMES.length)
    LIGHTNING_FRAMES.forEach((frameName, index) => {
      const frame = atlasFrameOf(scene, frameName)
      expect(drawn[index], frameName).toEqual([
        atlasImage,
        frame.cutX,
        frame.cutY,
        frame.cutWidth,
        frame.cutHeight,
        index * CELL_WIDTH + frame.x,
        frame.y,
        frame.cutWidth,
        frame.cutHeight,
      ])
    })
    // The trims really differ, so a draw at the cell start would misplace them
    const trimOffsets = drawn.map((call, index) => call[5] - index * CELL_WIDTH)
    expect(new Set(trimOffsets).size).toBeGreaterThan(1)
  })

  it("adds frames 0-5, each as wide and high as the atlas frame's realWidth / realHeight", () => {
    const scene = createSceneStub()

    ensureVoidLightningTextures(scene as unknown as Phaser.Scene)

    expect(VOID_LIGHTNING_FRAMES).toEqual(["0", "1", "2", "3", "4", "5"])
    const added = canvasOf(scene).add.mock.calls
    expect(added).toHaveLength(LIGHTNING_FRAMES.length)
    LIGHTNING_FRAMES.forEach((frameName, index) => {
      const atlasFrame = atlasFrameOf(scene, frameName)
      const [name, sourceIndex, x, y, width, height] = added[index]
      expect(name).toBe(VOID_LIGHTNING_FRAMES[index])
      expect(sourceIndex).toBe(0)
      expect(x).toBe(index * atlasFrame.realWidth)
      expect(y).toBe(0)
      expect(width).toBe(atlasFrame.realWidth)
      expect(height).toBe(atlasFrame.realHeight)
    })
  })

  it("recolours every pixel with voidRampColor, keeps its alpha and refreshes after writing", () => {
    const scene = createSceneStub()
    const seededPixels = [
      [0x10, 0x30, 0x60, 255], // dark outline
      [0x30, 0xa0, 0xe0, 200], // cyan body
      [255, 255, 255, 128], // white core
      [80, 200, 255, 0], // fully transparent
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

    ensureVoidLightningTextures(scene as unknown as Phaser.Scene)

    if (!seeded) throw new Error("no canvas")
    const texture: CanvasTextureStub = seeded
    expect(texture.context.getImageData).toHaveBeenCalledWith(
      0,
      0,
      LIGHTNING_FRAMES.length * CELL_WIDTH,
      CELL_HEIGHT
    )
    expect(texture.context.putImageData).toHaveBeenCalledWith(texture.imageData, 0, 0)
    const data = texture.imageData.data
    seededPixels.slice(0, 3).forEach(([red, green, blue, alpha], index) => {
      const expected = voidRampColor(red, green, blue)
      expect(Array.from(data.slice(index * 4, index * 4 + 4)), `pixel ${index}`).toEqual([
        (expected >> 16) & 0xff,
        (expected >> 8) & 0xff,
        expected & 0xff,
        alpha,
      ])
    })
    // The transparent pixel stays transparent
    expect(data[3 * 4 + 3]).toBe(0)
    // Written back before the texture is refreshed (the GPU copy is made from the canvas)
    const putOrder = texture.context.putImageData.mock.invocationCallOrder[0]
    const refreshOrder = texture.refresh.mock.invocationCallOrder[0]
    expect(putOrder).toBeLessThan(refreshOrder)
  })
})

describe("ensureVoidLightningTextures: the void halo and the shadow", () => {
  it("draws lightning_halo_void like today's halo, with the ramp's colour of the halo cyan", () => {
    const scene = createSceneStub()

    ensureVoidLightningTextures(scene as unknown as Phaser.Scene)

    const graphics = graphicsFor(scene, VOID_HALO_TEXTURE_KEY)
    const outer = voidRampColor((HALO_TINT >> 16) & 0xff, (HALO_TINT >> 8) & 0xff, HALO_TINT & 0xff)
    expect(graphics.fillStyle.mock.calls).toEqual([
      [outer, HALO_OUTER_ALPHA],
      [0xffffff, HALO_CORE_ALPHA],
    ])
    expect(graphics.fillCircle.mock.calls.map((call) => call[2])).toEqual([
      HALO_RADIUS_PX,
      HALO_RADIUS_PX * HALO_CORE_RATIO,
    ])
    expect(graphics.generateTexture.mock.calls[0]).toEqual([
      VOID_HALO_TEXTURE_KEY,
      HALO_RADIUS_PX * 2,
      HALO_RADIUS_PX * 2,
    ])
    expect(graphics.destroy.mock.calls).toHaveLength(1)
  })

  it("draws void_shadow as black-purple discs whose alpha falls off squared to the edge", () => {
    const scene = createSceneStub()

    ensureVoidLightningTextures(scene as unknown as Phaser.Scene)

    const graphics = graphicsFor(scene, VOID_SHADOW_TEXTURE_KEY)
    expect(graphics.generateTexture.mock.calls[0]).toEqual([
      VOID_SHADOW_TEXTURE_KEY,
      VOID_SHADOW_TEXTURE_SIZE,
      VOID_SHADOW_TEXTURE_SIZE,
    ])
    const styles = graphics.fillStyle.mock.calls
    const circles = graphics.fillCircle.mock.calls
    expect(styles.length).toBeGreaterThanOrEqual(8)
    expect(circles).toHaveLength(styles.length)
    for (const [color] of styles) expect(color).toBe(VOID_SHADOW_COLOR)
    const radius = VOID_SHADOW_TEXTURE_SIZE / 2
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
  })

  it("names the three textures", () => {
    expect(VOID_HALO_TEXTURE_KEY).toBe("lightning_halo_void")
    expect(VOID_SHADOW_TEXTURE_KEY).toBe("void_shadow")
  })
})

describe("ensureVoidLightningTextures: once per game", () => {
  it("builds nothing the second time (a later run or another instance) and still reports ready", () => {
    const scene = createSceneStub()
    ensureVoidLightningTextures(scene as unknown as Phaser.Scene)
    const graphicsBefore = scene.make.graphics.mock.calls.length

    expect(ensureVoidLightningTextures(scene as unknown as Phaser.Scene)).toBe(true)

    expect(scene.textures.createCanvas).toHaveBeenCalledTimes(1)
    expect(scene.make.graphics.mock.calls.length).toBe(graphicsBefore)
  })
})

describe("ensureVoidLightningTextures: no canvas (research round 2 fallback)", () => {
  it("reports not ready and makes no void halo when createCanvas returns null; the shadow is made", () => {
    const scene = createSceneStub()
    scene.textures.createCanvas.mockReturnValue(null)

    expect(() => ensureVoidLightningTextures(scene as unknown as Phaser.Scene)).not.toThrow()

    expect(ensureVoidLightningTextures(scene as unknown as Phaser.Scene)).toBe(false)
    const generated = scene.make.graphics.mock.results.flatMap((result) =>
      (result.value as GraphicsStub).generateTexture.mock.calls.map((call) => call[0])
    )
    expect(generated).toContain(VOID_SHADOW_TEXTURE_KEY)
    expect(generated).not.toContain(VOID_HALO_TEXTURE_KEY)
    // The shadow was made once, even with two calls
    expect(generated.filter((key) => key === VOID_SHADOW_TEXTURE_KEY)).toHaveLength(1)
  })

  // Feature 040 Revision 2 T025 (research R20): the recolour pass is now one helper shared with the
  // Trinity Slash inferno frames, and it catches a pixel read that throws (a SecurityError from
  // getImageData on a canvas tainted by a cross-origin atlas image; before, the error escaped the
  // LightningEffectSystem constructor). No void texture is left, so a void play shows the plain look.
  it("leaves no void texture and throws nothing when the pixels cannot be read", () => {
    const scene = createSceneStub()
    const makeCanvas = scene.textures.createCanvas.getMockImplementation() as
      | ((key?: string, width?: number, height?: number) => CanvasTextureStub)
      | undefined
    if (!makeCanvas) throw new Error("no createCanvas")
    let tainted: CanvasTextureStub | null = null
    scene.textures.createCanvas.mockImplementation(
      (key?: string, width?: number, height?: number) => {
        const texture = makeCanvas(key, width, height)
        texture.context.getImageData.mockImplementation(() => {
          const error = new Error("The canvas has been tainted by cross-origin data.")
          error.name = "SecurityError"
          throw error
        })
        tainted = texture
        return texture
      }
    )

    let ready = true
    expect(() => {
      ready = ensureVoidLightningTextures(scene as unknown as Phaser.Scene)
    }).not.toThrow()

    expect(ready).toBe(false)
    if (!tainted) throw new Error("no canvas")
    const texture: CanvasTextureStub = tainted
    expect(texture.destroy).toHaveBeenCalledTimes(1)
    expect(texture.add).not.toHaveBeenCalled()
    expect(texture.refresh).not.toHaveBeenCalled()
    expect(textureExists(scene, VOID_LIGHTNING_TEXTURE_KEY)).toBe(false)
    expect(textureExists(scene, VOID_HALO_TEXTURE_KEY)).toBe(false)
    // The shadow is drawn with Graphics, not read from the canvas, so it is still made
    expect(textureExists(scene, VOID_SHADOW_TEXTURE_KEY)).toBe(true)
  })

  it("destroys a canvas that has no 2D context and reports not ready", () => {
    const scene = createSceneStub()
    const broken = { ...createCanvasTextureStub(1, 1), context: null }
    scene.textures.createCanvas.mockReturnValueOnce(broken)

    expect(ensureVoidLightningTextures(scene as unknown as Phaser.Scene)).toBe(false)

    expect(broken.destroy).toHaveBeenCalledTimes(1)
    expect(broken.add).not.toHaveBeenCalled()
  })
})
