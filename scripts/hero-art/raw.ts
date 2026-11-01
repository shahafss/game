// Raw image helpers shared by the hero art build and the effects art build (feature 018,
// research R9): reading a PNG as RGBA and measuring its opaque extents.

import sharp from "sharp"
import type { TrimBox } from "./bake.ts"

export interface RawImage {
  width: number
  height: number
  // RGBA, row-major
  data: Buffer
}

// Opaque extents (alpha > 0), or null for a fully transparent image.
export function alphaBox(image: RawImage): TrimBox | null {
  let minX = image.width
  let minY = image.height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] === 0) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }
  if (maxX < 0) return null
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

export async function readRaw(path: string): Promise<RawImage> {
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data }
}
