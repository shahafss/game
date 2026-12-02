import type * as Phaser from "phaser"
import { EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"

// Feature 040 Revision 2 (research R20): the recolour pass shared by the Void Storm lightning
// (Revision 1, research R16) and the Trinity Slash inferno frames. It copies trimmed cuts of the
// effects atlas into a new canvas texture and sends every pixel through a pure gradient map from
// `effectRecolour.rules.ts`, so a recoloured look needs no new downloaded art. It runs once per game
// (the callers return early when their texture exists), never per frame. Phaser-only, so it lives
// under src/game/.

/** Where one atlas cut's top-left corner lands in the new canvas, px. */
export interface CutDestination {
  readonly x: number
  readonly y: number
}

/** A gradient map: 0-255 channels in, a packed 0xRRGGBB colour out (the caller keeps alpha). */
export type RampColor = (red: number, green: number, blue: number) => number

/**
 * Makes the canvas texture `key` (`width` × `height` px), draws the trimmed cut of each atlas frame
 * at its destination (`atlasFrames[i]` at `destinations[i]`) and sends every visible pixel through
 * `rampColor`, keeping its alpha. Returns the canvas texture for the caller to add its frames and
 * refresh. Returns null, leaving no texture `key`, when it cannot: no canvas, no 2D context, or the
 * pixels cannot be read (`getImageData` throws a SecurityError on a canvas tainted by cross-origin
 * data). The caller's effect then keeps today's look, without an error.
 */
export const recolourAtlasCuts = (
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  atlasFrames: readonly Phaser.Textures.Frame[],
  destinations: readonly CutDestination[],
  rampColor: RampColor
): Phaser.Textures.CanvasTexture | null => {
  const canvas = scene.textures.createCanvas(key, width, height)
  if (canvas === null) return null
  const context = canvas.context
  if (!context) {
    // A texture without pixels would draw nothing: remove it so the plain look is used
    canvas.destroy()
    return null
  }

  try {
    // The effects atlas is one loaded image (the atlas JSON has a single source).
    const atlasImage = scene.textures.get(EFFECTS_ATLAS_KEY).getSourceImage() as CanvasImageSource
    for (let index = 0; index < atlasFrames.length; index++) {
      const frame = atlasFrames[index]
      const destination = destinations[index]
      context.drawImage(
        atlasImage,
        frame.cutX,
        frame.cutY,
        frame.cutWidth,
        frame.cutHeight,
        destination.x,
        destination.y,
        frame.cutWidth,
        frame.cutHeight
      )
    }
    const imageData = context.getImageData(0, 0, width, height)
    recolourPixels(imageData.data, rampColor)
    context.putImageData(imageData, 0, 0)
  } catch {
    // The pixels cannot be read (a tainted canvas): remove the texture so the plain look is used
    canvas.destroy()
    return null
  }
  return canvas
}

// Every visible pixel (RGBA bytes) through the ramp, alpha kept. A transparent pixel shows nothing,
// so its colour is left alone.
const recolourPixels = (pixels: Uint8ClampedArray, rampColor: RampColor): void => {
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (pixels[offset + 3] === 0) continue
    const color = rampColor(pixels[offset], pixels[offset + 1], pixels[offset + 2])
    pixels[offset] = (color >> 16) & 0xff
    pixels[offset + 1] = (color >> 8) & 0xff
    pixels[offset + 2] = color & 0xff
  }
}
